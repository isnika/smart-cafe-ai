package com.smart_cafe_ai.payment_service.service.impl;

import com.smart_cafe_ai.payment_service.client.OrderClient;
import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import com.smart_cafe_ai.payment_service.dto.event.InvoiceIssuedEvent;
import com.smart_cafe_ai.payment_service.dto.invoice.CreateInvoiceRequest;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceItemResponse;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceDeliveryInfoResponse;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceOrderRefResponse;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceResponse;
import com.smart_cafe_ai.payment_service.entity.Invoice;
import com.smart_cafe_ai.payment_service.entity.InvoiceItem;
import com.smart_cafe_ai.payment_service.entity.InvoiceOrder;
import com.smart_cafe_ai.payment_service.entity.InvoiceProviderConfig;
import com.smart_cafe_ai.payment_service.entity.InvoiceRequest;
import com.smart_cafe_ai.payment_service.entity.InvoiceStatusHistory;
import com.smart_cafe_ai.payment_service.entity.Payment;
import com.smart_cafe_ai.payment_service.entity.PaymentOrderAllocation;
import com.smart_cafe_ai.payment_service.entity.Refund;
import com.smart_cafe_ai.payment_service.enums.InvoiceEmailStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceRelationType;
import com.smart_cafe_ai.payment_service.enums.InvoiceRequestStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceType;
import com.smart_cafe_ai.payment_service.enums.PaymentStatus;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import com.smart_cafe_ai.payment_service.exception.ResourceNotFoundException;
import com.smart_cafe_ai.payment_service.provider.InvoiceProvider;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderRegistry;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.InvoiceLineSnapshot;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.InvoicePdfModel;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.ProviderAdjustCommand;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.ProviderIssueResult;
import com.smart_cafe_ai.payment_service.provider.impl.MockInvoiceProvider;
import com.smart_cafe_ai.payment_service.repository.InvoiceItemRepository;
import com.smart_cafe_ai.payment_service.repository.InvoiceOrderRepository;
import com.smart_cafe_ai.payment_service.repository.InvoiceRepository;
import com.smart_cafe_ai.payment_service.repository.InvoiceRequestRepository;
import com.smart_cafe_ai.payment_service.repository.InvoiceStatusHistoryRepository;
import com.smart_cafe_ai.payment_service.repository.PaymentRepository;
import com.smart_cafe_ai.payment_service.security.BranchAccessResolver;
import com.smart_cafe_ai.payment_service.security.SecurityUtils;
import com.smart_cafe_ai.payment_service.service.InvoiceService;
import com.smart_cafe_ai.payment_service.service.OutboxService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Slf4j
@Service
public class InvoiceServiceImpl implements InvoiceService {

    public static final String DEFAULT_RETAIL_BUYER_NAME = "Khách lẻ";
    private static final BigDecimal DEFAULT_VAT_RATE = new BigDecimal("8.00");
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

    private final InvoiceRepository invoiceRepository;
    private final InvoiceOrderRepository invoiceOrderRepository;
    private final InvoiceItemRepository invoiceItemRepository;
    private final PaymentRepository paymentRepository;
    private final OrderClient orderClient;
    private final OutboxService outboxService;

    private InvoiceRequestRepository invoiceRequestRepository;
    private InvoiceStatusHistoryRepository historyRepository;
    private BranchAccessResolver branchAccessResolver;
    private InvoiceProviderRegistry providerRegistry;

    @PersistenceContext
    private EntityManager entityManager;

    public InvoiceServiceImpl(
            InvoiceRepository invoiceRepository,
            InvoiceOrderRepository invoiceOrderRepository,
            InvoiceItemRepository invoiceItemRepository,
            PaymentRepository paymentRepository,
            OrderClient orderClient,
            OutboxService outboxService
    ) {
        this.invoiceRepository = invoiceRepository;
        this.invoiceOrderRepository = invoiceOrderRepository;
        this.invoiceItemRepository = invoiceItemRepository;
        this.paymentRepository = paymentRepository;
        this.orderClient = orderClient;
        this.outboxService = outboxService;
    }

    @Autowired(required = false)
    public void setOptionalCollaborators(
            InvoiceRequestRepository invoiceRequestRepository,
            InvoiceStatusHistoryRepository historyRepository,
            BranchAccessResolver branchAccessResolver,
            InvoiceProviderRegistry providerRegistry
    ) {
        this.invoiceRequestRepository = invoiceRequestRepository;
        this.historyRepository = historyRepository;
        this.branchAccessResolver = branchAccessResolver;
        this.providerRegistry = providerRegistry;
    }

