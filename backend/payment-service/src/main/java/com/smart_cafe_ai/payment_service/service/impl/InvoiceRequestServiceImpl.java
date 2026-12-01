package com.smart_cafe_ai.payment_service.service.impl;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smart_cafe_ai.payment_service.client.OrderClient;
import com.smart_cafe_ai.payment_service.client.StoreClient;
import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.client.BranchDto;
import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceResponse;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceDeliveryInfoResponse;
import com.smart_cafe_ai.payment_service.dto.invoice_request.InvoiceRequestDtos.*;
import com.smart_cafe_ai.payment_service.entity.*;
import com.smart_cafe_ai.payment_service.enums.*;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import com.smart_cafe_ai.payment_service.exception.ResourceNotFoundException;
import com.smart_cafe_ai.payment_service.provider.InvoiceProvider;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderException;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderRegistry;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.*;
import com.smart_cafe_ai.payment_service.repository.*;
import com.smart_cafe_ai.payment_service.security.BranchAccessResolver;
import com.smart_cafe_ai.payment_service.security.SecurityUtils;
import com.smart_cafe_ai.payment_service.service.InvoiceNotificationHelper;
import com.smart_cafe_ai.payment_service.service.InvoiceNotificationHelper.EmailDispatchOutcome;
import com.smart_cafe_ai.payment_service.service.InvoiceRequestService;
import com.smart_cafe_ai.payment_service.service.InvoiceService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class InvoiceRequestServiceImpl implements InvoiceRequestService {

    // Mã số thuế doanh nghiệp Việt Nam: 10 chữ số hoặc 10 chữ số + "-" + 3 chữ số chi nhánh
    private static final Pattern TAX_CODE_PATTERN = Pattern.compile("^\\d{10}(-\\d{3})?$");
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final Pattern PHONE_PATTERN = Pattern.compile("^[0-9+()\\-\\s]{8,20}$");

    private final InvoiceRequestRepository requestRepository;
    private final InvoiceStatusHistoryRepository historyRepository;
    private final InvoiceProviderConfigRepository providerConfigRepository;
    private final InvoiceRepository invoiceRepository;
    private final InvoiceOrderRepository invoiceOrderRepository;
    private final InvoiceItemRepository invoiceItemRepository;
    private final PaymentRepository paymentRepository;
    private final OrderClient orderClient;
    private final StoreClient storeClient;
    private final BranchAccessResolver branchAccessResolver;
    private final InvoiceProviderRegistry providerRegistry;
    private final InvoiceNotificationHelper notificationHelper;
    private final InvoiceService invoiceService;
    private final ObjectMapper objectMapper;

    @PersistenceContext
    private EntityManager entityManager;

    @Override
    @Transactional(readOnly = true)
    public InvoiceRequestPreviewResponse getPreview(
            Long paymentId,
            Long orderId,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        Payment payment = resolveTargetPaymentForPreview(paymentId, orderId);
        List<OrderDto> orders = loadOrdersForPayment(payment);
        InvoiceRequest latestRequest = requestRepository.findByPaymentIdOrderByIdDesc(payment.getId())
                .stream().findFirst().orElse(null);

        assertCustomerOrStaffCanReadPayment(payment, orders, tableSessionCode, invoiceAccessToken, latestRequest);

        InvoiceProviderConfig config = providerRegistry.getActiveConfig();
        BranchDto branch = fetchBranch(payment.getBranchId());
        ComputedTaxBreakdown breakdown = computeTaxBreakdown(payment, orders, config);

        Invoice existingInvoice = findLatestActiveInvoice(payment, orders);
        InvoiceRequest activeReq = latestRequest != null && latestRequest.getStatus().locksPayment() ? latestRequest : null;

        BigDecimal netPaid = payment.getAmount().subtract(
                payment.getRefundedAmount() != null ? payment.getRefundedAmount() : BigDecimal.ZERO
        );
        boolean isPaidSuccess = payment.getStatus() == PaymentStatus.Success && netPaid.compareTo(BigDecimal.ZERO) > 0;
        boolean alreadyHasVatInvoice = existingInvoice != null
                && existingInvoice.getStatus() == InvoiceStatus.Issued
                && existingInvoice.getBuyerTaxCode() != null
                && !existingInvoice.getBuyerTaxCode().isBlank();

        boolean canSubmit = isPaidSuccess && activeReq == null && !alreadyHasVatInvoice;
        String eligibilityMsg = null;
        if (!isPaidSuccess) {
            eligibilityMsg = payment.getStatus() != PaymentStatus.Success
                    ? "Giao dịch chưa thanh toán thành công nên chưa thể yêu cầu xuất hóa đơn VAT."
                    : "Giao dịch đã được hoàn tiền toàn bộ nên không thể yêu cầu xuất hóa đơn VAT.";
        } else if (activeReq != null) {
            eligibilityMsg = "Giao dịch đã có yêu cầu xuất hóa đơn VAT #" + activeReq.getRequestCode() + " (" + activeReq.getStatus() + ").";
        } else if (alreadyHasVatInvoice) {
            eligibilityMsg = "Giao dịch đã được phát hành hóa đơn VAT số " + existingInvoice.getInvoiceNumber() + ".";
        } else if (existingInvoice != null && existingInvoice.getStatus() == InvoiceStatus.Issued) {
            eligibilityMsg = "Giao dịch đã có hóa đơn bán lẻ #" + existingInvoice.getInvoiceNumber()
                    + ". Khi thu ngân duyệt yêu cầu VAT, hệ thống sẽ lập hóa đơn thay thế theo đúng quy định.";
        }

        return InvoiceRequestPreviewResponse.builder()
                .paymentId(payment.getId())
                .paymentTransactionId(payment.getTransactionId())
                .paymentMethod(payment.getPaymentMethod())
                .paymentStatus(payment.getStatus())
                .paidAt(payment.getPaidAt())
                .branchId(payment.getBranchId())
                .branchName(branch != null ? branch.getName() : "Chi nhánh #" + payment.getBranchId())
                .sellerName(config.getSellerName())
                .sellerTaxCode(config.getSellerTaxCode())
                .sellerAddress(branch != null && branch.getAddress() != null ? branch.getAddress() : config.getSellerAddress())
                .tableSessionId(resolveTableSessionId(payment, orders))
                .orderIds(breakdown.orderIds())
                .orderCodes(breakdown.orderCodes())
                .deliveryInfos(mapDeliveryInfos(orders))
                .subtotalAmount(breakdown.subtotalAmount())
                .taxAmount(breakdown.taxAmount())
                .totalAmount(breakdown.totalAmount())
                .items(breakdown.items())
                .canSubmitRequest(canSubmit)
                .eligibilityMessage(eligibilityMsg)
                .activeRequest(activeReq != null ? mapToResponse(activeReq, payment, orders, null) : null)
                .existingInvoice(existingInvoice != null ? invoiceService.toInvoiceResponse(existingInvoice, null, payment) : null)
                .build();
    }

    @Override
    @Transactional
    public InvoiceRequestResponse submitRequest(SubmitInvoiceRequestDto dto, String tableSessionCode) {
        validateBuyerCompanyInput(
                dto.getCompanyName(),
                dto.getTaxCode(),
                dto.getCompanyAddress(),
                dto.getEmail(),
                dto.getPhone()
        );

        Payment payment = resolveTargetSuccessPayment(dto.getPaymentId(), dto.getOrderId());
        List<OrderDto> orders = loadOrdersForPayment(payment);

        // Xác thực quyền sở hữu giao dịch (Khách đăng nhập HOẶC Khách QR có X-Table-Session-Code hợp lệ)
        if (!branchAccessResolver.verifyCustomerOrGuestPaymentOwnership(payment, orders, tableSessionCode, null, null)) {
            if (SecurityUtils.getCurrentUserId() == null && (tableSessionCode == null || tableSessionCode.isBlank())) {
                throw new BusinessException(
                        "UNAUTHORIZED",
                        "Vui lòng đăng nhập hoặc sử dụng phiên đặt món tại bàn (QR) hợp lệ để yêu cầu xuất hóa đơn VAT",
                        HttpStatus.UNAUTHORIZED
                );
            }
            throw new BusinessException(
                    "FORBIDDEN",
                    "Bạn không có quyền gửi yêu cầu xuất hóa đơn cho giao dịch này",
                    HttpStatus.FORBIDDEN
            );
        }

        ensureNoDuplicateActiveRequestOrVatInvoice(payment, orders);

        InvoiceProviderConfig config = providerRegistry.getActiveConfig();
        ComputedTaxBreakdown breakdown = computeTaxBreakdown(payment, orders, config);

        String currentUserId = SecurityUtils.getCurrentUserId();
        String customerId = currentUserId;
        if (customerId == null && !orders.isEmpty()) {
            customerId = trimToNull(orders.get(0).getUserId());
        }

        String rawGuestToken = null;
        String guestTokenHash = null;
        if (currentUserId == null) {
            rawGuestToken = branchAccessResolver.generateGuestAccessToken();
            guestTokenHash = branchAccessResolver.sha256Hex(rawGuestToken);
        }

        InvoiceRequest created = persistNewRequest(
                payment,
                orders,
                breakdown,
                customerId,
                guestTokenHash,
                dto,
                currentUserId != null ? currentUserId : "QR_GUEST",
                SecurityUtils.primaryRoleLabel(),
                "SUBMITTED",
                "Khách hàng gửi yêu cầu xuất hóa đơn điện tử VAT"
        );

        notificationHelper.notifyBranchCashiersNewRequest(created, breakdown.orderIds());
        log.info("Submitted VAT invoice request {} for payment #{} (branch #{})",
                created.getRequestCode(), payment.getId(), payment.getBranchId());

        return mapToResponse(created, payment, orders, rawGuestToken);
    }

    @Override
    @Transactional
    public InvoiceRequestResponse createByCashier(SubmitInvoiceRequestDto dto) {
        validateBuyerCompanyInput(
                dto.getCompanyName(),
                dto.getTaxCode(),
                dto.getCompanyAddress(),
                dto.getEmail(),
                dto.getPhone()
        );

        Payment payment = resolveTargetSuccessPayment(dto.getPaymentId(), dto.getOrderId());
        branchAccessResolver.requireCashierOfBranch(payment.getBranchId());

        List<OrderDto> orders = loadOrdersForPayment(payment);
        ensureNoDuplicateActiveRequestOrVatInvoice(payment, orders);

        InvoiceProviderConfig config = providerRegistry.getActiveConfig();
        ComputedTaxBreakdown breakdown = computeTaxBreakdown(payment, orders, config);

        String customerId = !orders.isEmpty() ? trimToNull(orders.get(0).getUserId()) : trimToNull(payment.getCreatedBy());
        String cashierUserId = SecurityUtils.getCurrentUserId();

        InvoiceRequest created = persistNewRequest(
                payment,
                orders,
                breakdown,
                customerId,
                null,
                dto,
                cashierUserId,
                "CASHIER",
                "CREATED_BY_CASHIER",
                "Thu ngân tạo yêu cầu xuất hóa đơn VAT thay cho khách hàng tại quầy"
        );

        if (Boolean.TRUE.equals(dto.getIssueImmediately())) {
            return executeIssueWorkflow(created, payment, orders, cashierUserId, false);
        }

        return mapToResponse(created, payment, orders, null);
    }

    @Override
    @Transactional(readOnly = true)
    public InvoiceRequestResponse getRequestById(Long id, String tableSessionCode, String invoiceAccessToken) {
        InvoiceRequest req = requestRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Yêu cầu xuất hóa đơn", id));
        Payment payment = paymentRepository.findById(req.getPaymentId()).orElse(null);
        List<OrderDto> orders = payment != null ? loadOrdersForPayment(payment) : Collections.emptyList();

        assertCanAccessRequest(req, payment, orders, tableSessionCode, invoiceAccessToken);
        return mapToResponse(req, payment, orders, null);
    }

    @Override
    @Transactional(readOnly = true)
    public InvoiceRequestResponse getLatestByPayment(Long paymentId, String tableSessionCode, String invoiceAccessToken) {
        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", paymentId));
        List<OrderDto> orders = loadOrdersForPayment(payment);
        InvoiceRequest latest = requestRepository.findByPaymentIdOrderByIdDesc(paymentId)
                .stream().findFirst()
                .orElseThrow(() -> new BusinessException(
                        "INVOICE_REQUEST_NOT_FOUND",
                        "Giao dịch #" + paymentId + " chưa có yêu cầu xuất hóa đơn VAT",
                        HttpStatus.NOT_FOUND
                ));

        assertCanAccessRequest(latest, payment, orders, tableSessionCode, invoiceAccessToken);
        return mapToResponse(latest, payment, orders, null);
    }

    @Override
    @Transactional(readOnly = true)
    public InvoiceRequestResponse getLatestByOrder(Long orderId, String tableSessionCode, String invoiceAccessToken) {
        List<Payment> payments = paymentRepository.findByOrderId(orderId);
        if (payments.isEmpty()) {
            throw new BusinessException("PAYMENT_NOT_FOUND", "Chưa tìm thấy giao dịch thanh toán của đơn #" + orderId, HttpStatus.NOT_FOUND);
        }
        Payment target = payments.stream()
                .filter(p -> p.getStatus() == PaymentStatus.Success)
                .findFirst()
                .orElse(payments.get(0));
        return getLatestByPayment(target.getId(), tableSessionCode, invoiceAccessToken);
    }

    @Override
    @Transactional(readOnly = true)
    public Page<InvoiceRequestResponse> getMyRequests(String customerId, Pageable pageable) {
        if (customerId == null || customerId.isBlank()) {
            throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập để xem danh sách yêu cầu xuất hóa đơn", HttpStatus.UNAUTHORIZED);
        }
        return requestRepository.findByCustomerIdOrderByCreatedAtDesc(customerId, pageable)
                .map(req -> {
                    Payment p = paymentRepository.findById(req.getPaymentId()).orElse(null);
                    return mapToResponse(req, p, null, null);
                });
    }

    @Override
    @Transactional(readOnly = true)
    public Page<InvoiceRequestResponse> searchRequests(
            Integer requestedBranchId,
            InvoiceRequestStatus status,
            String taxCode,
            String companyName,
            String transactionCode,
            String q,
            LocalDateTime fromDate,
            LocalDateTime toDate,
            Pageable pageable
    ) {
        Integer scopedBranchId = branchAccessResolver.resolveScopedBranchId(requestedBranchId);
        Page<InvoiceRequest> page = requestRepository.searchRequests(
                scopedBranchId,
                status,
                trimToNull(taxCode),
                trimToNull(companyName),
                trimToNull(transactionCode),
                trimToNull(q),
                fromDate,
                toDate,
                pageable
        );
        return page.map(req -> {
            Payment p = paymentRepository.findById(req.getPaymentId()).orElse(null);
            return mapToResponse(req, p, null, null);
        });
    }

    @Override
    @Transactional
    public InvoiceRequestResponse supplementRequest(
            Long id,
            SupplementInvoiceRequestDto dto,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        InvoiceRequest req = requestRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Yêu cầu xuất hóa đơn", id));
        final Long targetPaymentId = req.getPaymentId();
        Payment payment = paymentRepository.findById(targetPaymentId)
                .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", targetPaymentId));
        List<OrderDto> orders = loadOrdersForPayment(payment);

        if (!branchAccessResolver.verifyCustomerOrGuestPaymentOwnership(payment, orders, tableSessionCode, invoiceAccessToken, req)) {
            throw new BusinessException("FORBIDDEN", "Bạn không có quyền cập nhật yêu cầu xuất hóa đơn này", HttpStatus.FORBIDDEN);
        }

        assertVersionMatches(req, dto.getVersion());
        req.getStatus().assertCanTransitionTo(InvoiceRequestStatus.PENDING);

        validateBuyerCompanyInput(
                dto.getCompanyName(),
                dto.getTaxCode(),
                dto.getCompanyAddress(),
                dto.getEmail(),
                dto.getPhone()
        );

        InvoiceRequestStatus prev = req.getStatus();
        req.setCompanyName(dto.getCompanyName().trim());
        req.setTaxCode(dto.getTaxCode().trim());
        req.setCompanyAddress(dto.getCompanyAddress().trim());
        req.setBuyerName(trimToNull(dto.getBuyerName()));
        req.setEmail(dto.getEmail().trim());
        req.setPhone(trimToNull(dto.getPhone()));
        req.setNote(trimToNull(dto.getNote()));
        req.setStatus(InvoiceRequestStatus.PENDING);
        req.setInformationRequiredReason(null);

        String actor = SecurityUtils.getCurrentUserId() != null ? SecurityUtils.getCurrentUserId() : "QR_GUEST";
        recordHistory(req, prev, InvoiceRequestStatus.PENDING, "CUSTOMER_SUPPLEMENTED", actor, SecurityUtils.primaryRoleLabel(),
                "Khách hàng đã bổ sung thông tin hóa đơn VAT");
        req = requestRepository.saveAndFlush(req);

        List<Long> orderIds = payment.getAllocations().stream().map(PaymentOrderAllocation::getOrderId).toList();
        notificationHelper.notifyBranchCashiersNewRequest(req, orderIds);

        return mapToResponse(req, payment, orders, null);
    }

    @Override
    @Transactional
    public InvoiceRequestResponse cancelRequest(
            Long id,
            String reason,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        InvoiceRequest req = requestRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Yêu cầu xuất hóa đơn", id));
        Payment payment = paymentRepository.findById(req.getPaymentId()).orElse(null);
        List<OrderDto> orders = payment != null ? loadOrdersForPayment(payment) : Collections.emptyList();

        if (!branchAccessResolver.verifyCustomerOrGuestPaymentOwnership(payment, orders, tableSessionCode, invoiceAccessToken, req)) {
            throw new BusinessException("FORBIDDEN", "Bạn không có quyền hủy yêu cầu xuất hóa đơn này", HttpStatus.FORBIDDEN);
        }

        req.getStatus().assertCanTransitionTo(InvoiceRequestStatus.CANCELLED);

        InvoiceRequestStatus prev = req.getStatus();
        req.setStatus(InvoiceRequestStatus.CANCELLED);
        req.setActivePaymentLock(null);

        String actor = SecurityUtils.getCurrentUserId() != null ? SecurityUtils.getCurrentUserId() : "QR_GUEST";
        recordHistory(
                req,
                prev,
                InvoiceRequestStatus.CANCELLED,
                "CUSTOMER_CANCELLED",
                actor,
                SecurityUtils.primaryRoleLabel(),
                trimToNull(reason) != null ? reason.trim() : "Khách hàng hủy yêu cầu xuất hóa đơn"
        );
        req = requestRepository.saveAndFlush(req);
        return mapToResponse(req, payment, orders, null);
    }

    @Override
    @Transactional
    public InvoiceRequestResponse requestAdditionalInformation(Long id, ReasonActionDto dto) {
        InvoiceRequest req = requestRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Yêu cầu xuất hóa đơn", id));
        branchAccessResolver.requireCashierOfBranch(req.getBranchId());
        assertVersionMatches(req, dto != null ? dto.getVersion() : null);

        String reason = dto != null ? trimToNull(dto.getReason()) : null;
        if (reason == null) {
            throw new BusinessException("REASON_REQUIRED", "Bắt buộc nhập lý do yêu cầu khách hàng bổ sung thông tin", HttpStatus.BAD_REQUEST);
        }

        req.getStatus().assertCanTransitionTo(InvoiceRequestStatus.NEED_INFORMATION);

        String cashierId = SecurityUtils.getCurrentUserId();
        InvoiceRequestStatus prev = req.getStatus();
        req.setStatus(InvoiceRequestStatus.NEED_INFORMATION);
        req.setInformationRequiredReason(reason);
        req.setAcceptedBy(cashierId);
        req.setEmailStatus(InvoiceEmailStatus.PENDING);

        recordHistory(req, prev, InvoiceRequestStatus.NEED_INFORMATION, "REQUEST_MORE_INFO", cashierId, "CASHIER", reason);
        req = requestRepository.saveAndFlush(req);

        Payment payment = paymentRepository.findById(req.getPaymentId()).orElse(null);
        List<Long> orderIds = payment != null
                ? payment.getAllocations().stream().map(PaymentOrderAllocation::getOrderId).toList()
                : Collections.emptyList();

        EmailDispatchOutcome emailOutcome = notificationHelper.notifyCustomerNeedInformation(req, orderIds);
        req.setEmailStatus(emailOutcome.status());
        req.setEmailLastError(emailOutcome.errorMessage());
        if (emailOutcome.status() == InvoiceEmailStatus.SENT) {
            req.setEmailSentAt(LocalDateTime.now());
        }
        req = requestRepository.saveAndFlush(req);

        return mapToResponse(req, payment, null, null);
    }

    @Override
    @Transactional
    public InvoiceRequestResponse rejectRequest(Long id, ReasonActionDto dto) {
        InvoiceRequest req = requestRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Yêu cầu xuất hóa đơn", id));
        branchAccessResolver.requireCashierOfBranch(req.getBranchId());
        assertVersionMatches(req, dto != null ? dto.getVersion() : null);

        String reason = dto != null ? trimToNull(dto.getReason()) : null;
        if (reason == null) {
            throw new BusinessException("REASON_REQUIRED", "Bắt buộc nhập lý do từ chối yêu cầu xuất hóa đơn", HttpStatus.BAD_REQUEST);
        }

        req.getStatus().assertCanTransitionTo(InvoiceRequestStatus.REJECTED);

        String cashierId = SecurityUtils.getCurrentUserId();
        InvoiceRequestStatus prev = req.getStatus();
        req.setStatus(InvoiceRequestStatus.REJECTED);
        req.setRejectionReason(reason);
        req.setActivePaymentLock(null);
        req.setProcessedBy(cashierId);
        req.setProcessedAt(LocalDateTime.now());
        req.setEmailStatus(InvoiceEmailStatus.PENDING);

        recordHistory(req, prev, InvoiceRequestStatus.REJECTED, "REJECTED", cashierId, "CASHIER", reason);
        req = requestRepository.saveAndFlush(req);

        Payment payment = paymentRepository.findById(req.getPaymentId()).orElse(null);
        List<Long> orderIds = payment != null
                ? payment.getAllocations().stream().map(PaymentOrderAllocation::getOrderId).toList()
                : Collections.emptyList();

        EmailDispatchOutcome emailOutcome = notificationHelper.notifyCustomerRejected(req, orderIds);
        req.setEmailStatus(emailOutcome.status());
        req.setEmailLastError(emailOutcome.errorMessage());
        if (emailOutcome.status() == InvoiceEmailStatus.SENT) {
            req.setEmailSentAt(LocalDateTime.now());
        }
        req = requestRepository.saveAndFlush(req);

        return mapToResponse(req, payment, null, null);
    }

    @Override
    @Transactional
    public InvoiceRequestResponse processAndIssue(Long id, ProcessInvoiceRequestDto dto) {
        InvoiceRequest req = requestRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Yêu cầu xuất hóa đơn", id));
        branchAccessResolver.requireCashierOfBranch(req.getBranchId());

        // Idempotent nếu yêu cầu đã được phát hành trước đó với cùng người/retry nhanh
        if (req.getStatus() == InvoiceRequestStatus.ISSUED) {
            Payment p = paymentRepository.findById(req.getPaymentId()).orElse(null);
            return mapToResponse(req, p, null, null);
        }

        assertVersionMatches(req, dto != null ? dto.getVersion() : null);
        req.getStatus().assertCanTransitionTo(InvoiceRequestStatus.PROCESSING);

        Payment payment = paymentRepository.findById(req.getPaymentId())
                .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", req.getPaymentId()));
        if (payment.getStatus() != PaymentStatus.Success) {
            throw new BusinessException("PAYMENT_NOT_SUCCESS", "Giao dịch chưa thanh toán thành công", HttpStatus.CONFLICT);
        }

        List<OrderDto> orders = loadOrdersForPayment(payment);
        String cashierId = SecurityUtils.getCurrentUserId();
        return executeIssueWorkflow(req, payment, orders, cashierId, false);
    }

    @Override
    @Transactional
    public InvoiceRequestResponse retryFailedIssue(Long id, ProcessInvoiceRequestDto dto) {
        InvoiceRequest req = requestRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Yêu cầu xuất hóa đơn", id));
        branchAccessResolver.requireCashierOfBranch(req.getBranchId());
        assertVersionMatches(req, dto != null ? dto.getVersion() : null);

        if (req.getStatus() == InvoiceRequestStatus.ISSUED) {
            Payment p = paymentRepository.findById(req.getPaymentId()).orElse(null);
            return mapToResponse(req, p, null, null);
        }
        req.getStatus().assertCanTransitionTo(InvoiceRequestStatus.PROCESSING);

        Payment payment = paymentRepository.findById(req.getPaymentId())
                .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", req.getPaymentId()));
        List<OrderDto> orders = loadOrdersForPayment(payment);
        String cashierId = SecurityUtils.getCurrentUserId();

        if (dto != null && trimToNull(dto.getNote()) != null) {
            req.setNote(dto.getNote().trim());
        }

        return executeIssueWorkflow(req, payment, orders, cashierId, true);
    }

    @Override
    @Transactional
    public InvoiceRequestResponse resendInvoiceEmail(Long id) {
        InvoiceRequest req = requestRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Yêu cầu xuất hóa đơn", id));
        branchAccessResolver.requireCashierOfBranch(req.getBranchId());

        if (req.getStatus() != InvoiceRequestStatus.ISSUED) {
            throw new BusinessException(
                    "INVOICE_NOT_ISSUED",
                    "Chỉ có thể gửi lại email hóa đơn khi yêu cầu đã ở trạng thái ISSUED",
                    HttpStatus.CONFLICT
            );
        }

        Invoice invoice = invoiceRepository.findFirstByInvoiceRequestIdOrderByIdDesc(req.getId())
                .orElseThrow(() -> new BusinessException("INVOICE_NOT_FOUND", "Không tìm thấy hóa đơn đã phát hành của yêu cầu này", HttpStatus.NOT_FOUND));

        // Tuyệt đối KHÔNG gọi lại provider.issueInvoice — chỉ render PDF/XML từ hóa đơn đã có và gửi lại email
        InvoicePdfModel pdfModel = buildPdfModel(invoice, req);
        InvoiceProvider provider = providerRegistry.getProvider(
                invoice.getProviderName() != null ? invoice.getProviderName() : "MOCK"
        );
        byte[] pdfBytes = provider.renderPdf(pdfModel);
        byte[] xmlBytes = provider.renderXml(pdfModel);

        // Khi thu ngân chủ động bấm gửi lại email, không áp dụng cờ giả lập lỗi ghi chú cũ trừ khi email chứa fail-email
        InvoiceRequest sanitizedReqForResend = InvoiceRequest.builder()
                .id(req.getId())
                .customerId(req.getCustomerId())
                .requestCode(req.getRequestCode())
                .build();
        EmailDispatchOutcome outcome = notificationHelper.sendIssuedInvoiceEmail(invoice, sanitizedReqForResend, pdfBytes, xmlBytes);

        String cashierId = SecurityUtils.getCurrentUserId();
        req.setEmailStatus(outcome.status());
        req.setEmailLastError(outcome.errorMessage());
        invoice.setEmailStatus(outcome.status());
        invoice.setEmailLastError(outcome.errorMessage());
        if (outcome.status() == InvoiceEmailStatus.SENT) {
            LocalDateTime sentAt = LocalDateTime.now();
            req.setEmailSentAt(sentAt);
            invoice.setEmailSentAt(sentAt);
            recordHistory(req, InvoiceRequestStatus.ISSUED, InvoiceRequestStatus.ISSUED,
                    "EMAIL_RESENT", cashierId, "CASHIER", "Đã gửi lại email hóa đơn thành công tới " + invoice.getEmail());
        } else {
            recordHistory(req, InvoiceRequestStatus.ISSUED, InvoiceRequestStatus.ISSUED,
                    "EMAIL_RESEND_FAILED", cashierId, "CASHIER", "Gửi lại email thất bại: " + outcome.errorMessage());
        }

        invoiceRepository.save(invoice);
        req = requestRepository.saveAndFlush(req);

        Payment payment = paymentRepository.findById(req.getPaymentId()).orElse(null);
        return mapToResponse(req, payment, null, null);
    }

    @Override
    @Transactional(readOnly = true)
    public InvoiceStatisticsResponse getStatistics(
            Integer requestedBranchId,
            LocalDateTime fromDate,
            LocalDateTime toDate
    ) {
        Integer scopedBranchId = branchAccessResolver.resolveScopedBranchId(requestedBranchId);

        List<InvoiceRequest> requests = requestRepository.findForStatistics(scopedBranchId, fromDate, toDate);
        List<Invoice> issuedInvoices = invoiceRepository.findIssuedForStatistics(scopedBranchId, fromDate, toDate);

        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (InvoiceRequestStatus st : InvoiceRequestStatus.values()) {
            byStatus.put(st.name(), 0L);
        }
        for (InvoiceRequest r : requests) {
            byStatus.compute(r.getStatus().name(), (k, v) -> (v == null ? 0L : v) + 1L);
        }

        BigDecimal totalSub = BigDecimal.ZERO;
        BigDecimal totalTax = BigDecimal.ZERO;
        BigDecimal totalVal = BigDecimal.ZERO;
        for (Invoice inv : issuedInvoices) {
            if (inv.getInvoiceType() == InvoiceType.ADJUSTMENT) {
                continue;
            }
            totalSub = totalSub.add(inv.getSubtotalAmount() != null ? inv.getSubtotalAmount() : BigDecimal.ZERO);
            totalTax = totalTax.add(inv.getVatAmount() != null ? inv.getVatAmount() : BigDecimal.ZERO);
            totalVal = totalVal.add(inv.getTotalAmount() != null ? inv.getTotalAmount() : BigDecimal.ZERO);
        }

        // Thống kê theo ngày
        DateTimeFormatter dayFmt = DateTimeFormatter.ofPattern("yyyy-MM-dd");
        Map<String, DailyInvoiceStat> dailyMap = new TreeMap<>();
        for (InvoiceRequest r : requests) {
            LocalDateTime dt = r.getRequestedAt() != null ? r.getRequestedAt() : r.getCreatedAt();
            if (dt == null) continue;
            String key = dayFmt.format(dt);
            DailyInvoiceStat stat = dailyMap.computeIfAbsent(key, d -> DailyInvoiceStat.builder()
                    .date(d)
                    .subtotalAmount(BigDecimal.ZERO)
                    .taxAmount(BigDecimal.ZERO)
                    .totalAmount(BigDecimal.ZERO)
                    .build());
            stat.setRequestCount(stat.getRequestCount() + 1);
        }
        for (Invoice inv : issuedInvoices) {
            if (inv.getInvoiceType() == InvoiceType.ADJUSTMENT) continue;
            LocalDateTime dt = inv.getIssuedAt() != null ? inv.getIssuedAt() : inv.getCreatedAt();
            if (dt == null) continue;
            String key = dayFmt.format(dt);
            DailyInvoiceStat stat = dailyMap.computeIfAbsent(key, d -> DailyInvoiceStat.builder()
                    .date(d)
                    .subtotalAmount(BigDecimal.ZERO)
                    .taxAmount(BigDecimal.ZERO)
                    .totalAmount(BigDecimal.ZERO)
                    .build());
            stat.setIssuedCount(stat.getIssuedCount() + 1);
            stat.setSubtotalAmount(stat.getSubtotalAmount().add(inv.getSubtotalAmount() != null ? inv.getSubtotalAmount() : BigDecimal.ZERO));
            stat.setTaxAmount(stat.getTaxAmount().add(inv.getVatAmount() != null ? inv.getVatAmount() : BigDecimal.ZERO));
            stat.setTotalAmount(stat.getTotalAmount().add(inv.getTotalAmount() != null ? inv.getTotalAmount() : BigDecimal.ZERO));
        }

        // Thống kê theo chi nhánh (cho Admin hoặc chi nhánh hiện tại của Manager)
        Map<Integer, BranchInvoiceStat> branchMap = new TreeMap<>();
        for (InvoiceRequest r : requests) {
            Integer bId = r.getBranchId() != null ? r.getBranchId() : 1;
            BranchInvoiceStat bs = branchMap.computeIfAbsent(bId, id -> {
                BranchDto b = fetchBranch(id);
                return BranchInvoiceStat.builder()
                        .branchId(id)
                        .branchName(b != null ? b.getName() : "Chi nhánh #" + id)
                        .subtotalAmount(BigDecimal.ZERO)
                        .taxAmount(BigDecimal.ZERO)
                        .totalAmount(BigDecimal.ZERO)
                        .build();
            });
            if (r.getStatus() == InvoiceRequestStatus.PENDING || r.getStatus() == InvoiceRequestStatus.NEED_INFORMATION) {
                bs.setPendingCount(bs.getPendingCount() + 1);
            } else if (r.getStatus() == InvoiceRequestStatus.FAILED) {
                bs.setFailedCount(bs.getFailedCount() + 1);
            }
        }
        for (Invoice inv : issuedInvoices) {
            if (inv.getInvoiceType() == InvoiceType.ADJUSTMENT) continue;
            Integer bId = inv.getBranchId() != null ? inv.getBranchId() : 1;
            BranchInvoiceStat bs = branchMap.computeIfAbsent(bId, id -> {
                BranchDto b = fetchBranch(id);
                return BranchInvoiceStat.builder()
                        .branchId(id)
                        .branchName(b != null ? b.getName() : "Chi nhánh #" + id)
                        .subtotalAmount(BigDecimal.ZERO)
                        .taxAmount(BigDecimal.ZERO)
                        .totalAmount(BigDecimal.ZERO)
                        .build();
            });
            bs.setIssuedCount(bs.getIssuedCount() + 1);
            bs.setSubtotalAmount(bs.getSubtotalAmount().add(inv.getSubtotalAmount() != null ? inv.getSubtotalAmount() : BigDecimal.ZERO));
            bs.setTaxAmount(bs.getTaxAmount().add(inv.getVatAmount() != null ? inv.getVatAmount() : BigDecimal.ZERO));
            bs.setTotalAmount(bs.getTotalAmount().add(inv.getTotalAmount() != null ? inv.getTotalAmount() : BigDecimal.ZERO));
        }

        long activeIssuedCount = issuedInvoices.stream()
                .filter(i -> i.getInvoiceType() != InvoiceType.ADJUSTMENT)
                .count();

        return InvoiceStatisticsResponse.builder()
                .branchId(scopedBranchId)
                .totalRequests(requests.size())
                .pendingCount(byStatus.getOrDefault(InvoiceRequestStatus.PENDING.name(), 0L))
                .needInfoCount(byStatus.getOrDefault(InvoiceRequestStatus.NEED_INFORMATION.name(), 0L))
                .processingCount(byStatus.getOrDefault(InvoiceRequestStatus.PROCESSING.name(), 0L))
                .issuedRequestCount(byStatus.getOrDefault(InvoiceRequestStatus.ISSUED.name(), 0L))
                .failedCount(byStatus.getOrDefault(InvoiceRequestStatus.FAILED.name(), 0L))
                .rejectedCount(byStatus.getOrDefault(InvoiceRequestStatus.REJECTED.name(), 0L))
                .cancelledCount(byStatus.getOrDefault(InvoiceRequestStatus.CANCELLED.name(), 0L))
                .totalIssuedInvoices(activeIssuedCount)
                .totalSubtotalAmount(totalSub)
                .totalTaxAmount(totalTax)
                .totalInvoiceAmount(totalVal)
                .requestsByStatus(byStatus)
                .dailyStats(new ArrayList<>(dailyMap.values()))
                .branchStats(new ArrayList<>(branchMap.values()))
                .build();
    }

    @Override
    @Transactional
    public List<InvoiceProviderConfigResponse> listProviderConfigs() {
        if (!SecurityUtils.isAdmin()) {
            throw new BusinessException("FORBIDDEN", "Chỉ Quản trị viên (Admin) mới được quản lý cấu hình nhà cung cấp hóa đơn điện tử", HttpStatus.FORBIDDEN);
        }
        return providerRegistry.ensureDefaultConfigs().stream()
                .map(this::mapProviderConfig)
                .collect(Collectors.toList());
    }

    @Override
    @Transactional
    public InvoiceProviderConfigResponse updateProviderConfig(String providerCode, UpdateInvoiceProviderConfigRequest dto) {
        if (!SecurityUtils.isAdmin()) {
            throw new BusinessException("FORBIDDEN", "Chỉ Quản trị viên (Admin) mới được cập nhật nhà cung cấp hóa đơn điện tử", HttpStatus.FORBIDDEN);
        }
        providerRegistry.ensureDefaultConfigs();
        InvoiceProviderConfig config = providerConfigRepository.findByProviderCode(providerCode.toUpperCase(Locale.ROOT))
                .orElseThrow(() -> new BusinessException("UNKNOWN_PROVIDER", "Không tìm thấy nhà cung cấp: " + providerCode, HttpStatus.NOT_FOUND));

        InvoiceProvider bean = providerRegistry.getProvider(config.getProviderCode());
        if (Boolean.TRUE.equals(dto.getIsActiveDefault()) && !bean.areCredentialsConfigured()) {
            throw new BusinessException(
                    "PROVIDER_CREDENTIALS_MISSING",
                    "Không thể đặt " + config.getProviderName() + " làm nhà cung cấp mặc định vì chưa cấu hình Environment Variables xác thực",
                    HttpStatus.CONFLICT
            );
        }

        if (dto.getEnabled() != null) config.setEnabled(dto.getEnabled());
        if (dto.getApiBaseUrl() != null) config.setApiBaseUrl(dto.getApiBaseUrl().trim());
        if (trimToNull(dto.getSellerName()) != null) config.setSellerName(dto.getSellerName().trim());
        if (trimToNull(dto.getSellerTaxCode()) != null) config.setSellerTaxCode(dto.getSellerTaxCode().trim());
        if (trimToNull(dto.getSellerAddress()) != null) config.setSellerAddress(dto.getSellerAddress().trim());
        if (dto.getSellerPhone() != null) config.setSellerPhone(trimToNull(dto.getSellerPhone()));
        if (dto.getSellerEmail() != null) config.setSellerEmail(trimToNull(dto.getSellerEmail()));
        if (trimToNull(dto.getInvoiceSymbol()) != null) config.setInvoiceSymbol(dto.getInvoiceSymbol().trim());
        if (trimToNull(dto.getTemplateCode()) != null) config.setTemplateCode(dto.getTemplateCode().trim());
        if (dto.getDefaultFoodVatRate() != null) config.setDefaultFoodVatRate(dto.getDefaultFoodVatRate());
        if (dto.getDefaultServiceVatRate() != null) config.setDefaultServiceVatRate(dto.getDefaultServiceVatRate());
        if (dto.getMockMode() != null) config.setMockMode(dto.getMockMode());
        if (dto.getTimeoutMs() != null && dto.getTimeoutMs() >= 1000) config.setTimeoutMs(dto.getTimeoutMs());

        if (Boolean.TRUE.equals(dto.getIsActiveDefault())) {
            config.setEnabled(true);
            for (InvoiceProviderConfig other : providerConfigRepository.findAll()) {
                other.setIsActiveDefault(other.getProviderCode().equals(config.getProviderCode()));
                providerConfigRepository.save(other);
            }
        }
        config.setUpdatedBy(SecurityUtils.getCurrentUserId());
        config = providerConfigRepository.save(config);
        return mapProviderConfig(config);
    }

    // =========================================================================
    // Core Workflow Execution & Helpers
    // =========================================================================

    private InvoiceRequestResponse executeIssueWorkflow(
            InvoiceRequest req,
            Payment payment,
            List<OrderDto> orders,
            String cashierId,
            boolean isRetry
    ) {
        InvoiceRequestStatus previousStatus = req.getStatus();
        req.setStatus(InvoiceRequestStatus.PROCESSING);
        if (req.getAcceptedBy() == null) {
            req.setAcceptedBy(cashierId);
        }
        if (req.getProviderAttemptRef() == null || req.getProviderAttemptRef().isBlank()) {
            req.setProviderAttemptRef("SC-VAT-" + req.getId() + "-" + req.getPaymentId());
        }

        recordHistory(
                req,
                previousStatus,
                InvoiceRequestStatus.PROCESSING,
                isRetry ? "RETRY_STARTED" : "PROCESSING_STARTED",
                cashierId,
                "CASHIER",
                isRetry ? "Thu ngân đối soát với nhà cung cấp và thực hiện lại phát hành hóa đơn" : "Thu ngân tiếp nhận và bắt đầu xử lý phát hành hóa đơn"
        );
        req = requestRepository.saveAndFlush(req);

        // 1. Kiểm tra trong DB xem đã có hóa đơn gắn với invoiceRequestId hoặc providerAttemptRef chưa (chống trùng nội bộ)
        final String attemptRef = req.getProviderAttemptRef();
        Optional<Invoice> existingForThisReq = invoiceRepository.findFirstByInvoiceRequestIdOrderByIdDesc(req.getId())
                .or(() -> invoiceRepository.findByProviderReference(attemptRef));
        if (existingForThisReq.isPresent() && existingForThisReq.get().getStatus() == InvoiceStatus.Issued) {
            Invoice already = existingForThisReq.get();
            req.setStatus(InvoiceRequestStatus.ISSUED);
            req.setFailureReason(null);
            req.setProcessedBy(cashierId);
            req.setProcessedAt(already.getIssuedAt() != null ? already.getIssuedAt() : LocalDateTime.now());
            recordHistory(req, InvoiceRequestStatus.PROCESSING, InvoiceRequestStatus.ISSUED,
                    "RECONCILED_EXISTING_DB", cashierId, "CASHIER",
                    "Đối soát phát hiện hóa đơn #" + already.getInvoiceNumber() + " đã tồn tại, đồng bộ trạng thái ISSUED");
            req = requestRepository.saveAndFlush(req);
            return mapToResponse(req, payment, orders, null);
        }

        InvoiceProviderConfig config = providerRegistry.getActiveConfig();
        InvoiceProvider provider = providerRegistry.getProvider(config.getProviderCode());
        BranchDto branch = fetchBranch(req.getBranchId());
        List<InvoiceLineSnapshot> snapshotItems = parseSnapshotItems(req.getItemsSnapshotJson());
        List<Long> orderIds = payment.getAllocations().stream().map(PaymentOrderAllocation::getOrderId).toList();

        // Kiểm tra xem trước đó đã có hóa đơn gốc (bán lẻ "Khách lẻ") cho giao dịch/đơn này chưa [Rule 14]
        Invoice priorInvoice = findLatestActiveInvoice(payment, orders);
        boolean isReplacingPrior = priorInvoice != null && priorInvoice.getStatus() == InvoiceStatus.Issued;

        try {
            ProviderIssueResult providerResult = null;
            boolean reconciledFromProvider = false;

            // 2. Khi retry từ trạng thái FAILED (hoặc nghi ngờ timeout), bắt buộc đối soát với nhà cung cấp TRƯỚC khi phát hành lại [Rule 13]
            Optional<ProviderInvoiceData> remoteExisting = provider.getInvoiceByReference(req.getProviderAttemptRef(), config);
            if (remoteExisting.isPresent() && "ISSUED".equalsIgnoreCase(remoteExisting.get().getStatus())) {
                ProviderInvoiceData r = remoteExisting.get();
                providerResult = ProviderIssueResult.builder()
                        .providerCode(r.getProviderCode())
                        .providerReference(r.getProviderReference())
                        .invoiceNumber(r.getInvoiceNumber())
                        .invoiceSymbol(r.getInvoiceSymbol())
                        .templateCode(r.getTemplateCode())
                        .lookupCode(r.getLookupCode())
                        .lookupUrl(r.getLookupUrl())
                        .simulated(r.isSimulated())
                        .issuedAt(r.getIssuedAt())
                        .build();
                reconciledFromProvider = true;
                log.info("Reconciled already-issued invoice {} from provider {} for ref {} without re-issuing",
                        r.getInvoiceNumber(), r.getProviderCode(), req.getProviderAttemptRef());
            } else {
                ProviderIssueCommand issueCmd = ProviderIssueCommand.builder()
                        .providerReference(req.getProviderAttemptRef())
                        .invoiceRequestId(req.getId())
                        .paymentId(req.getPaymentId())
                        .branchId(req.getBranchId())
                        .companyName(req.getCompanyName())
                        .taxCode(req.getTaxCode())
                        .companyAddress(req.getCompanyAddress())
                        .buyerName(req.getBuyerName() != null ? req.getBuyerName() : req.getCompanyName())
                        .email(req.getEmail())
                        .phone(req.getPhone())
                        .note(req.getNote())
                        .sellerName(config.getSellerName())
                        .sellerTaxCode(config.getSellerTaxCode())
                        .sellerAddress(branch != null && branch.getAddress() != null ? branch.getAddress() : config.getSellerAddress())
                        .sellerPhone(branch != null && branch.getPhone() != null ? branch.getPhone() : config.getSellerPhone())
                        .invoiceSymbol(config.getInvoiceSymbol())
                        .templateCode(config.getTemplateCode())
                        .subtotalAmount(req.getSubtotalAmount())
                        .taxAmount(req.getTaxAmount())
                        .totalAmount(req.getTotalAmount())
                        .items(snapshotItems)
                        .config(config)
                        .build();

                if (isReplacingPrior) {
                    providerResult = provider.replaceInvoice(ProviderReplaceCommand.builder()
                            .originalInvoiceId(priorInvoice.getId())
                            .originalInvoiceNumber(priorInvoice.getInvoiceNumber())
                            .originalSymbol(priorInvoice.getSymbol())
                            .reason("Thay thế hóa đơn bán lẻ #" + priorInvoice.getInvoiceNumber() + " theo yêu cầu xuất hóa đơn VAT của khách hàng")
                            .replacement(issueCmd)
                            .build());
                } else {
                    providerResult = provider.issueInvoice(issueCmd);
                }
            }

            // Nếu thay thế hóa đơn bán lẻ đã lập trước đó -> chuyển hóa đơn cũ sang Replaced, nhả khóa active_order_id [Rule 14]
            if (isReplacingPrior) {
                priorInvoice.setStatus(InvoiceStatus.Replaced);
                priorInvoice.setActiveOriginalPaymentLock(null);
                for (InvoiceOrder io : priorInvoice.getOrders()) {
                    io.setIsActive(false);
                    invoiceOrderRepository.save(io);
                }
                invoiceRepository.saveAndFlush(priorInvoice);
            }

            // Nếu trước đó có bản nháp Requested (chưa Issued) -> hủy bản nháp đó để không kẹt uq_one_active_invoice_per_order
            if (priorInvoice != null && priorInvoice.getStatus() == InvoiceStatus.Requested) {
                priorInvoice.setStatus(InvoiceStatus.Cancelled);
                for (InvoiceOrder io : priorInvoice.getOrders()) {
                    io.setIsActive(false);
                    invoiceOrderRepository.save(io);
                }
                invoiceRepository.saveAndFlush(priorInvoice);
            }

            BigDecimal dominantVatRate = snapshotItems.stream()
                    .map(InvoiceLineSnapshot::getVatRate)
                    .filter(Objects::nonNull)
                    .findFirst()
                    .orElse(config.getDefaultFoodVatRate());

            Invoice issuedInvoice = Invoice.builder()
                    .invoiceRequestId(req.getId())
                    .paymentId(payment.getId())
                    .branchId(req.getBranchId())
                    .invoiceNumber(providerResult.getInvoiceNumber())
                    .symbol(providerResult.getInvoiceSymbol())
                    .templateCode(providerResult.getTemplateCode())
                    .companyName(req.getCompanyName())
                    .buyerName(req.getBuyerName() != null && !req.getBuyerName().isBlank() ? req.getBuyerName() : req.getCompanyName())
                    .buyerTaxCode(req.getTaxCode())
                    .buyerAddress(truncate255(req.getCompanyAddress()))
                    .email(truncate100(req.getEmail()))
                    .buyerPhone(req.getPhone())
                    .sellerName(config.getSellerName())
                    .sellerTaxCode(config.getSellerTaxCode())
                    .sellerAddress(branch != null && branch.getAddress() != null ? branch.getAddress() : config.getSellerAddress())
                    .sellerPhone(branch != null && branch.getPhone() != null ? branch.getPhone() : config.getSellerPhone())
                    .subtotalAmount(req.getSubtotalAmount())
                    .vatRate(dominantVatRate)
                    .vatAmount(req.getTaxAmount())
                    .totalAmount(req.getTotalAmount())
                    .lookupCode(providerResult.getLookupCode())
                    .lookupUrl(providerResult.getLookupUrl())
                    .providerName(providerResult.getProviderCode())
                    .providerReference(providerResult.getProviderReference())
                    .invoiceType(isReplacingPrior ? InvoiceType.REPLACEMENT : InvoiceType.ORIGINAL)
                    .isSimulated(providerResult.isSimulated())
                    .status(InvoiceStatus.Issued)
                    .relatedInvoiceId(isReplacingPrior ? priorInvoice.getId() : null)
                    .relationType(isReplacingPrior ? InvoiceRelationType.Replace : null)
                    .emailStatus(InvoiceEmailStatus.PENDING)
                    .issuedAt(providerResult.getIssuedAt() != null ? providerResult.getIssuedAt() : LocalDateTime.now())
                    .issuedBy(cashierId)
                    .createdBy(req.getCustomerId() != null ? req.getCustomerId() : cashierId)
                    .build();

            issuedInvoice = invoiceRepository.saveAndFlush(issuedInvoice);
            issuedInvoice.setPdfUrl("/api/v1/invoices/" + issuedInvoice.getId() + "/pdf");
            issuedInvoice.setXmlUrl("/api/v1/invoices/" + issuedInvoice.getId() + "/xml");

            for (Long oId : orderIds) {
                InvoiceOrder link = InvoiceOrder.builder()
                        .invoice(issuedInvoice)
                        .orderId(oId)
                        .isActive(true)
                        .build();
                link = invoiceOrderRepository.save(link);
                issuedInvoice.getOrders().add(link);
            }

            int lineIdx = 1;
            for (InvoiceLineSnapshot snap : snapshotItems) {
                BigDecimal qty = snap.getQuantity() != null && snap.getQuantity().compareTo(BigDecimal.ZERO) > 0
                        ? snap.getQuantity()
                        : BigDecimal.ONE;
                InvoiceItem item = InvoiceItem.builder()
                        .invoice(issuedInvoice)
                        .lineNo(snap.getLineNo() != null ? snap.getLineNo() : lineIdx++)
                        .productId(snap.getProductId())
                        .description(truncate255(snap.getDescription()))
                        .unit(snap.getUnit() != null ? snap.getUnit() : "Món")
                        .quantity(qty)
                        .unitPrice(snap.getUnitPrice() != null ? snap.getUnitPrice().max(BigDecimal.ZERO) : BigDecimal.ZERO)
                        .subtotalAmount(snap.getSubtotalAmount() != null ? snap.getSubtotalAmount().max(BigDecimal.ZERO) : BigDecimal.ZERO)
                        .amount(snap.getTotalAmount() != null ? snap.getTotalAmount().max(BigDecimal.ZERO) : BigDecimal.ZERO)
                        .vatRate(snap.getVatRate() != null ? snap.getVatRate() : BigDecimal.ZERO)
                        .vatAmount(snap.getVatAmount() != null ? snap.getVatAmount().max(BigDecimal.ZERO) : BigDecimal.ZERO)
                        .build();
                item = invoiceItemRepository.save(item);
                issuedInvoice.getItems().add(item);
            }

            issuedInvoice = invoiceRepository.saveAndFlush(issuedInvoice);

            // Chuyển trạng thái PROCESSING -> ISSUED
            req.getStatus().assertCanTransitionTo(InvoiceRequestStatus.ISSUED);
            req.setStatus(InvoiceRequestStatus.ISSUED);
            req.setFailureReason(null);
            req.setProcessedBy(cashierId);
            req.setProcessedAt(issuedInvoice.getIssuedAt());

            recordHistory(
                    req,
                    InvoiceRequestStatus.PROCESSING,
                    InvoiceRequestStatus.ISSUED,
                    reconciledFromProvider ? "RECONCILED_AND_ISSUED" : (isReplacingPrior ? "REPLACED_AND_ISSUED" : "ISSUED"),
                    cashierId,
                    "CASHIER",
                    reconciledFromProvider
                            ? "Đối soát thành công hóa đơn #" + issuedInvoice.getInvoiceNumber() + " từ nhà cung cấp (không phát hành trùng)"
                            : (isReplacingPrior
                            ? "Phát hành hóa đơn VAT thay thế #" + issuedInvoice.getInvoiceNumber() + " cho hóa đơn bán lẻ #" + priorInvoice.getInvoiceNumber()
                            : "Phát hành thành công hóa đơn VAT số " + issuedInvoice.getInvoiceNumber())
            );

            // Bắn sự kiện RabbitMQ thông báo cho khách hàng
            notificationHelper.recordInvoiceIssuedEvent(issuedInvoice, req, orderIds);

            // Gửi email độc lập — thất bại email KHÔNG làm thay đổi trạng thái ISSUED của hóa đơn
            InvoicePdfModel pdfModel = buildPdfModel(issuedInvoice, req);
            byte[] pdfBytes = null;
            byte[] xmlBytes = null;
            try {
                pdfBytes = provider.renderPdf(pdfModel);
                xmlBytes = provider.renderXml(pdfModel);
            } catch (Exception renderEx) {
                log.warn("Non-fatal PDF/XML attachment render warning for invoice #{}: {}", issuedInvoice.getId(), renderEx.getMessage());
            }

            EmailDispatchOutcome emailOutcome = notificationHelper.sendIssuedInvoiceEmail(issuedInvoice, req, pdfBytes, xmlBytes);
            req.setEmailStatus(emailOutcome.status());
            req.setEmailLastError(emailOutcome.errorMessage());
            issuedInvoice.setEmailStatus(emailOutcome.status());
            issuedInvoice.setEmailLastError(emailOutcome.errorMessage());
            if (emailOutcome.status() == InvoiceEmailStatus.SENT) {
                LocalDateTime sentAt = LocalDateTime.now();
                req.setEmailSentAt(sentAt);
                issuedInvoice.setEmailSentAt(sentAt);
            } else if (emailOutcome.status() == InvoiceEmailStatus.FAILED) {
                recordHistory(req, InvoiceRequestStatus.ISSUED, InvoiceRequestStatus.ISSUED,
                        "EMAIL_SEND_FAILED", "SYSTEM", "SYSTEM",
                        "Hóa đơn đã phát hành nhưng gửi email thất bại: " + emailOutcome.errorMessage());
            }

            invoiceRepository.saveAndFlush(issuedInvoice);
            req = requestRepository.saveAndFlush(req);

            return mapToResponse(req, payment, orders, null);
        } catch (InvoiceProviderException ex) {
            log.warn("Invoice provider failed for request {} (code={}): {}", req.getRequestCode(), ex.getErrorCode(), ex.getMessage());
            req.getStatus().assertCanTransitionTo(InvoiceRequestStatus.FAILED);
            req.setStatus(InvoiceRequestStatus.FAILED);
            req.setFailureReason(ex.getMessage());
            req.setProcessedBy(cashierId);
            req.setProcessedAt(LocalDateTime.now());
            recordHistory(
                    req,
                    InvoiceRequestStatus.PROCESSING,
                    InvoiceRequestStatus.FAILED,
                    ex.getErrorCode(),
                    cashierId,
                    "CASHIER",
                    ex.getMessage()
            );
            req = requestRepository.saveAndFlush(req);
            return mapToResponse(req, payment, orders, null);
        }
    }

    private InvoiceRequest persistNewRequest(
            Payment payment,
            List<OrderDto> orders,
            ComputedTaxBreakdown breakdown,
            String customerId,
            String guestTokenHash,
            SubmitInvoiceRequestDto dto,
            String actorId,
            String actorRole,
            String action,
            String reason
    ) {
        String itemsJson;
        try {
            itemsJson = objectMapper.writeValueAsString(breakdown.items());
        } catch (Exception e) {
            itemsJson = "[]";
        }

        String tempCode = "IR-" + DateTimeFormatter.ofPattern("yyyyMMdd").format(LocalDate.now())
                + "-" + UUID.randomUUID().toString().replace("-", "").substring(0, 6).toUpperCase(Locale.ROOT);

        InvoiceRequest req = InvoiceRequest.builder()
                .requestCode(tempCode)
                .paymentId(payment.getId())
                .branchId(payment.getBranchId())
                .tableSessionId(resolveTableSessionId(payment, orders))
                .customerId(customerId)
                .guestAccessTokenHash(guestTokenHash)
                .companyName(dto.getCompanyName().trim())
                .taxCode(dto.getTaxCode().trim())
                .companyAddress(dto.getCompanyAddress().trim())
                .buyerName(trimToNull(dto.getBuyerName()))
                .email(dto.getEmail().trim())
                .phone(trimToNull(dto.getPhone()))
                .note(trimToNull(dto.getNote()))
                .subtotalAmount(breakdown.subtotalAmount())
                .taxAmount(breakdown.taxAmount())
                .totalAmount(breakdown.totalAmount())
                .itemsSnapshotJson(itemsJson)
                .status(InvoiceRequestStatus.PENDING)
                .emailStatus(InvoiceEmailStatus.NOT_SENT)
                .requestedAt(LocalDateTime.now())
                .build();

        req = requestRepository.saveAndFlush(req);
        String finalCode = "IR-" + DateTimeFormatter.ofPattern("yyyyMMdd").format(req.getRequestedAt())
                + "-" + String.format("%04d", req.getId());
        req.setRequestCode(finalCode);
        req.setProviderAttemptRef("SC-VAT-" + req.getId() + "-" + payment.getId());
        recordHistory(req, null, InvoiceRequestStatus.PENDING, action, actorId, actorRole, reason);
        return requestRepository.saveAndFlush(req);
    }

    private void ensureNoDuplicateActiveRequestOrVatInvoice(Payment payment, List<OrderDto> orders) {
        requestRepository.findByActivePaymentLock(payment.getId()).ifPresent(existing -> {
            throw new BusinessException(
                    "INVOICE_REQUEST_ALREADY_EXISTS",
                    "Giao dịch #" + payment.getId() + " đã có yêu cầu xuất hóa đơn VAT đang hoạt động (#"
                            + existing.getRequestCode() + " - " + existing.getStatus() + ")",
                    HttpStatus.CONFLICT
            );
        });

        Invoice existingInv = findLatestActiveInvoice(payment, orders);
        if (existingInv != null
                && existingInv.getStatus() == InvoiceStatus.Issued
                && existingInv.getBuyerTaxCode() != null
                && !existingInv.getBuyerTaxCode().isBlank()) {
            throw new BusinessException(
                    "INVOICE_ALREADY_ISSUED",
                    "Giao dịch #" + payment.getId() + " đã được phát hành hóa đơn VAT số " + existingInv.getInvoiceNumber(),
                    HttpStatus.CONFLICT
            );
        }
    }

    private Payment resolveTargetPaymentForPreview(Long paymentId, Long orderId) {
        if (paymentId != null) {
            return paymentRepository.findById(paymentId)
                    .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", paymentId));
        }
        if (orderId != null) {
            List<Payment> list = paymentRepository.findByOrderId(orderId);
            if (list.isEmpty()) {
                throw new BusinessException("PAYMENT_NOT_FOUND", "Đơn hàng #" + orderId + " chưa có giao dịch thanh toán", HttpStatus.NOT_FOUND);
            }
            return list.stream()
                    .filter(p -> p.getStatus() == PaymentStatus.Success)
                    .findFirst()
                    .orElse(list.get(0));
        }
        throw new BusinessException("VALIDATION_ERROR", "Phải cung cấp payment_id hoặc order_id", HttpStatus.BAD_REQUEST);
    }

    private Payment resolveTargetSuccessPayment(Long paymentId, Long orderId) {
        Payment payment = resolveTargetPaymentForPreview(paymentId, orderId);
        if (payment.getStatus() != PaymentStatus.Success) {
            throw new BusinessException(
                    "PAYMENT_NOT_COMPLETED",
                    "Chỉ cho phép yêu cầu xuất hóa đơn VAT sau khi giao dịch đã thanh toán thành công (trạng thái hiện tại: " + payment.getStatus() + ")",
                    HttpStatus.CONFLICT
            );
        }
        BigDecimal refunded = payment.getRefundedAmount() != null ? payment.getRefundedAmount() : BigDecimal.ZERO;
        if (payment.getAmount().subtract(refunded).compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException(
                    "PAYMENT_FULLY_REFUNDED",
                    "Giao dịch đã được hoàn tiền toàn bộ nên không thể yêu cầu xuất hóa đơn VAT",
                    HttpStatus.CONFLICT
            );
        }
        return payment;
    }

    private List<OrderDto> loadOrdersForPayment(Payment payment) {
        if (payment == null || payment.getAllocations() == null || payment.getAllocations().isEmpty()) {
            return Collections.emptyList();
        }
        List<OrderDto> orders = new ArrayList<>();
        for (PaymentOrderAllocation alloc : payment.getAllocations()) {
            if (alloc.getOrderId() != null) {
                OrderDto od = fetchOrderSnapshot(alloc.getOrderId());
                if (od != null) {
                    orders.add(od);
                }
            }
        }
        return orders;
    }

    private ComputedTaxBreakdown computeTaxBreakdown(
            Payment payment,
            List<OrderDto> orders,
            InvoiceProviderConfig config
    ) {
        BigDecimal netPaidTotal = payment.getAmount()
                .subtract(payment.getRefundedAmount() != null ? payment.getRefundedAmount() : BigDecimal.ZERO)
                .max(BigDecimal.ZERO)
                .setScale(0, RoundingMode.HALF_UP);

        Map<Integer, BigDecimal> productVatRates = lookupProductVatRates(orders);
        BigDecimal defaultFoodRate = config.getDefaultFoodVatRate() != null ? config.getDefaultFoodVatRate() : new BigDecimal("8.00");
        BigDecimal defaultServiceRate = config.getDefaultServiceVatRate() != null ? config.getDefaultServiceVatRate() : new BigDecimal("8.00");

        List<RawLine> rawLines = new ArrayList<>();
        List<Long> orderIds = new ArrayList<>();
        List<String> orderCodes = new ArrayList<>();

        if (payment.getAllocations() != null) {
            for (PaymentOrderAllocation a : payment.getAllocations()) {
                if (a.getOrderId() != null && !orderIds.contains(a.getOrderId())) {
                    orderIds.add(a.getOrderId());
                }
            }
        }

        for (OrderDto order : orders) {
            String code = order.getOrderCode() != null ? order.getOrderCode() : ("#" + order.getId());
            orderCodes.add(code);
            if (order.getId() != null && !orderIds.contains(order.getId())) {
                orderIds.add(order.getId());
            }

            if (order.getItems() != null) {
                for (OrderDto.OrderItemDto it : order.getItems()) {
                    int qty = it.getQuantity() != null && it.getQuantity() > 0 ? it.getQuantity() : 1;
                    BigDecimal unit = (it.getUnitPrice() != null ? it.getUnitPrice() : BigDecimal.ZERO)
                            .add(it.getOptionsUnitTotal() != null ? it.getOptionsUnitTotal() : BigDecimal.ZERO);
                    BigDecimal lineGross = it.getTotalPrice() != null
                            ? it.getTotalPrice().max(BigDecimal.ZERO)
                            : unit.multiply(BigDecimal.valueOf(qty)).max(BigDecimal.ZERO);

                    BigDecimal itemVatRate;
                    if (Boolean.TRUE.equals(it.getIsRewardItem()) || lineGross.compareTo(BigDecimal.ZERO) == 0) {
                        itemVatRate = BigDecimal.ZERO;
                    } else if (it.getVatRate() != null) {
                        itemVatRate = it.getVatRate();
                    } else if (it.getProductId() != null && productVatRates.containsKey(it.getProductId())) {
                        itemVatRate = productVatRates.get(it.getProductId());
                    } else {
                        itemVatRate = defaultFoodRate;
                    }

                    String desc = buildItemDescription(it, orders.size() > 1 ? code : null);
                    rawLines.add(new RawLine(order.getId(), code, it.getProductId(), desc, "Món", BigDecimal.valueOf(qty), lineGross, itemVatRate));
                }
            }

            if (order.getDeliveryFee() != null && order.getDeliveryFee().compareTo(BigDecimal.ZERO) > 0) {
                String delivDesc = orders.size() > 1 ? ("Phí giao hàng (" + code + ")") : "Phí dịch vụ giao hàng";
                rawLines.add(new RawLine(order.getId(), code, null, delivDesc, "Chuyến", BigDecimal.ONE, order.getDeliveryFee(), defaultServiceRate));
            }
        }

        if (rawLines.isEmpty()) {
            rawLines.add(new RawLine(
                    !orderIds.isEmpty() ? orderIds.get(0) : null,
                    !orderCodes.isEmpty() ? orderCodes.get(0) : null,
                    null,
                    "Dịch vụ ẩm thực Smart Café (GD #" + payment.getId() + ")",
                    "Lần",
                    BigDecimal.ONE,
                    netPaidTotal,
                    defaultFoodRate
            ));
        }

        // Phân bổ chiết khấu voucher cấp đơn / hoàn tiền một phần theo tỷ lệ để TỔNG TIỀN HÓA ĐƠN = SỐ TIỀN ĐÃ THANH TOÁN [Rule 6, 8]
        BigDecimal rawSum = rawLines.stream().map(RawLine::grossAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        List<InvoiceLineSnapshot> snapshots = new ArrayList<>();
        BigDecimal allocatedRunning = BigDecimal.ZERO;
        BigDecimal subtotalSum = BigDecimal.ZERO;
        BigDecimal taxSum = BigDecimal.ZERO;

        for (int i = 0; i < rawLines.size(); i++) {
            RawLine rl = rawLines.get(i);
            boolean isLast = (i == rawLines.size() - 1);

            BigDecimal lineFinalTotal;
            if (rawSum.compareTo(BigDecimal.ZERO) <= 0) {
                lineFinalTotal = isLast ? netPaidTotal.subtract(allocatedRunning).max(BigDecimal.ZERO) : BigDecimal.ZERO;
            } else if (isLast) {
                lineFinalTotal = netPaidTotal.subtract(allocatedRunning).max(BigDecimal.ZERO);
            } else {
                lineFinalTotal = rl.grossAmount()
                        .multiply(netPaidTotal)
                        .divide(rawSum, 0, RoundingMode.HALF_UP);
                allocatedRunning = allocatedRunning.add(lineFinalTotal);
            }

            BigDecimal rate = rl.vatRate() != null ? rl.vatRate() : BigDecimal.ZERO;
            BigDecimal divisor = BigDecimal.ONE.add(rate.divide(BigDecimal.valueOf(100), 6, RoundingMode.HALF_UP));
            BigDecimal lineSubtotal = rate.compareTo(BigDecimal.ZERO) > 0
                    ? lineFinalTotal.divide(divisor, 0, RoundingMode.HALF_UP)
                    : lineFinalTotal;
            BigDecimal lineVat = lineFinalTotal.subtract(lineSubtotal);
            BigDecimal unitPriceBeforeTax = rl.quantity().compareTo(BigDecimal.ZERO) > 0
                    ? lineSubtotal.divide(rl.quantity(), 0, RoundingMode.HALF_UP)
                    : lineSubtotal;

            subtotalSum = subtotalSum.add(lineSubtotal);
            taxSum = taxSum.add(lineVat);

            snapshots.add(InvoiceLineSnapshot.builder()
                    .lineNo(i + 1)
                    .orderId(rl.orderId())
                    .orderCode(rl.orderCode())
                    .productId(rl.productId())
                    .description(rl.description())
                    .unit(rl.unit())
                    .quantity(rl.quantity())
                    .unitPrice(unitPriceBeforeTax)
                    .subtotalAmount(lineSubtotal)
                    .vatRate(rate)
                    .vatAmount(lineVat)
                    .totalAmount(lineFinalTotal)
                    .build());
        }

        return new ComputedTaxBreakdown(orderIds, orderCodes, subtotalSum, taxSum, subtotalSum.add(taxSum), snapshots);
    }

    private Map<Integer, BigDecimal> lookupProductVatRates(List<OrderDto> orders) {
        Map<Integer, BigDecimal> result = new HashMap<>();
        if (entityManager == null || orders == null || orders.isEmpty()) {
            return result;
        }
        Set<Integer> productIds = orders.stream()
                .filter(o -> o.getItems() != null)
                .flatMap(o -> o.getItems().stream())
                .map(OrderDto.OrderItemDto::getProductId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (productIds.isEmpty()) {
            return result;
        }
        try {
            @SuppressWarnings("unchecked")
            List<Object[]> rows = entityManager.createNativeQuery(
                    "SELECT id, vat_rate FROM smart_cafe_catalog_db.Products WHERE id IN (:ids)"
            ).setParameter("ids", productIds).getResultList();
            for (Object[] row : rows) {
                if (row[0] instanceof Number pid && row[1] != null) {
                    result.put(pid.intValue(), new BigDecimal(row[1].toString()));
                }
            }
        } catch (Exception e) {
            log.debug("Catalog product vat_rate lookup skipped/fallback: {}", e.getMessage());
        }
        return result;
    }

    private Invoice findLatestActiveInvoice(Payment payment, List<OrderDto> orders) {
        if (payment != null && payment.getId() != null) {
            Optional<Invoice> byPayment = invoiceRepository.findByPaymentIdOrderByIdDesc(payment.getId())
                    .stream()
                    .filter(i -> i.getStatus() == InvoiceStatus.Issued || i.getStatus() == InvoiceStatus.Adjusted || i.getStatus() == InvoiceStatus.Requested)
                    .findFirst();
            if (byPayment.isPresent()) {
                return byPayment.get();
            }
        }
        if (payment != null && payment.getAllocations() != null) {
            for (PaymentOrderAllocation alloc : payment.getAllocations()) {
                Optional<InvoiceOrder> active = invoiceOrderRepository.findByOrderIdAndIsActiveTrue(alloc.getOrderId());
                if (active.isPresent()) {
                    return active.get().getInvoice();
                }
            }
        }
        if (orders != null) {
            for (OrderDto o : orders) {
                if (o.getId() != null) {
                    Optional<InvoiceOrder> active = invoiceOrderRepository.findByOrderIdAndIsActiveTrue(o.getId());
                    if (active.isPresent()) {
                        return active.get().getInvoice();
                    }
                }
            }
        }
        return null;
    }

    private void assertCustomerOrStaffCanReadPayment(
            Payment payment,
            List<OrderDto> orders,
            String tableSessionCode,
            String invoiceAccessToken,
            InvoiceRequest existingRequest
    ) {
        if (SecurityUtils.isInternalViewer()) {
            branchAccessResolver.assertCanViewBranchData(payment.getBranchId());
            return;
        }
        if (!branchAccessResolver.verifyCustomerOrGuestPaymentOwnership(
                payment, orders, tableSessionCode, invoiceAccessToken, existingRequest)) {
            if (SecurityUtils.getCurrentUserId() == null
                    && (tableSessionCode == null || tableSessionCode.isBlank())
                    && (invoiceAccessToken == null || invoiceAccessToken.isBlank())) {
                throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập hoặc cung cấp khóa xác thực phiên giao dịch", HttpStatus.UNAUTHORIZED);
            }
            throw new BusinessException("FORBIDDEN", "Bạn không có quyền xem thông tin hóa đơn của giao dịch này", HttpStatus.FORBIDDEN);
        }
    }

    private void assertCanAccessRequest(
            InvoiceRequest req,
            Payment payment,
            List<OrderDto> orders,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        if (SecurityUtils.isInternalViewer()) {
            branchAccessResolver.assertCanViewBranchData(req.getBranchId());
            return;
        }
        if (!branchAccessResolver.verifyCustomerOrGuestPaymentOwnership(
                payment, orders, tableSessionCode, invoiceAccessToken, req)) {
            if (SecurityUtils.getCurrentUserId() == null
                    && (tableSessionCode == null || tableSessionCode.isBlank())
                    && (invoiceAccessToken == null || invoiceAccessToken.isBlank())) {
                throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập hoặc cung cấp mã truy cập yêu cầu hóa đơn", HttpStatus.UNAUTHORIZED);
            }
            throw new BusinessException("FORBIDDEN", "Bạn không có quyền truy cập yêu cầu xuất hóa đơn này", HttpStatus.FORBIDDEN);
        }
    }

    private void assertVersionMatches(InvoiceRequest req, Long clientVersion) {
        if (clientVersion != null && req.getVersion() != null && !Objects.equals(clientVersion, req.getVersion())) {
            throw new BusinessException(
                    "VERSION_CONFLICT",
                    "Yêu cầu xuất hóa đơn đã được cập nhật bởi người dùng/thu ngân khác. Vui lòng tải lại dữ liệu mới nhất.",
                    HttpStatus.CONFLICT
            );
        }
    }

    private void validateBuyerCompanyInput(
            String companyName,
            String taxCode,
            String companyAddress,
            String email,
            String phone
    ) {
        if (trimToNull(companyName) == null) {
            throw new BusinessException("VALIDATION_ERROR", "Tên doanh nghiệp không được để trống", HttpStatus.BAD_REQUEST);
        }
        String cleanedTax = trimToNull(taxCode);
        if (cleanedTax == null || !TAX_CODE_PATTERN.matcher(cleanedTax).matches()) {
            throw new BusinessException(
                    "INVALID_TAX_CODE",
                    "Mã số thuế không hợp lệ (yêu cầu 10 chữ số hoặc 10 chữ số kèm nhánh -XXX, ví dụ: 0312345678 hoặc 0312345678-001)",
                    HttpStatus.BAD_REQUEST
            );
        }
        if (trimToNull(companyAddress) == null) {
            throw new BusinessException("VALIDATION_ERROR", "Địa chỉ đăng ký kinh doanh không được để trống", HttpStatus.BAD_REQUEST);
        }
        String cleanedEmail = trimToNull(email);
        if (cleanedEmail == null || !EMAIL_PATTERN.matcher(cleanedEmail).matches()) {
            throw new BusinessException("INVALID_EMAIL", "Email nhận hóa đơn không đúng định dạng", HttpStatus.BAD_REQUEST);
        }
        String cleanedPhone = trimToNull(phone);
        if (cleanedPhone != null && !PHONE_PATTERN.matcher(cleanedPhone).matches()) {
            throw new BusinessException("INVALID_PHONE", "Số điện thoại liên hệ không hợp lệ", HttpStatus.BAD_REQUEST);
        }
    }

    private void recordHistory(
            InvoiceRequest req,
            InvoiceRequestStatus prev,
            InvoiceRequestStatus next,
            String action,
            String actorId,
            String actorRole,
            String reason
    ) {
        InvoiceStatusHistory h = InvoiceStatusHistory.builder()
                .invoiceRequest(req)
                .previousStatus(prev)
                .newStatus(next)
                .action(action)
                .changedBy(actorId != null ? actorId : "SYSTEM")
                .changedByRole(actorRole)
                .reason(reason)
                .build();
        req.getHistories().add(h);
        if (req.getId() != null) {
            historyRepository.save(h);
        }
    }

    private InvoicePdfModel buildPdfModel(Invoice invoice, InvoiceRequest req) {
        List<InvoiceLineSnapshot> snaps = req != null
                ? parseSnapshotItems(req.getItemsSnapshotJson())
                : invoice.getItems().stream()
                .map(it -> InvoiceLineSnapshot.builder()
                        .lineNo(it.getLineNo())
                        .productId(it.getProductId())
                        .description(it.getDescription())
                        .unit(it.getUnit())
                        .quantity(it.getQuantity())
                        .unitPrice(it.getUnitPrice())
                        .subtotalAmount(it.getSubtotalAmount() != null ? it.getSubtotalAmount() : it.getAmount())
                        .vatRate(it.getVatRate())
                        .vatAmount(it.getVatAmount() != null ? it.getVatAmount() : BigDecimal.ZERO)
                        .totalAmount(it.getAmount())
                        .build())
                .toList();

        Payment p = invoice.getPaymentId() != null ? paymentRepository.findById(invoice.getPaymentId()).orElse(null) : null;

        return InvoicePdfModel.builder()
                .invoiceId(invoice.getId())
                .invoiceNumber(invoice.getInvoiceNumber())
                .invoiceSymbol(invoice.getSymbol())
                .templateCode(invoice.getTemplateCode())
                .invoiceType(invoice.getInvoiceType() != null ? invoice.getInvoiceType().name() : "ORIGINAL")
                .relatedInvoiceId(invoice.getRelatedInvoiceId())
                .lookupCode(invoice.getLookupCode())
                .lookupUrl(invoice.getLookupUrl())
                .providerName(invoice.getProviderName())
                .providerReference(invoice.getProviderReference())
                .simulated(Boolean.TRUE.equals(invoice.getIsSimulated()))
                .issuedAt(invoice.getIssuedAt())
                .sellerName(invoice.getSellerName())
                .sellerTaxCode(invoice.getSellerTaxCode())
                .sellerAddress(invoice.getSellerAddress())
                .sellerPhone(invoice.getSellerPhone())
                .companyName(invoice.getCompanyName())
                .buyerName(invoice.getBuyerName())
                .buyerTaxCode(invoice.getBuyerTaxCode())
                .buyerAddress(invoice.getBuyerAddress())
                .buyerEmail(invoice.getEmail())
                .buyerPhone(invoice.getBuyerPhone())
                .paymentMethod(p != null && p.getPaymentMethod() != null ? p.getPaymentMethod().name() : "Cash")
                .paymentId(invoice.getPaymentId())
                .subtotalAmount(invoice.getSubtotalAmount())
                .taxAmount(invoice.getVatAmount())
                .totalAmount(invoice.getTotalAmount())
                .items(snaps)
                .build();
    }

    private InvoiceRequestResponse mapToResponse(
            InvoiceRequest req,
            Payment payment,
            List<OrderDto> ordersHint,
            String oneTimeGuestToken
    ) {
        List<InvoiceLineSnapshot> items = parseSnapshotItems(req.getItemsSnapshotJson());
        List<Long> orderIds = new ArrayList<>();
        List<String> orderCodes = new ArrayList<>();
        for (InvoiceLineSnapshot s : items) {
            if (s.getOrderId() != null && !orderIds.contains(s.getOrderId())) orderIds.add(s.getOrderId());
            if (s.getOrderCode() != null && !orderCodes.contains(s.getOrderCode())) orderCodes.add(s.getOrderCode());
        }
        if (orderIds.isEmpty() && payment != null && payment.getAllocations() != null) {
            for (PaymentOrderAllocation a : payment.getAllocations()) {
                if (a.getOrderId() != null && !orderIds.contains(a.getOrderId())) orderIds.add(a.getOrderId());
            }
        }
        if (orderCodes.isEmpty() && ordersHint != null) {
            for (OrderDto o : ordersHint) {
                if (o.getOrderCode() != null) orderCodes.add(o.getOrderCode());
            }
        }

        BranchDto branch = fetchBranch(req.getBranchId());
        Invoice linkedInvoice = invoiceRepository.findFirstByInvoiceRequestIdOrderByIdDesc(req.getId()).orElse(null);

        List<InvoiceStatusHistory> histories = req.getId() != null
                ? historyRepository.findByInvoiceRequestIdOrderByCreatedAtAscIdAsc(req.getId())
                : req.getHistories();

        List<InvoiceStatusHistoryResponse> historyDtos = histories.stream()
                .map(h -> InvoiceStatusHistoryResponse.builder()
                        .id(h.getId())
                        .invoiceRequestId(req.getId())
                        .previousStatus(h.getPreviousStatus())
                        .newStatus(h.getNewStatus())
                        .action(h.getAction())
                        .changedBy(h.getChangedBy())
                        .changedByRole(h.getChangedByRole())
                        .reason(h.getReason())
                        .createdAt(h.getCreatedAt())
                        .build())
                .toList();

        return InvoiceRequestResponse.builder()
                .id(req.getId())
                .requestCode(req.getRequestCode())
                .paymentId(req.getPaymentId())
                .paymentTransactionId(payment != null ? payment.getTransactionId() : null)
                .paymentMethod(payment != null ? payment.getPaymentMethod() : null)
                .paymentStatus(payment != null ? payment.getStatus() : null)
                .paidAt(payment != null ? payment.getPaidAt() : null)
                .branchId(req.getBranchId())
                .branchName(branch != null ? branch.getName() : "Chi nhánh #" + req.getBranchId())
                .tableSessionId(req.getTableSessionId())
                .orderIds(orderIds)
                .orderCodes(orderCodes)
                .deliveryInfos(mapDeliveryInfos(ordersHint))
                .customerId(req.getCustomerId())
                .companyName(req.getCompanyName())
                .taxCode(req.getTaxCode())
                .companyAddress(req.getCompanyAddress())
                .buyerName(req.getBuyerName())
                .email(req.getEmail())
                .phone(req.getPhone())
                .note(req.getNote())
                .subtotalAmount(req.getSubtotalAmount())
                .taxAmount(req.getTaxAmount())
                .totalAmount(req.getTotalAmount())
                .items(items)
                .status(req.getStatus())
                .rejectionReason(req.getRejectionReason())
                .informationRequiredReason(req.getInformationRequiredReason())
                .failureReason(req.getFailureReason())
                .emailStatus(req.getEmailStatus())
                .emailSentAt(req.getEmailSentAt())
                .emailLastError(req.getEmailLastError())
                .requestedAt(req.getRequestedAt())
                .acceptedBy(req.getAcceptedBy())
                .processedBy(req.getProcessedBy())
                .processedAt(req.getProcessedAt())
                .createdAt(req.getCreatedAt())
                .updatedAt(req.getUpdatedAt())
                .version(req.getVersion())
                .guestAccessToken(oneTimeGuestToken)
                .invoice(linkedInvoice != null ? invoiceService.toInvoiceResponse(linkedInvoice, null, payment) : null)
                .histories(historyDtos)
                .build();
    }

    private List<InvoiceDeliveryInfoResponse> mapDeliveryInfos(List<OrderDto> orders) {
        if (orders == null || orders.isEmpty()) return Collections.emptyList();
        return orders.stream()
                .filter(Objects::nonNull)
                .map(order -> InvoiceDeliveryInfoResponse.builder()
                        .orderId(order.getId())
                        .orderCode(trimToNull(order.getOrderCode()))
                        .fulfillmentType(trimToNull(order.getFulfillmentType()))
                        .deliveryName(trimToNull(order.getDeliveryName()))
                        .deliveryPhone(trimToNull(order.getDeliveryPhone()))
                        .deliveryAddress(trimToNull(order.getDeliveryAddress()))
                        .deliveryNote(trimToNull(order.getNote()))
                        .build())
                .toList();
    }

    private InvoiceProviderConfigResponse mapProviderConfig(InvoiceProviderConfig c) {
        boolean creds = false;
        try {
            creds = providerRegistry.getProvider(c.getProviderCode()).areCredentialsConfigured();
        } catch (Exception ignored) {
        }
        return InvoiceProviderConfigResponse.builder()
                .id(c.getId())
                .providerCode(c.getProviderCode())
                .providerName(c.getProviderName())
                .branchId(c.getBranchId())
                .enabled(c.getEnabled())
                .isActiveDefault(c.getIsActiveDefault())
                .credentialsConfigured(creds)
                .apiBaseUrl(c.getApiBaseUrl())
                .sellerName(c.getSellerName())
                .sellerTaxCode(c.getSellerTaxCode())
                .sellerAddress(c.getSellerAddress())
                .sellerPhone(c.getSellerPhone())
                .sellerEmail(c.getSellerEmail())
                .invoiceSymbol(c.getInvoiceSymbol())
                .templateCode(c.getTemplateCode())
                .defaultFoodVatRate(c.getDefaultFoodVatRate())
                .defaultServiceVatRate(c.getDefaultServiceVatRate())
                .mockMode(c.getMockMode())
                .timeoutMs(c.getTimeoutMs())
                .updatedBy(c.getUpdatedBy())
                .updatedAt(c.getUpdatedAt())
                .build();
    }

    private List<InvoiceLineSnapshot> parseSnapshotItems(String json) {
        if (json == null || json.isBlank()) {
            return Collections.emptyList();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<List<InvoiceLineSnapshot>>() {});
        } catch (Exception e) {
            return Collections.emptyList();
        }
    }

    private Long resolveTableSessionId(Payment payment, List<OrderDto> orders) {
        if (payment != null && payment.getTableSessionId() != null) {
            return payment.getTableSessionId();
        }
        if (orders != null) {
            for (OrderDto o : orders) {
                if (o.getTableSessionId() != null) {
                    return o.getTableSessionId();
                }
            }
        }
        return null;
    }

    private BranchDto fetchBranch(Integer branchId) {
        if (branchId == null) return null;
        try {
            ApiResponse<BranchDto> res = storeClient.getBranchById(branchId);
            if (res != null && res.isSuccess() && res.getData() != null) {
                return res.getData();
            }
        } catch (Exception ignored) {
        }
        if (entityManager != null) {
            try {
                @SuppressWarnings("unchecked")
                List<Object[]> rows = entityManager.createNativeQuery(
                        "SELECT id, code, name, address, phone FROM smart_cafe_store_db.Branches WHERE id = :id LIMIT 1"
                ).setParameter("id", branchId).getResultList();
                if (!rows.isEmpty()) {
                    Object[] r = rows.get(0);
                    return BranchDto.builder()
                            .id(((Number) r[0]).intValue())
                            .code(r[1] != null ? r[1].toString() : null)
                            .name(r[2] != null ? r[2].toString() : null)
                            .address(r[3] != null ? r[3].toString() : null)
                            .phone(r[4] != null ? r[4].toString() : null)
                            .build();
                }
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private OrderDto fetchOrderSnapshot(Long orderId) {
        try {
            ApiResponse<OrderDto> res = orderClient.getOrderById(orderId);
            if (res != null && res.isSuccess() && res.getData() != null) {
                return res.getData();
            }
        } catch (Exception e) {
            log.debug("OrderClient lookup failed for #{}: {}", orderId, e.getMessage());
        }
        if (entityManager != null) {
            try {
                @SuppressWarnings("unchecked")
                List<Object[]> rows = entityManager.createNativeQuery(
                        "SELECT id, order_code, user_id, branch_id, table_session_id, fulfillment_type, delivery_name, delivery_phone, delivery_address, note, " +
                                "sub_total, item_discount_amount, voucher_discount_amount, delivery_fee, vat_amount, final_amount, status, payment_status " +
                                "FROM smart_cafe_order_db.Orders WHERE id = :oid"
                ).setParameter("oid", orderId).getResultList();
                if (!rows.isEmpty()) {
                    Object[] r = rows.get(0);
                    OrderDto dto = OrderDto.builder()
                            .id(((Number) r[0]).longValue())
                            .orderCode(r[1] != null ? r[1].toString() : null)
                            .userId(r[2] != null ? r[2].toString() : null)
                            .branchId(r[3] instanceof Number n ? n.intValue() : null)
                            .tableSessionId(r[4] instanceof Number n ? n.longValue() : null)
                            .fulfillmentType(r[5] != null ? r[5].toString() : null)
                            .deliveryName(r[6] != null ? r[6].toString() : null)
                            .deliveryPhone(r[7] != null ? r[7].toString() : null)
                            .deliveryAddress(r[8] != null ? r[8].toString() : null)
                            .note(r[9] != null ? r[9].toString() : null)
                            .subTotal(toBigDec(r[10]))
                            .itemDiscountAmount(toBigDec(r[11]))
                            .voucherDiscountAmount(toBigDec(r[12]))
                            .deliveryFee(toBigDec(r[13]))
                            .vatAmount(toBigDec(r[14]))
                            .totalAmount(toBigDec(r[15]))
                            .status(r[16] != null ? r[16].toString() : null)
                            .paymentStatus(r[17] != null ? r[17].toString() : null)
                            .build();
                    @SuppressWarnings("unchecked")
                    List<Object[]> itemRows = entityManager.createNativeQuery(
                            "SELECT id, product_id, product_name, variant_name, quantity, unit_price, options_unit_total, discount_amount, is_reward_item, line_total " +
                                    "FROM smart_cafe_order_db.Order_Items WHERE order_id = :oid ORDER BY id ASC"
                    ).setParameter("oid", orderId).getResultList();
                    List<OrderDto.OrderItemDto> items = new ArrayList<>();
                    for (Object[] ir : itemRows) {
                        items.add(OrderDto.OrderItemDto.builder()
                                .id(((Number) ir[0]).longValue())
                                .productId(ir[1] instanceof Number n ? n.intValue() : null)
                                .itemName(ir[2] != null ? ir[2].toString() : "Sản phẩm")
                                .variantName(ir[3] != null ? ir[3].toString() : null)
                                .quantity(ir[4] instanceof Number n ? n.intValue() : 1)
                                .unitPrice(toBigDec(ir[5]))
                                .optionsUnitTotal(toBigDec(ir[6]))
                                .discountAmount(toBigDec(ir[7]))
                                .isRewardItem(ir[8] instanceof Boolean b ? b : (ir[8] instanceof Number n && n.intValue() == 1))
                                .totalPrice(toBigDec(ir[9]))
                                .build());
                    }
                    dto.setItems(items);
                    return dto;
                }
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private String buildItemDescription(OrderDto.OrderItemDto item, String multiOrderCodePrefix) {
        StringBuilder sb = new StringBuilder();
        if (multiOrderCodePrefix != null) {
            sb.append("[").append(multiOrderCodePrefix).append("] ");
        }
        sb.append(item.getItemName() != null && !item.getItemName().isBlank() ? item.getItemName().trim() : "Đồ uống");
        if (item.getVariantName() != null && !item.getVariantName().isBlank() && !"Standard".equalsIgnoreCase(item.getVariantName())) {
            sb.append(" (").append(item.getVariantName().trim()).append(")");
        }
        if (item.getOptions() != null && !item.getOptions().isEmpty()) {
            String opts = item.getOptions().stream()
                    .map(OrderDto.OrderOptionDto::getOptionName)
                    .filter(n -> n != null && !n.isBlank())
                    .collect(Collectors.joining(", "));
            if (!opts.isBlank()) {
                sb.append(" + ").append(opts);
            }
        }
        return truncate255(sb.toString());
    }

    private BigDecimal toBigDec(Object o) {
        if (o == null) return BigDecimal.ZERO;
        if (o instanceof BigDecimal bd) return bd;
        return new BigDecimal(o.toString());
    }

    private String trimToNull(String s) {
        if (s == null) return null;
        String t = s.trim();
        return t.isEmpty() ? null : t;
    }

    private String truncate255(String s) {
        if (s == null) return null;
        return s.length() > 250 ? s.substring(0, 250) : s;
    }

    private String truncate100(String s) {
        if (s == null) return null;
        return s.length() > 100 ? s.substring(0, 100) : s;
    }

    private record RawLine(
            Long orderId,
            String orderCode,
            Integer productId,
            String description,
            String unit,
            BigDecimal quantity,
            BigDecimal grossAmount,
            BigDecimal vatRate
    ) {
    }

    private record ComputedTaxBreakdown(
            List<Long> orderIds,
            List<String> orderCodes,
            BigDecimal subtotalAmount,
            BigDecimal taxAmount,
            BigDecimal totalAmount,
            List<InvoiceLineSnapshot> items
    ) {
    }
}