    @Override
    @Transactional
    public InvoiceResponse createInvoice(CreateInvoiceRequest request, String currentUserId) {
        if (request == null || request.getOrderId() == null || request.getOrderId() < 1) {
            throw new BusinessException("VALIDATION_ERROR", "Mã đơn hàng (order_id) không hợp lệ", HttpStatus.BAD_REQUEST);
        }

        Long orderId = request.getOrderId();
        String buyerName = trimToNull(request.getBuyerName());
        if (buyerName == null) {
            buyerName = DEFAULT_RETAIL_BUYER_NAME;
        }
        String buyerTaxCode = trimToNull(request.getBuyerTaxCode());
        String buyerAddress = trimToNull(request.getBuyerAddress());
        String email = trimToNull(request.getEmail());
        if (email != null && !EMAIL_PATTERN.matcher(email).matches()) {
            throw new BusinessException("VALIDATION_ERROR", "Email nhận hóa đơn không hợp lệ", HttpStatus.BAD_REQUEST);
        }

        invoiceOrderRepository.findByOrderIdAndIsActiveTrue(orderId)
                .ifPresent(io -> {
                    throw new BusinessException(
                            "INVOICE_ALREADY_EXISTS",
                            "Đơn hàng #" + orderId + " đã được tạo hóa đơn (Hóa đơn #" + io.getInvoice().getId() + ")",
                            HttpStatus.CONFLICT
                    );
                });

        OrderDto order = fetchOrderSnapshot(orderId);
        if (order != null && ("Cancelled".equalsIgnoreCase(order.getStatus()) || "Rejected".equalsIgnoreCase(order.getStatus()))) {
            throw new BusinessException(
                    "ORDER_NOT_INVOICEABLE",
                    "Đơn hàng #" + orderId + " đã hủy hoặc bị từ chối, không thể tạo hóa đơn",
                    HttpStatus.CONFLICT
            );
        }

        Payment successPayment = findSuccessfulPayment(orderId);
        List<Payment> orderPayments = paymentRepository.findByOrderId(orderId);
        Payment targetPayment = successPayment != null ? successPayment : (orderPayments.isEmpty() ? null : orderPayments.get(0));

        BigDecimal totalAmount = null;
        if (successPayment != null && successPayment.getAmount() != null) {
            totalAmount = successPayment.getAmount().setScale(0, RoundingMode.HALF_UP);
        } else if (order != null && order.getTotalAmount() != null && order.getTotalAmount().compareTo(BigDecimal.ZERO) >= 0) {
            totalAmount = order.getTotalAmount().setScale(0, RoundingMode.HALF_UP);
        } else if (targetPayment != null && targetPayment.getAmount() != null) {
            totalAmount = targetPayment.getAmount().setScale(0, RoundingMode.HALF_UP);
        }

        if (totalAmount == null) {
            throw new BusinessException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng #" + orderId, HttpStatus.NOT_FOUND);
        }

        BigDecimal vatRate = resolveDefaultFoodVatRate();
        BigDecimal divisor = BigDecimal.ONE.add(vatRate.divide(BigDecimal.valueOf(100), 6, RoundingMode.HALF_UP));
        BigDecimal vatAmount;
        BigDecimal subtotal;
        if (order != null && order.getVatAmount() != null
                && order.getVatAmount().compareTo(BigDecimal.ZERO) > 0
                && order.getVatAmount().compareTo(totalAmount) <= 0) {
            vatAmount = order.getVatAmount().setScale(0, RoundingMode.HALF_UP);
            subtotal = totalAmount.subtract(vatAmount);
        } else {
            subtotal = totalAmount.divide(divisor, 0, RoundingMode.HALF_UP);
            vatAmount = totalAmount.subtract(subtotal);
        }

        String ownerUserId = (order != null && trimToNull(order.getUserId()) != null)
                ? order.getUserId().trim()
                : currentUserId;
        Integer resolvedBranchId = targetPayment != null && targetPayment.getBranchId() != null
                ? targetPayment.getBranchId()
                : (order != null ? order.getBranchId() : 1);

        Invoice invoice = Invoice.builder()
                .paymentId(targetPayment != null ? targetPayment.getId() : null)
                .branchId(resolvedBranchId)
                .buyerName(buyerName)
                .buyerTaxCode(buyerTaxCode)
                .buyerAddress(buyerAddress)
                .email(email)
                .subtotalAmount(subtotal)
                .vatRate(vatRate)
                .vatAmount(vatAmount)
                .totalAmount(totalAmount)
                .providerName(MockInvoiceProvider.CODE)
                .invoiceType(InvoiceType.ORIGINAL)
                .isSimulated(true)
                .status(InvoiceStatus.Requested)
                .symbol("1C26TAA")
                .templateCode("1/001")
                .createdBy(ownerUserId)
                .build();

        invoice = invoiceRepository.save(invoice);

        InvoiceOrder invoiceOrder = InvoiceOrder.builder()
                .invoice(invoice)
                .orderId(orderId)
                .isActive(true)
                .build();
        invoiceOrderRepository.save(invoiceOrder);
        invoice.getOrders().add(invoiceOrder);

        List<OrderDto.OrderItemDto> items = order != null && order.getItems() != null ? order.getItems() : Collections.emptyList();
        if (items.isEmpty()) {
            InvoiceItem defaultItem = InvoiceItem.builder()
                    .invoice(invoice)
                    .lineNo(1)
                    .description("Dịch vụ ẩm thực Smart Café")
                    .unit("Lần")
                    .quantity(BigDecimal.ONE)
                    .unitPrice(subtotal)
                    .subtotalAmount(subtotal)
                    .amount(totalAmount)
                    .vatRate(vatRate)
                    .vatAmount(vatAmount)
                    .build();
            defaultItem = invoiceItemRepository.save(defaultItem);
            invoice.getItems().add(defaultItem);
        } else {
            int lineNo = 1;
            for (OrderDto.OrderItemDto itemDto : items) {
                int qty = itemDto.getQuantity() != null && itemDto.getQuantity() > 0 ? itemDto.getQuantity() : 1;
                BigDecimal basePrice = itemDto.getUnitPrice() != null ? itemDto.getUnitPrice() : BigDecimal.ZERO;
                BigDecimal optionsTotal = itemDto.getOptionsUnitTotal() != null ? itemDto.getOptionsUnitTotal() : BigDecimal.ZERO;
                BigDecimal displayUnitPrice = basePrice.add(optionsTotal).max(BigDecimal.ZERO).setScale(0, RoundingMode.HALF_UP);
                BigDecimal lineAmount = itemDto.getTotalPrice() != null
                        ? itemDto.getTotalPrice().max(BigDecimal.ZERO).setScale(0, RoundingMode.HALF_UP)
                        : displayUnitPrice.multiply(BigDecimal.valueOf(qty));
                BigDecimal itemVatRate = itemDto.getVatRate() != null ? itemDto.getVatRate() : vatRate;
                BigDecimal itemDiv = BigDecimal.ONE.add(itemVatRate.divide(BigDecimal.valueOf(100), 6, RoundingMode.HALF_UP));
                BigDecimal lineSub = lineAmount.divide(itemDiv, 0, RoundingMode.HALF_UP);
                BigDecimal lineVat = lineAmount.subtract(lineSub);

                InvoiceItem lineItem = InvoiceItem.builder()
                        .invoice(invoice)
                        .lineNo(lineNo++)
                        .productId(itemDto.getProductId())
                        .description(buildItemDescription(itemDto))
                        .unit("Món")
                        .quantity(BigDecimal.valueOf(qty))
                        .unitPrice(displayUnitPrice)
                        .subtotalAmount(lineSub)
                        .amount(lineAmount)
                        .vatRate(itemVatRate)
                        .vatAmount(lineVat)
                        .build();
                lineItem = invoiceItemRepository.save(lineItem);
                invoice.getItems().add(lineItem);
            }
        }

        log.info("Created invoice draft #{} for order #{} (buyer='{}')", invoice.getId(), orderId, buyerName);
        return mapToResponse(invoice, order, targetPayment);
    }

    @Override
    @Transactional
    public InvoiceResponse issueInvoice(Long id, String actorUserId, boolean isStaff) {
        Invoice invoice = invoiceRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Hóa đơn", id));

        if (!isStaff) {
            throw new BusinessException(
                    "FORBIDDEN",
                    "Khách hàng không tự phát hành hóa đơn trực tiếp. Vui lòng gửi Yêu cầu xuất hóa đơn VAT để Thu ngân chi nhánh kiểm tra và phát hành.",
                    HttpStatus.FORBIDDEN
            );
        }

        if (branchAccessResolver != null && SecurityUtils.getCurrentUserId() != null && !"SYSTEM".equals(actorUserId)) {
            branchAccessResolver.requireCashierOfBranch(invoice.getBranchId());
        }

        if (invoice.getStatus() == InvoiceStatus.Issued) {
            log.info("Invoice #{} is already Issued ({}), returning idempotently", id, invoice.getInvoiceNumber());
            return mapToResponse(invoice, null, null);
        }

        if (invoice.getStatus() != InvoiceStatus.Requested) {
            throw new BusinessException(
                    "INVALID_INVOICE_STATUS",
                    "Chỉ có thể phát hành hóa đơn ở trạng thái Requested (trạng thái: " + invoice.getStatus() + ")",
                    HttpStatus.CONFLICT
            );
        }

        List<Long> activeOrderIds = invoice.getOrders().stream()
                .filter(io -> Boolean.TRUE.equals(io.getIsActive()))
                .map(InvoiceOrder::getOrderId)
                .collect(Collectors.toList());

        Payment primarySuccessPayment = null;
        OrderDto primaryOrder = null;
        for (Long orderId : activeOrderIds) {
            Payment successPayment = findSuccessfulPayment(orderId);
            OrderDto order = fetchOrderSnapshot(orderId);
            if (successPayment == null && !isOrderPaidStatus(order)) {
                throw new BusinessException(
                        "PAYMENT_NOT_COMPLETED",
                        "Đơn hàng #" + orderId + " chưa có giao dịch thanh toán thành công nên chưa thể phát hành hóa đơn",
                        HttpStatus.CONFLICT
                );
            }
            if (primarySuccessPayment == null) primarySuccessPayment = successPayment;
            if (primaryOrder == null) primaryOrder = order;
        }

        if (invoice.getPaymentId() == null && primarySuccessPayment != null) {
            invoice.setPaymentId(primarySuccessPayment.getId());
        }
        if (invoice.getBranchId() == null) {
            invoice.setBranchId(primarySuccessPayment != null ? primarySuccessPayment.getBranchId()
                    : (primaryOrder != null ? primaryOrder.getBranchId() : 1));
        }

        LocalDateTime now = LocalDateTime.now();
        String invNum = "INV" + DateTimeFormatter.ofPattern("yyyyMMdd").format(now) + String.format("%04d", id);
        String lookupCode = "SIM-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase(Locale.ROOT);

        invoice.setInvoiceNumber(invNum);
        invoice.setLookupCode(lookupCode);
        invoice.setLookupUrl("/api/v1/invoices/lookup/" + lookupCode);
        invoice.setProviderName(MockInvoiceProvider.CODE);
        invoice.setIsSimulated(true);
        invoice.setStatus(InvoiceStatus.Issued);
        invoice.setIssuedAt(now);
        invoice.setIssuedBy(actorUserId);
        invoice.setPdfUrl("/api/v1/invoices/" + id + "/pdf");
        invoice.setXmlUrl("/api/v1/invoices/" + id + "/xml");

        invoice = invoiceRepository.save(invoice);

        InvoiceIssuedEvent event = InvoiceIssuedEvent.builder()
                .eventId(UUID.randomUUID().toString())
                .invoiceId(invoice.getId())
                .invoiceNumber(invoice.getInvoiceNumber())
                .lookupCode(invoice.getLookupCode())
                .buyerName(invoice.getBuyerName())
                .buyerTaxCode(invoice.getBuyerTaxCode())
                .email(invoice.getEmail())
                .subtotalAmount(invoice.getSubtotalAmount())
                .vatRate(invoice.getVatRate())
                .vatAmount(invoice.getVatAmount())
                .totalAmount(invoice.getTotalAmount())
                .orderIds(activeOrderIds)
                .issuedAt(invoice.getIssuedAt())
                .build();
        outboxService.recordEvent("Invoice", invoice.getId().toString(), "InvoiceIssued", event);

        log.info("Issued retail invoice #{} with number {} by {}", id, invNum, actorUserId);
        return mapToResponse(invoice, primaryOrder, primarySuccessPayment);
    }

    @Override
    @Transactional
    public InvoiceResponse ensureIssuedForOrder(Long orderId, String actorUserId) {
        if (orderId == null || orderId < 1) {
            return null;
        }
        String actor = trimToNull(actorUserId) != null ? actorUserId : "SYSTEM";
        Optional<InvoiceOrder> existingLink = invoiceOrderRepository.findByOrderIdAndIsActiveTrue(orderId);
        if (existingLink.isPresent()) {
            Invoice existing = existingLink.get().getInvoice();
            if (existing.getStatus() == InvoiceStatus.Issued) {
                return mapToResponse(existing, null, null);
            }
            if (existing.getStatus() == InvoiceStatus.Requested) {
                return issueInvoice(existing.getId(), actor, true);
            }
            return mapToResponse(existing, null, null);
        }

        InvoiceResponse created = createInvoice(
                CreateInvoiceRequest.builder()
                        .orderId(orderId)
                        .buyerName(DEFAULT_RETAIL_BUYER_NAME)
                        .build(),
                actor
        );
        return issueInvoice(created.getId(), actor, true);
    }

    @Override
    @Transactional(readOnly = true)
    public InvoiceResponse getInvoiceById(Long id) {
        Invoice invoice = invoiceRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Hóa đơn", id));
        return mapToResponse(invoice, null, null);
    }

    @Override
    @Transactional(readOnly = true)
    public InvoiceResponse getInvoiceByIdSecured(
            Long id,
            String lookupCode,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        Invoice invoice = invoiceRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Hóa đơn", id));
        assertCanAccessInvoice(invoice, lookupCode, tableSessionCode, invoiceAccessToken);
        return mapToResponse(invoice, null, null);
    }

    @Override
    @Transactional(readOnly = true)
    public InvoiceResponse getInvoiceByLookupCode(String lookupCode) {
        if (lookupCode == null || lookupCode.isBlank()) {
            throw new BusinessException("VALIDATION_ERROR", "Mã tra cứu hóa đơn không hợp lệ", HttpStatus.BAD_REQUEST);
        }
        Invoice invoice = invoiceRepository.findByLookupCode(lookupCode.trim())
                .orElseThrow(() -> new BusinessException("INVOICE_NOT_FOUND", "Không tìm thấy hóa đơn với mã tra cứu đã nhập", HttpStatus.NOT_FOUND));
        return mapToResponse(invoice, null, null);
    }

    @Override
    @Transactional(readOnly = true)
    public Page<InvoiceResponse> getMyInvoices(String userId, Pageable pageable) {
        Page<Invoice> page = invoiceRepository.findByCreatedBy(userId, pageable);
        return page.map(inv -> mapToResponse(inv, null, null));
    }

    @Override
    @Transactional(readOnly = true)
    public Page<InvoiceResponse> getInvoices(InvoiceStatus status, Long orderId, String callerUserId, boolean isStaff, Pageable pageable) {
        if (orderId != null) {
            if (orderId < 1) {
                throw new BusinessException("VALIDATION_ERROR", "order_id không hợp lệ", HttpStatus.BAD_REQUEST);
            }

            OrderDto order = fetchOrderSnapshot(orderId);
            Payment successPayment = findSuccessfulPayment(orderId);
            List<Payment> allPayments = paymentRepository.findByOrderId(orderId);
            Optional<InvoiceOrder> activeLink = invoiceOrderRepository.findByOrderIdAndIsActiveTrue(orderId);

            if (order == null && allPayments.isEmpty() && activeLink.isEmpty()) {
                throw new BusinessException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng #" + orderId, HttpStatus.NOT_FOUND);
            }

            if (!isStaff) {
                boolean ownsOrder = order != null && callerUserId != null && callerUserId.equals(order.getUserId());
                boolean ownsPayment = callerUserId != null && allPayments.stream().anyMatch(p -> callerUserId.equals(p.getCreatedBy()));
                boolean ownsInvoice = callerUserId != null && activeLink.map(io -> callerUserId.equals(io.getInvoice().getCreatedBy())).orElse(false);
                if (!ownsOrder && !ownsPayment && !ownsInvoice) {
                    throw new BusinessException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng #" + orderId, HttpStatus.NOT_FOUND);
                }
            } else if (branchAccessResolver != null && SecurityUtils.getCurrentUserId() != null) {
                Integer targetBranch = order != null && order.getBranchId() != null
                        ? order.getBranchId()
                        : (successPayment != null ? successPayment.getBranchId() : null);
                if (targetBranch != null) {
                    branchAccessResolver.assertCanViewBranchData(targetBranch);
                }
            }

            if (successPayment == null && !isOrderPaidStatus(order) && status != InvoiceStatus.Requested) {
                throw new BusinessException(
                        "PAYMENT_NOT_COMPLETED",
                        "Đơn hàng #" + orderId + " chưa có giao dịch thanh toán thành công nên chưa có hóa đơn",
                        HttpStatus.CONFLICT
                );
            }

            Page<Invoice> page = invoiceRepository.findActiveByOrderIdAndStatus(orderId, status, pageable);
            return page.map(inv -> mapToResponse(inv, order, successPayment));
        }

        Page<Invoice> page = status != null
                ? invoiceRepository.findByStatus(status, pageable)
                : invoiceRepository.findAll(pageable);
        return page.map(inv -> mapToResponse(inv, null, null));
    }

    @Override
    @Transactional(readOnly = true)
    public Page<InvoiceResponse> searchInvoicesSecured(
            Integer requestedBranchId,
            InvoiceStatus status,
            Long orderId,
            Long paymentId,
            String q,
            LocalDateTime fromDate,
            LocalDateTime toDate,
            String tableSessionCode,
            String invoiceAccessToken,
            Pageable pageable
    ) {
        if (orderId != null) {
            if (SecurityUtils.isInternalViewer()) {
                return getInvoices(status, orderId, SecurityUtils.getCurrentUserId(), true, pageable);
            }
            String userId = SecurityUtils.getCurrentUserId();
            if (userId != null) {
                return getInvoices(status, orderId, userId, false, pageable);
            }
            // Hỗ trợ khách QR tại bàn tra cứu hóa đơn theo orderId bằng X-Table-Session-Code hoặc X-Invoice-Access-Token
            List<Payment> payments = paymentRepository.findByOrderId(orderId);
            Payment targetPayment = payments.isEmpty() ? null : payments.get(0);
            OrderDto od = fetchOrderSnapshot(orderId);
            InvoiceRequest latestReq = targetPayment != null && invoiceRequestRepository != null
                    ? invoiceRequestRepository.findByPaymentIdOrderByIdDesc(targetPayment.getId()).stream().findFirst().orElse(null)
                    : null;
            if (branchAccessResolver == null || !branchAccessResolver.verifyCustomerOrGuestPaymentOwnership(
                    targetPayment, od != null ? List.of(od) : List.of(), tableSessionCode, invoiceAccessToken, latestReq)) {
                throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập hoặc cung cấp phiên QR hợp lệ để tra cứu hóa đơn", HttpStatus.UNAUTHORIZED);
            }
            Page<Invoice> page = invoiceRepository.findActiveByOrderIdAndStatus(orderId, status, pageable);
            return page.map(inv -> mapToResponse(inv, od, targetPayment));
        }

        Integer scopedBranchId = branchAccessResolver != null
                ? branchAccessResolver.resolveScopedBranchId(requestedBranchId)
                : requestedBranchId;
        return invoiceRepository.searchInvoices(
                scopedBranchId,
                status,
                paymentId,
                trimToNull(q),
                fromDate,
                toDate,
                pageable
        ).map(inv -> mapToResponse(inv, null, null));
    }

    @Override
    @Transactional(readOnly = true)
    public byte[] generateInvoicePdf(Long id) {
        Invoice invoice = invoiceRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Hóa đơn", id));
        return renderPdfInternal(invoice);
    }

    @Override
    @Transactional(readOnly = true)
    public byte[] generateInvoicePdfSecured(
            Long id,
            String lookupCode,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        Invoice invoice = invoiceRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Hóa đơn", id));
        assertCanAccessInvoice(invoice, lookupCode, tableSessionCode, invoiceAccessToken);
        return renderPdfInternal(invoice);
    }

    @Override
    @Transactional(readOnly = true)
    public byte[] generateInvoiceXmlSecured(
            Long id,
            String lookupCode,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        Invoice invoice = invoiceRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Hóa đơn", id));
        assertCanAccessInvoice(invoice, lookupCode, tableSessionCode, invoiceAccessToken);
        InvoiceProvider provider = resolveRenderer(invoice);
        return provider.renderXml(buildPdfModelFromInvoice(invoice));
    }

    @Override
    @Transactional
    public void handlePostRefundAdjustment(Payment payment, Refund refund, String actorUserId) {
        if (payment == null || refund == null) {
            return;
        }
        boolean isFullRefund = payment.getRefundedAmount() != null
                && payment.getRefundedAmount().compareTo(payment.getAmount()) >= 0;

        // 1. Nếu có yêu cầu xuất hóa đơn đang chờ xử lý mà giao dịch bị hoàn toàn bộ -> tự động hủy yêu cầu
        if (isFullRefund && invoiceRequestRepository != null) {
            invoiceRequestRepository.findByActivePaymentLock(payment.getId()).ifPresent(req -> {
                if (req.getStatus() == InvoiceRequestStatus.PENDING || req.getStatus() == InvoiceRequestStatus.NEED_INFORMATION) {
                    InvoiceRequestStatus prev = req.getStatus();
                    req.setStatus(InvoiceRequestStatus.CANCELLED);
                    req.setActivePaymentLock(null);
                    if (historyRepository != null) {
                        InvoiceStatusHistory h = InvoiceStatusHistory.builder()
                                .invoiceRequest(req)
                                .previousStatus(prev)
                                .newStatus(InvoiceRequestStatus.CANCELLED)
                                .action("AUTO_CANCELLED_ON_REFUND")
                                .changedBy(actorUserId != null ? actorUserId : "SYSTEM")
                                .changedByRole("SYSTEM")
                                .reason("Giao dịch thanh toán #" + payment.getId() + " đã hoàn tiền toàn bộ")
                                .build();
                        req.getHistories().add(h);
                        historyRepository.save(h);
                    }
                    invoiceRequestRepository.save(req);
                }
            });
        }

        // 2. Nếu giao dịch ĐÃ phát hành hóa đơn trước khi hoàn tiền -> tạo hóa đơn điều chỉnh giảm (ADJUSTMENT) [Phase 7]
        Optional<Invoice> activeIssuedOpt = invoiceRepository.findByPaymentIdOrderByIdDesc(payment.getId())
                .stream()
                .filter(i -> i.getRelatedInvoiceId() == null
                        && (i.getStatus() == InvoiceStatus.Issued || i.getStatus() == InvoiceStatus.Adjusted))
                .findFirst();

        if (activeIssuedOpt.isEmpty() && payment.getAllocations() != null) {
            for (PaymentOrderAllocation alloc : payment.getAllocations()) {
                Optional<InvoiceOrder> link = invoiceOrderRepository.findByOrderIdAndIsActiveTrue(alloc.getOrderId());
                if (link.isPresent()) {
                    Invoice inv = link.get().getInvoice();
                    if (inv.getStatus() == InvoiceStatus.Issued || inv.getStatus() == InvoiceStatus.Adjusted) {
                        activeIssuedOpt = Optional.of(inv);
                        break;
                    }
                }
            }
        }

        if (activeIssuedOpt.isEmpty()) {
            return;
        }

        Invoice original = activeIssuedOpt.get();
        BigDecimal refundAmt = refund.getAmount() != null ? refund.getAmount() : BigDecimal.ZERO;
        if (refundAmt.compareTo(BigDecimal.ZERO) <= 0) {
            return;
        }

        BigDecimal rate = original.getVatRate() != null ? original.getVatRate() : DEFAULT_VAT_RATE;
        BigDecimal divisor = BigDecimal.ONE.add(rate.divide(BigDecimal.valueOf(100), 6, RoundingMode.HALF_UP));
        BigDecimal adjSub = rate.compareTo(BigDecimal.ZERO) > 0
                ? refundAmt.divide(divisor, 0, RoundingMode.HALF_UP)
                : refundAmt;
        BigDecimal adjVat = refundAmt.subtract(adjSub);

        String adjRef = "SC-ADJ-REFUND-" + refund.getId();
        InvoiceProvider provider = resolveRenderer(original);
        InvoiceProviderConfig cfg = providerRegistry != null ? providerRegistry.getActiveConfig() : null;
        ProviderIssueResult adjResult = provider.adjustInvoice(ProviderAdjustCommand.builder()
                .providerReference(adjRef)
                .originalInvoiceId(original.getId())
                .originalInvoiceNumber(original.getInvoiceNumber())
                .originalSymbol(original.getSymbol())
                .reason("Điều chỉnh giảm do hoàn tiền giao dịch #" + payment.getId() + ": " + refund.getReason())
                .adjustSubtotal(adjSub)
                .adjustTax(adjVat)
                .adjustTotal(refundAmt)
                .config(cfg)
                .build());

        original.setStatus(InvoiceStatus.Adjusted);
        invoiceRepository.save(original);

        Invoice adjustment = Invoice.builder()
                .paymentId(payment.getId())
                .branchId(original.getBranchId() != null ? original.getBranchId() : payment.getBranchId())
                .invoiceNumber(adjResult.getInvoiceNumber())
                .symbol(adjResult.getInvoiceSymbol())
                .templateCode(adjResult.getTemplateCode())
                .companyName(original.getCompanyName())
                .buyerName(original.getBuyerName())
                .buyerTaxCode(original.getBuyerTaxCode())
                .buyerAddress(original.getBuyerAddress())
                .email(original.getEmail())
                .buyerPhone(original.getBuyerPhone())
                .sellerName(original.getSellerName())
                .sellerTaxCode(original.getSellerTaxCode())
                .sellerAddress(original.getSellerAddress())
                .sellerPhone(original.getSellerPhone())
                .subtotalAmount(adjSub)
                .vatRate(rate)
                .vatAmount(adjVat)
                .totalAmount(refundAmt)
                .lookupCode(adjResult.getLookupCode())
                .lookupUrl(adjResult.getLookupUrl())
                .providerName(adjResult.getProviderCode())
                .providerReference(adjResult.getProviderReference())
                .invoiceType(InvoiceType.ADJUSTMENT)
                .isSimulated(adjResult.isSimulated())
                .status(InvoiceStatus.Issued)
                .relatedInvoiceId(original.getId())
                .relationType(InvoiceRelationType.Adjust)
                .emailStatus(InvoiceEmailStatus.NOT_SENT)
                .issuedAt(adjResult.getIssuedAt() != null ? adjResult.getIssuedAt() : LocalDateTime.now())
                .issuedBy(actorUserId != null ? actorUserId : "SYSTEM")
                .createdBy(original.getCreatedBy())
                .build();

        adjustment = invoiceRepository.saveAndFlush(adjustment);
        adjustment.setPdfUrl("/api/v1/invoices/" + adjustment.getId() + "/pdf");
        adjustment.setXmlUrl("/api/v1/invoices/" + adjustment.getId() + "/xml");

        // Đặt isActive = false trên bản ghi điều chỉnh để không vi phạm uq_one_active_invoice_per_order của hóa đơn gốc
        for (InvoiceOrder io : original.getOrders()) {
            InvoiceOrder adjOrder = InvoiceOrder.builder()
                    .invoice(adjustment)
                    .orderId(io.getOrderId())
                    .isActive(false)
                    .build();
            invoiceOrderRepository.save(adjOrder);
        }

        InvoiceItem adjItem = InvoiceItem.builder()
                .invoice(adjustment)
                .lineNo(1)
                .description(truncate255("Điều chỉnh giảm cho HĐ số " + original.getInvoiceNumber() + " (Hoàn tiền #" + refund.getId() + ")"))
                .unit("Lần")
                .quantity(BigDecimal.ONE)
                .unitPrice(adjSub)
                .subtotalAmount(adjSub)
                .amount(refundAmt)
                .vatRate(rate)
                .vatAmount(adjVat)
                .build();
        invoiceItemRepository.save(adjItem);
        invoiceRepository.saveAndFlush(adjustment);

        log.info("Created adjustment invoice #{} ({}) for refunded payment #{} referencing original invoice #{}",
                adjustment.getId(), adjustment.getInvoiceNumber(), payment.getId(), original.getId());
    }

    @Override
    public InvoiceResponse toInvoiceResponse(Invoice invoice, OrderDto orderHint, Payment paymentHint) {
        return mapToResponse(invoice, orderHint, paymentHint);
    }

    // =========================================================================
    // Internal Helpers & Access Control
    // =========================================================================

    private void assertCanAccessInvoice(
            Invoice invoice,
            String lookupCode,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        // 1. Tra cứu / tải hợp lệ bằng mã tra cứu bí mật (dành cho link tải trong email)
        if (lookupCode != null && !lookupCode.isBlank() && invoice.getLookupCode() != null) {
            if (MessageDigest.isEqual(
                    invoice.getLookupCode().getBytes(StandardCharsets.UTF_8),
                    lookupCode.trim().getBytes(StandardCharsets.UTF_8)
            )) {
                return;
            }
        }

        // 2. Nhân sự nội bộ (Admin toàn hệ thống; Manager & Cashier thuộc đúng chi nhánh)
        if (SecurityUtils.isInternalViewer()) {
            if (branchAccessResolver != null && invoice.getBranchId() != null) {
                branchAccessResolver.assertCanViewBranchData(invoice.getBranchId());
            }
            return;
        }

        // 3. Khách hàng thành viên hoặc Khách QR sở hữu giao dịch/yêu cầu
        Payment payment = invoice.getPaymentId() != null
                ? paymentRepository.findById(invoice.getPaymentId()).orElse(null)
                : null;
        List<OrderDto> orders = new ArrayList<>();
        for (InvoiceOrder io : invoice.getOrders()) {
            OrderDto od = fetchOrderSnapshot(io.getOrderId());
            if (od != null) orders.add(od);
            if (payment == null) {
                payment = findSuccessfulPayment(io.getOrderId());
            }
        }
        InvoiceRequest linkedReq = invoice.getInvoiceRequestId() != null && invoiceRequestRepository != null
                ? invoiceRequestRepository.findById(invoice.getInvoiceRequestId()).orElse(null)
                : null;

        String currentUserId = SecurityUtils.getCurrentUserId();
        if (currentUserId != null && currentUserId.equals(invoice.getCreatedBy())) {
            return;
        }
        if (branchAccessResolver != null && branchAccessResolver.verifyCustomerOrGuestPaymentOwnership(
                payment, orders, tableSessionCode, invoiceAccessToken, linkedReq)) {
            return;
        }

        if (currentUserId == null
                && (tableSessionCode == null || tableSessionCode.isBlank())
                && (invoiceAccessToken == null || invoiceAccessToken.isBlank())
                && (lookupCode == null || lookupCode.isBlank())) {
            throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập hoặc cung cấp mã tra cứu hợp lệ để truy cập hóa đơn", HttpStatus.UNAUTHORIZED);
        }
        throw new BusinessException("FORBIDDEN", "Bạn không có quyền xem hoặc tải hóa đơn này", HttpStatus.FORBIDDEN);
    }

    private byte[] renderPdfInternal(Invoice invoice) {
        InvoiceProvider provider = resolveRenderer(invoice);
        return provider.renderPdf(buildPdfModelFromInvoice(invoice));
    }

    private InvoiceProvider resolveRenderer(Invoice invoice) {
        if (providerRegistry != null) {
            String code = invoice.getProviderName() != null ? invoice.getProviderName() : MockInvoiceProvider.CODE;
            return providerRegistry.getProvider(code);
        }
        return new MockInvoiceProvider();
    }

    private InvoicePdfModel buildPdfModelFromInvoice(Invoice invoice) {
        List<InvoiceItem> items = invoice.getItems() != null && !invoice.getItems().isEmpty()
                ? invoice.getItems()
                : invoiceItemRepository.findByInvoiceIdOrderByLineNoAsc(invoice.getId());

        List<InvoiceLineSnapshot> snaps = items.stream()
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

        Payment payment = invoice.getPaymentId() != null
                ? paymentRepository.findById(invoice.getPaymentId()).orElse(null)
                : null;

        return InvoicePdfModel.builder()
                .invoiceId(invoice.getId())
                .invoiceNumber(invoice.getInvoiceNumber())
                .invoiceSymbol(invoice.getSymbol())
                .templateCode(invoice.getTemplateCode())
                .invoiceType(invoice.getInvoiceType() != null ? invoice.getInvoiceType().name() : "ORIGINAL")
                .relatedInvoiceId(invoice.getRelatedInvoiceId())
                .lookupCode(invoice.getLookupCode())
                .lookupUrl(invoice.getLookupUrl())
                .providerName(invoice.getProviderName() != null ? invoice.getProviderName() : MockInvoiceProvider.CODE)
                .providerReference(invoice.getProviderReference())
                .simulated(invoice.getIsSimulated() == null || invoice.getIsSimulated())
                .issuedAt(invoice.getIssuedAt())
                .sellerName(invoice.getSellerName() != null ? invoice.getSellerName() : "CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM")
                .sellerTaxCode(invoice.getSellerTaxCode() != null ? invoice.getSellerTaxCode() : "0318889999")
                .sellerAddress(invoice.getSellerAddress() != null ? invoice.getSellerAddress() : "68 Nguyễn Huệ, Quận 1, TP. HCM")
                .sellerPhone(invoice.getSellerPhone())
                .companyName(invoice.getCompanyName())
                .buyerName(invoice.getBuyerName())
                .buyerTaxCode(invoice.getBuyerTaxCode())
                .buyerAddress(invoice.getBuyerAddress())
                .buyerEmail(invoice.getEmail())
                .buyerPhone(invoice.getBuyerPhone())
                .paymentMethod(payment != null && payment.getPaymentMethod() != null ? payment.getPaymentMethod().name() : "Cash")
                .paymentId(payment != null ? payment.getId() : invoice.getPaymentId())
                .subtotalAmount(invoice.getSubtotalAmount())
                .taxAmount(invoice.getVatAmount())
                .totalAmount(invoice.getTotalAmount())
                .items(snaps)
                .build();
    }

    private BigDecimal resolveDefaultFoodVatRate() {
        if (providerRegistry != null) {
            try {
                InvoiceProviderConfig cfg = providerRegistry.getActiveConfig();
                if (cfg.getDefaultFoodVatRate() != null) {
                    return cfg.getDefaultFoodVatRate();
                }
            } catch (Exception ignored) {
            }
        }
        return DEFAULT_VAT_RATE;
    }

    private Payment findSuccessfulPayment(Long orderId) {
        if (orderId == null) return null;
        List<Payment> succeeded = paymentRepository.findByOrderIdAndStatus(orderId, PaymentStatus.Success);
        return succeeded != null && !succeeded.isEmpty() ? succeeded.get(0) : null;
    }

    private OrderDto fetchOrderSnapshot(Long orderId) {
        if (orderId == null) return null;
        try {
            ApiResponse<OrderDto> orderRes = orderClient.getOrderById(orderId);
            if (orderRes != null && orderRes.isSuccess() && orderRes.getData() != null) {
                return orderRes.getData();
            }
        } catch (Exception e) {
            log.debug("Feign orderClient.getOrderById({}) unavailable: {}", orderId, e.getMessage());
        }

        if (entityManager != null) {
            try {
                @SuppressWarnings("unchecked")
                List<Object[]> rows = entityManager.createNativeQuery(
                        "SELECT id, order_code, user_id, branch_id, table_session_id, fulfillment_type, delivery_name, " +
                                "delivery_phone, delivery_address, note, sub_total, item_discount_amount, " +
                                "voucher_discount_amount, delivery_fee, vat_amount, final_amount, status, payment_status " +
                                "FROM smart_cafe_order_db.Orders WHERE id = :orderId"
                ).setParameter("orderId", orderId).getResultList();

                if (!rows.isEmpty()) {
                    Object[] r = rows.get(0);
                    OrderDto dto = OrderDto.builder()
                            .id(((Number) r[0]).longValue())
                            .orderCode(r[1] != null ? r[1].toString() : String.valueOf(orderId))
                            .userId(r[2] != null ? r[2].toString() : null)
                            .branchId(r[3] != null ? ((Number) r[3]).intValue() : null)
                            .tableSessionId(r[4] != null ? ((Number) r[4]).longValue() : null)
                            .fulfillmentType(r[5] != null ? r[5].toString() : null)
                            .deliveryName(r[6] != null ? r[6].toString() : null)
                            .deliveryPhone(r[7] != null ? r[7].toString() : null)
                            .deliveryAddress(r[8] != null ? r[8].toString() : null)
                            .note(r[9] != null ? r[9].toString() : null)
                            .subTotal(toBigDecimal(r[10]))
                            .itemDiscountAmount(toBigDecimal(r[11]))
                            .voucherDiscountAmount(toBigDecimal(r[12]))
                            .deliveryFee(toBigDecimal(r[13]))
                            .vatAmount(toBigDecimal(r[14]))
                            .totalAmount(toBigDecimal(r[15]))
                            .status(r[16] != null ? r[16].toString() : null)
                            .paymentStatus(r[17] != null ? r[17].toString() : null)
                            .items(new ArrayList<>())
                            .build();

                    @SuppressWarnings("unchecked")
                    List<Object[]> itemRows = entityManager.createNativeQuery(
                            "SELECT id, product_id, variant_id, product_name, variant_name, quantity, " +
                                    "unit_price, options_unit_total, discount_amount, line_total " +
                                    "FROM smart_cafe_order_db.Order_Items WHERE order_id = :orderId ORDER BY id ASC"
                    ).setParameter("orderId", orderId).getResultList();

                    for (Object[] ir : itemRows) {
                        Long orderItemId = ((Number) ir[0]).longValue();
                        List<OrderDto.OrderOptionDto> optionDtos = new ArrayList<>();
                        try {
                            @SuppressWarnings("unchecked")
                            List<Object[]> optRows = entityManager.createNativeQuery(
                                    "SELECT option_name, quantity, unit_price " +
                                            "FROM smart_cafe_order_db.Order_Item_Options WHERE order_item_id = :orderItemId ORDER BY id ASC"
                            ).setParameter("orderItemId", orderItemId).getResultList();
                            for (Object[] or : optRows) {
                                optionDtos.add(OrderDto.OrderOptionDto.builder()
                                        .optionName(or[0] != null ? or[0].toString() : null)
                                        .quantity(or[1] != null ? ((Number) or[1]).intValue() : 1)
                                        .unitPrice(toBigDecimal(or[2]))
                                        .build());
                            }
                        } catch (Exception ignored) {
                        }

                        dto.getItems().add(OrderDto.OrderItemDto.builder()
                                .id(orderItemId)
                                .productId(ir[1] != null ? ((Number) ir[1]).intValue() : null)
                                .variantId(ir[2] != null ? ((Number) ir[2]).longValue() : null)
                                .itemName(ir[3] != null ? ir[3].toString() : "Đồ uống")
                                .variantName(ir[4] != null ? ir[4].toString() : null)
                                .quantity(ir[5] != null ? ((Number) ir[5]).intValue() : 1)
                                .unitPrice(toBigDecimal(ir[6]))
                                .optionsUnitTotal(toBigDecimal(ir[7]))
                                .discountAmount(toBigDecimal(ir[8]))
                                .totalPrice(toBigDecimal(ir[9]))
                                .options(optionDtos)
                                .build());
                    }
                    return dto;
                }
            } catch (Exception e) {
                log.debug("Fallback native query for order #{} skipped: {}", orderId, e.getMessage());
            }
        }
        return null;
    }

    private InvoiceResponse mapToResponse(Invoice invoice, OrderDto preloadedOrder, Payment preloadedPayment) {
        List<Long> activeOrderIds = invoice.getOrders().stream()
                .filter(io -> Boolean.TRUE.equals(io.getIsActive()))
                .map(InvoiceOrder::getOrderId)
                .collect(Collectors.toList());
        if (activeOrderIds.isEmpty() && !invoice.getOrders().isEmpty()) {
            activeOrderIds = invoice.getOrders().stream().map(InvoiceOrder::getOrderId).collect(Collectors.toList());
        }

        Long primaryOrderId = !activeOrderIds.isEmpty() ? activeOrderIds.get(0) : null;

        Payment payment = preloadedPayment;
        if (payment == null && invoice.getPaymentId() != null) {
            payment = paymentRepository.findById(invoice.getPaymentId()).orElse(null);
        }
        if (payment == null && primaryOrderId != null) {
            payment = findSuccessfulPayment(primaryOrderId);
            if (payment == null) {
                List<Payment> anyPayments = paymentRepository.findByOrderId(primaryOrderId);
                if (!anyPayments.isEmpty()) {
                    payment = anyPayments.get(0);
                }
            }
        }

        List<InvoiceOrderRefResponse> orderRefs = new ArrayList<>();
        BigDecimal grossAmount = BigDecimal.ZERO;
        BigDecimal discountAmount = BigDecimal.ZERO;
        BigDecimal deliveryFee = BigDecimal.ZERO;
        boolean hasOrderBreakdown = false;
        List<InvoiceDeliveryInfoResponse> deliveryInfos = new ArrayList<>();

        for (Long oId : activeOrderIds) {
            OrderDto od = (preloadedOrder != null && Objects.equals(preloadedOrder.getId(), oId))
                    ? preloadedOrder
                    : (Objects.equals(primaryOrderId, oId) && preloadedOrder != null ? preloadedOrder : fetchOrderSnapshot(oId));
            String code = (od != null && trimToNull(od.getOrderCode()) != null) ? od.getOrderCode() : String.valueOf(oId);
            orderRefs.add(InvoiceOrderRefResponse.builder().id(oId).orderCode(code).build());

            if (od != null) {
                deliveryInfos.add(InvoiceDeliveryInfoResponse.builder()
                        .orderId(oId)
                        .orderCode(code)
                        .fulfillmentType(trimToNull(od.getFulfillmentType()))
                        .deliveryName(trimToNull(od.getDeliveryName()))
                        .deliveryPhone(trimToNull(od.getDeliveryPhone()))
                        .deliveryAddress(trimToNull(od.getDeliveryAddress()))
                        .deliveryNote(trimToNull(od.getNote()))
                        .build());
            }

            if (od != null && od.getSubTotal() != null) {
                hasOrderBreakdown = true;
                grossAmount = grossAmount.add(od.getSubTotal());
                BigDecimal itemDisc = od.getItemDiscountAmount() != null ? od.getItemDiscountAmount() : BigDecimal.ZERO;
                BigDecimal voucherDisc = od.getVoucherDiscountAmount() != null ? od.getVoucherDiscountAmount() : BigDecimal.ZERO;
                discountAmount = discountAmount.add(itemDisc).add(voucherDisc);
                if (od.getDeliveryFee() != null) {
                    deliveryFee = deliveryFee.add(od.getDeliveryFee());
                }
            }
        }

        List<InvoiceItemResponse> itemResponses = invoice.getItems().stream()
                .sorted(Comparator.comparing(it -> it.getLineNo() != null ? it.getLineNo() : 0))
                .map(it -> InvoiceItemResponse.builder()
                        .id(it.getId() != null ? it.getId() : (it.getLineNo() != null ? it.getLineNo().longValue() : null))
                        .invoiceId(invoice.getId())
                        .lineNo(it.getLineNo())
                        .productId(it.getProductId())
                        .description(it.getDescription())
                        .unit(it.getUnit())
                        .quantity(it.getQuantity() != null ? it.getQuantity().stripTrailingZeros() : BigDecimal.ONE)
                        .unitPrice(it.getUnitPrice())
                        .subtotalAmount(it.getSubtotalAmount())
                        .amount(it.getAmount())
                        .vatRate(it.getVatRate())
                        .vatAmount(it.getVatAmount())
                        .build())
                .collect(Collectors.toList());

        if (!hasOrderBreakdown) {
            BigDecimal itemsSum = itemResponses.stream()
                    .map(it -> it.getAmount() != null ? it.getAmount() : BigDecimal.ZERO)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            grossAmount = itemsSum.compareTo(BigDecimal.ZERO) > 0 ? itemsSum : invoice.getTotalAmount();
        }

        return InvoiceResponse.builder()
                .id(invoice.getId())
                .invoiceRequestId(invoice.getInvoiceRequestId())
                .branchId(invoice.getBranchId() != null ? invoice.getBranchId() : (payment != null ? payment.getBranchId() : null))
                .orderId(primaryOrderId)
                .invoiceNumber(invoice.getInvoiceNumber())
                .symbol(invoice.getSymbol())
                .templateCode(invoice.getTemplateCode())
                .companyName(invoice.getCompanyName())
                .buyerName(invoice.getBuyerName())
                .buyerTaxCode(invoice.getBuyerTaxCode())
                .buyerAddress(invoice.getBuyerAddress())
                .email(invoice.getEmail())
                .buyerPhone(invoice.getBuyerPhone())
                .sellerName(invoice.getSellerName())
                .sellerTaxCode(invoice.getSellerTaxCode())
                .sellerAddress(invoice.getSellerAddress())
                .sellerPhone(invoice.getSellerPhone())
                .subtotalAmount(invoice.getSubtotalAmount())
                .vatRate(invoice.getVatRate())
                .vatAmount(invoice.getVatAmount())
                .totalAmount(invoice.getTotalAmount())
                .grossAmount(grossAmount)
                .discountAmount(discountAmount)
                .deliveryFee(deliveryFee)
                .lookupCode(invoice.getLookupCode())
                .lookupUrl(invoice.getLookupUrl())
                .providerName(invoice.getProviderName())
                .providerReference(invoice.getProviderReference())
                .invoiceType(invoice.getInvoiceType())
                .isSimulated(invoice.getIsSimulated())
                .pdfUrl(invoice.getPdfUrl())
                .xmlUrl(invoice.getXmlUrl())
                .status(invoice.getStatus())
                .relatedInvoiceId(invoice.getRelatedInvoiceId())
                .relationType(invoice.getRelationType())
                .emailStatus(invoice.getEmailStatus())
                .emailSentAt(invoice.getEmailSentAt())
                .emailLastError(invoice.getEmailLastError())
                .paymentId(payment != null ? payment.getId() : invoice.getPaymentId())
                .paymentMethod(payment != null ? payment.getPaymentMethod() : null)
                .paymentStatus(payment != null ? payment.getStatus() : null)
                .paidAt(payment != null ? payment.getPaidAt() : null)
                .issuedBy(invoice.getIssuedBy())
                .createdBy(invoice.getCreatedBy())
                .issuedAt(invoice.getIssuedAt())
                .createdAt(invoice.getCreatedAt())
                .updatedAt(invoice.getUpdatedAt())
                .orders(orderRefs)
                .deliveryInfos(deliveryInfos)
                .items(itemResponses)
                .build();
    }

    private static String buildItemDescription(OrderDto.OrderItemDto item) {
        String base = trimToNull(item.getItemName());
        if (base == null) base = "Đồ uống";
        List<String> extras = new ArrayList<>();
        String variant = trimToNull(item.getVariantName());
        if (variant != null && !"Standard".equalsIgnoreCase(variant)) {
            extras.add("Size " + variant);
        }
        if (item.getOptions() != null) {
            for (OrderDto.OrderOptionDto opt : item.getOptions()) {
                String optName = trimToNull(opt.getOptionName());
                if (optName != null) {
                    extras.add(optName);
                }
            }
        }
        String full = extras.isEmpty() ? base : base + " (" + String.join(", ", extras) + ")";
        return truncate255(full);
    }

    private static String truncate255(String full) {
        if (full == null) return null;
        return full.length() > 255 ? full.substring(0, 252) + "..." : full;
    }

    private static boolean isOrderPaidStatus(OrderDto order) {
        if (order == null || order.getPaymentStatus() == null) return false;
        String ps = order.getPaymentStatus().trim();
        return "Paid".equalsIgnoreCase(ps) || "Partially_Refunded".equalsIgnoreCase(ps);
    }

    private static String trimToNull(String s) {
        if (s == null) return null;
        String t = s.trim();
        return t.isEmpty() ? null : t;
    }

    private static BigDecimal toBigDecimal(Object val) {
        if (val == null) return BigDecimal.ZERO;
        if (val instanceof BigDecimal bd) return bd;
        if (val instanceof Number n) return BigDecimal.valueOf(n.longValue());
        try {
            return new BigDecimal(val.toString());
        } catch (Exception e) {
            return BigDecimal.ZERO;
        }
    }
}
