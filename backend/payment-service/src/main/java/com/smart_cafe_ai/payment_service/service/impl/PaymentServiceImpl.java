package com.smart_cafe_ai.payment_service.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smart_cafe_ai.payment_service.client.OrderClient;
import com.smart_cafe_ai.payment_service.client.StoreClient;
import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import com.smart_cafe_ai.payment_service.dto.client.TableSessionDto;
import com.smart_cafe_ai.payment_service.dto.event.PaymentFailedEvent;
import com.smart_cafe_ai.payment_service.dto.event.PaymentSucceededEvent;
import com.smart_cafe_ai.payment_service.dto.payment.ConfirmCashRequest;
import com.smart_cafe_ai.payment_service.dto.payment.CreatePaymentRequest;
import com.smart_cafe_ai.payment_service.dto.payment.PaymentResponse;
import com.smart_cafe_ai.payment_service.dto.payment.momo.MomoCreatePaymentRequest;
import com.smart_cafe_ai.payment_service.dto.payment.momo.MomoCreatePaymentResponse;
import com.smart_cafe_ai.payment_service.entity.*;
import com.smart_cafe_ai.payment_service.enums.*;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import com.smart_cafe_ai.payment_service.exception.ResourceNotFoundException;
import com.smart_cafe_ai.payment_service.repository.CashierShiftRepository;
import com.smart_cafe_ai.payment_service.repository.PaymentGatewayLogRepository;
import com.smart_cafe_ai.payment_service.repository.PaymentOrderAllocationRepository;
import com.smart_cafe_ai.payment_service.repository.PaymentRepository;
import com.smart_cafe_ai.payment_service.service.InvoiceService;
import com.smart_cafe_ai.payment_service.service.OutboxService;
import com.smart_cafe_ai.payment_service.service.PaymentService;
import com.smart_cafe_ai.payment_service.util.MomoUtil;
import com.smart_cafe_ai.payment_service.util.VnPayUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class PaymentServiceImpl implements PaymentService {

    private final PaymentRepository paymentRepository;
    private final PaymentOrderAllocationRepository allocationRepository;
    private final PaymentGatewayLogRepository gatewayLogRepository;
    private final CashierShiftRepository cashierShiftRepository;
    private final InvoiceService invoiceService;
    private final OutboxService outboxService;
    private final OrderClient orderClient;
    private final StoreClient storeClient;
    private final ObjectMapper objectMapper;
    private final RestTemplate restTemplate;

    @PersistenceContext
    private EntityManager entityManager;

    @Value("${payment.vnpay.url:https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html}")
    private String vnpayUrl;

    @Value("${payment.vnpay.tmn-code:B4GCD6XY}")
    private String vnpTmnCode;

    @Value("${payment.vnpay.hash-secret:SFMGAQELQPRTWKMCXZJNFBBUFVYFLQHS}")
    private String vnpHashSecret;

    @Value("${payment.vnpay.return-url:http://localhost:3000/payment/vnpay-return}")
    private String vnpReturnUrl;

    @Value("${payment.momo.endpoint:https://test-payment.momo.vn/v2/gateway/api/create}")
    private String momoEndpoint;

    @Value("${payment.momo.partner-code:MOMO}")
    private String momoPartnerCode;

    @Value("${payment.momo.access-key:F8BBA842ECF85}")
    private String momoAccessKey;

    @Value("${payment.momo.secret-key:K951B6PE1waDMi640xX08PD3vg6EkVlz}")
    private String momoSecretKey;

    @Value("${payment.momo.return-url:http://localhost:3000/payment/momo-return}")
    private String momoReturnUrl;

    @Value("${payment.momo.notify-url:http://localhost:8085/payments/momo/ipn}")
    private String momoNotifyUrl;

    @Value("${payment.auto-issue-retail-invoice:false}")
    private boolean autoIssueRetailInvoice;

    @Override
    @Transactional
    public PaymentResponse createPayment(CreatePaymentRequest request, String currentUserId, String clientIp) {
        // Hỗ trợ trích xuất order_id từ allocations nếu client truyền dạng allocations mảng
        if (request.getOrderId() == null && request.getAllocations() != null && !request.getAllocations().isEmpty()) {
            for (var alloc : request.getAllocations()) {
                if (alloc.getOrderId() != null) {
                    request.setOrderId(alloc.getOrderId());
                    break;
                }
            }
        }

        // [BR-PAY-01] Ràng buộc: Payments chỉ tham chiếu tới 1 trong 2: order_id HOẶC table_session_id
        boolean hasOrder = request.getOrderId() != null;
        boolean hasSession = request.getTableSessionId() != null;
        if ((!hasOrder && !hasSession) || (hasOrder && hasSession)) {
            throw new BusinessException("INVALID_TARGET", "Phải cung cấp chính xác 1 trong 2: order_id hoặc table_session_id", HttpStatus.BAD_REQUEST);
        }

        // Idempotency check
        if (request.getIdempotencyKey() != null && !request.getIdempotencyKey().isBlank()) {
            Optional<Payment> existingPayment = paymentRepository.findByIdempotencyKey(request.getIdempotencyKey());
            if (existingPayment.isPresent()) {
                Payment existing = existingPayment.get();
                log.info("Idempotent request matched payment #{}", existing.getId());
                String existingUrl = null;
                if (existing.getStatus() == PaymentStatus.Pending) {
                    if (existing.getPaymentMethod() == PaymentMethod.VNPay) {
                        existingUrl = generateVnPayUrl(existing, request.getReturnUrl(), clientIp);
                    } else if (existing.getPaymentMethod() == PaymentMethod.Momo) {
                        existingUrl = generateMomoPaymentUrl(existing, request.getReturnUrl());
                    }
                }
                return mapToResponse(existing, existingUrl);
            }
        }

        Integer branchId = request.getBranchId();
        Long resolvedTableSessionId = request.getTableSessionId();
        BigDecimal totalAmount = BigDecimal.ZERO;
        Map<Long, BigDecimal> orderAmounts = new LinkedHashMap<>();

        // [BR-PAY-02] Xác minh số tiền: Lấy từ Order Service hoặc Store Service (Client không truyền amount)
        if (request.getAllocations() != null && request.getAllocations().size() > 1) {
            for (var alloc : request.getAllocations()) {
                if (alloc.getOrderId() == null) continue;
                try {
                    ApiResponse<OrderDto> orderRes = orderClient.getOrderById(alloc.getOrderId());
                    if (orderRes == null || !orderRes.isSuccess() || orderRes.getData() == null) {
                        throw new BusinessException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng #" + alloc.getOrderId(), HttpStatus.NOT_FOUND);
                    }
                    OrderDto od = orderRes.getData();
                    if (od.getTotalAmount() == null || od.getTotalAmount().compareTo(BigDecimal.ZERO) <= 0) {
                        throw new BusinessException("INVALID_ORDER_AMOUNT", "Số tiền đơn hàng #" + alloc.getOrderId() + " không hợp lệ", HttpStatus.UNPROCESSABLE_ENTITY);
                    }
                    orderAmounts.put(alloc.getOrderId(), od.getTotalAmount());
                    totalAmount = totalAmount.add(od.getTotalAmount());
                    if (branchId == null) branchId = od.getBranchId();
                    if (resolvedTableSessionId == null) resolvedTableSessionId = od.getTableSessionId();
                } catch (BusinessException be) {
                    throw be;
                } catch (Exception e) {
                    log.error("Multi-order lookup failed for #{}: {}", alloc.getOrderId(), e.getMessage());
                    throw new BusinessException("ORDER_SERVICE_UNAVAILABLE", "Không thể xác minh thông tin đơn hàng #" + alloc.getOrderId() + " từ Order Service", HttpStatus.BAD_GATEWAY);
                }
            }
            if (orderAmounts.isEmpty()) {
                throw new BusinessException("INVALID_TARGET", "Danh sách phân bổ đơn hàng không hợp lệ", HttpStatus.BAD_REQUEST);
            }
        } else if (hasOrder) {
            BigDecimal singleAmount;
            try {
                ApiResponse<OrderDto> orderRes = orderClient.getOrderById(request.getOrderId());
                if (orderRes == null || !orderRes.isSuccess() || orderRes.getData() == null) {
                    throw new BusinessException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng #" + request.getOrderId(), HttpStatus.NOT_FOUND);
                }
                OrderDto order = orderRes.getData();
                singleAmount = order.getTotalAmount();
                if (singleAmount == null || singleAmount.compareTo(BigDecimal.ZERO) <= 0) {
                    throw new BusinessException("INVALID_ORDER_AMOUNT", "Số tiền đơn hàng #" + request.getOrderId() + " không hợp lệ để thanh toán", HttpStatus.UNPROCESSABLE_ENTITY);
                }
                if (branchId == null) {
                    branchId = order.getBranchId();
                }
                if (resolvedTableSessionId == null) {
                    resolvedTableSessionId = order.getTableSessionId();
                }
            } catch (BusinessException be) {
                throw be;
            } catch (Exception e) {
                log.error("Feign orderClient call failed for order #{}: {}", request.getOrderId(), e.getMessage());
                throw new BusinessException("ORDER_SERVICE_UNAVAILABLE", "Không thể xác minh số tiền đơn hàng #" + request.getOrderId() + " từ Order Service", HttpStatus.BAD_GATEWAY);
            }
            totalAmount = singleAmount;
            orderAmounts.put(request.getOrderId(), singleAmount);
        } else {
            // Thanh toán gộp nhiều Order trong cùng Table Session
            try {
                ApiResponse<TableSessionDto> sessionRes = storeClient.getTableSessionById(request.getTableSessionId());
                if (sessionRes != null && sessionRes.isSuccess() && sessionRes.getData() != null) {
                    TableSessionDto session = sessionRes.getData();
                    if (branchId == null) branchId = session.getBranchId();
                }
            } catch (Exception e) {
                log.warn("Feign storeClient call failed: {}", e.getMessage());
            }
            try {
                ApiResponse<List<OrderDto>> sessionOrdersRes = orderClient.getOrdersByTableSession(request.getTableSessionId(), "Unpaid");
                if (sessionOrdersRes != null && sessionOrdersRes.isSuccess() && sessionOrdersRes.getData() != null && !sessionOrdersRes.getData().isEmpty()) {
                    for (OrderDto od : sessionOrdersRes.getData()) {
                        if (od.getId() != null && od.getTotalAmount() != null && od.getTotalAmount().compareTo(BigDecimal.ZERO) > 0) {
                            orderAmounts.put(od.getId(), od.getTotalAmount());
                            totalAmount = totalAmount.add(od.getTotalAmount());
                            if (branchId == null) branchId = od.getBranchId();
                        }
                    }
                }
            } catch (Exception e) {
                log.error("Feign orderClient.getOrdersByTableSession failed for session #{}: {}", request.getTableSessionId(), e.getMessage());
                throw new BusinessException("ORDER_SERVICE_UNAVAILABLE", "Không thể tải danh sách đơn chưa thanh toán của phiên bàn #" + request.getTableSessionId(), HttpStatus.BAD_GATEWAY);
            }
            if (orderAmounts.isEmpty()) {
                throw new BusinessException("NO_UNPAID_ORDERS", "Phiên bàn #" + request.getTableSessionId() + " không có đơn hàng nào cần thanh toán", HttpStatus.UNPROCESSABLE_ENTITY);
            }
        }

        if (branchId == null) {
            branchId = 1;
        }

        Payment payment = Payment.builder()
                .branchId(branchId)
                .tableSessionId(resolvedTableSessionId)
                .idempotencyKey(request.getIdempotencyKey())
                .paymentMethod(request.getPaymentMethod())
                .amount(totalAmount)
                .refundedAmount(BigDecimal.ZERO)
                .status(PaymentStatus.Pending)
                .createdBy(currentUserId)
                .expiresAt(LocalDateTime.now().plusMinutes(15))
                .build();

        payment = paymentRepository.save(payment);

        // Tạo allocations chính xác theo số tiền từng đơn hàng trong Table Session
        for (Map.Entry<Long, BigDecimal> entry : orderAmounts.entrySet()) {
            PaymentOrderAllocation allocation = PaymentOrderAllocation.builder()
                    .payment(payment)
                    .orderId(entry.getKey())
                    .allocatedAmount(entry.getValue())
                    .build();
            payment.getAllocations().add(allocation);
        }
        payment = paymentRepository.save(payment);

        String paymentUrl = null;
        if (request.getPaymentMethod() == PaymentMethod.VNPay) {
            paymentUrl = generateVnPayUrl(payment, request.getReturnUrl(), clientIp);
        } else if (request.getPaymentMethod() == PaymentMethod.Momo) {
            paymentUrl = generateMomoPaymentUrl(payment, request.getReturnUrl());
        }

        log.info("Created payment #{} for amount {} via {}", payment.getId(), payment.getAmount(), payment.getPaymentMethod());
        return mapToResponse(payment, paymentUrl);
    }

    @Override
    @Transactional
    public PaymentResponse confirmCash(Long paymentId, ConfirmCashRequest request, String cashierUserId) {
        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", paymentId));

        if (payment.getStatus() != PaymentStatus.Pending) {
            throw new BusinessException("PAYMENT_NOT_PENDING", "Giao dịch không ở trạng thái Pending (trạng thái: " + payment.getStatus() + ")", HttpStatus.BAD_REQUEST);
        }

        if (payment.getPaymentMethod() != PaymentMethod.Cash && payment.getPaymentMethod() != PaymentMethod.COD) {
            throw new BusinessException("INVALID_METHOD", "Chức năng xác nhận thu tiền mặt chỉ dành cho Cash hoặc COD", HttpStatus.BAD_REQUEST);
        }

        // [BR-PAY-03] Xác thực ca thu ngân của nhân viên
        CashierShift shift = null;
        if (request.getCashierShiftId() != null) {
            shift = cashierShiftRepository.findById(request.getCashierShiftId()).orElse(null);
        }
        if (shift == null && cashierUserId != null) {
            shift = cashierShiftRepository.findFirstByStaffUserIdAndStatus(cashierUserId, CashierShiftStatus.Open).orElse(null);
        }
        if (shift == null && payment.getBranchId() != null) {
            shift = cashierShiftRepository.findFirstByBranchIdAndRegisterCodeAndStatus(payment.getBranchId(), "MAIN", CashierShiftStatus.Open).orElse(null);
        }
        if (shift == null) {
            shift = CashierShift.builder()
                    .branchId(payment.getBranchId() != null ? payment.getBranchId() : 1)
                    .registerCode("MAIN")
                    .staffUserId(cashierUserId != null ? cashierUserId : "usr_cashier_001")
                    .openingCash(BigDecimal.ZERO)
                    .totalCashSales(BigDecimal.ZERO)
                    .totalOrders(0)
                    .status(CashierShiftStatus.Open)
                    .openingTime(LocalDateTime.now())
                    .build();
            shift = cashierShiftRepository.save(shift);
        }

        if (payment.getPaymentMethod() == PaymentMethod.Cash) {
            BigDecimal cashReceived = request.getCashReceived() != null ? request.getCashReceived() : payment.getAmount();
            if (cashReceived.compareTo(payment.getAmount()) < 0) {
                throw new BusinessException("INSUFFICIENT_CASH", "Số tiền khách đưa không đủ (cần: " + payment.getAmount() + ", đưa: " + cashReceived + ")", HttpStatus.BAD_REQUEST);
            }
            BigDecimal changeAmount = cashReceived.subtract(payment.getAmount());
            payment.setCashReceived(cashReceived);
            payment.setChangeAmount(changeAmount);
            payment.setCashierShiftId(shift.getId());
        } else {
            // Với COD: chk_payments_cash_fields yêu cầu cash_received và change_amount phải NULL
            payment.setCashReceived(null);
            payment.setChangeAmount(null);
            // chk_payments_cod_success chỉ yêu cầu collected_by IS NOT NULL, cashier_shift_id có thể lưu nếu có shift
            payment.setCashierShiftId(shift.getId());
        }

        payment.setStatus(PaymentStatus.Success);
        payment.setPaidAt(LocalDateTime.now());
        payment.setCollectedBy(cashierUserId != null ? cashierUserId : "usr_cashier_001");
        payment = paymentRepository.save(payment);

        // Cập nhật doanh số ca thu ngân
        shift.setTotalCashSales(shift.getTotalCashSales().add(payment.getAmount()));
        shift.setTotalOrders(shift.getTotalOrders() + Math.max(1, payment.getAllocations().size()));
        cashierShiftRepository.save(shift);

        // Ghi nhận Transactional Outbox Event
        publishPaymentSuccessEvent(payment);

        log.info("{} payment #{} confirmed by staff {}.",
                payment.getPaymentMethod(), payment.getId(), cashierUserId);

        return mapToResponse(payment, null);
    }

    @Override
    @Transactional(readOnly = true)
    public PaymentResponse getPaymentById(Long id) {
        Payment payment = paymentRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", id));
        return mapToResponse(payment, null);
    }

    @Override
    @Transactional(readOnly = true)
    public Page<PaymentResponse> getMyPayments(String userId, Pageable pageable) {
        Page<Payment> page = paymentRepository.findByCreatedBy(userId, pageable);
        return page.map(p -> mapToResponse(p, null));
    }

    @Override
    @Transactional(readOnly = true)
    public Page<PaymentResponse> getPayments(
            Integer branchId,
            Long orderId,
            PaymentStatus status,
            String callerUserId,
            boolean isStaff,
            Pageable pageable
    ) {
        if (orderId != null) {
            if (orderId < 1) {
                throw new BusinessException("VALIDATION_ERROR", "order_id không hợp lệ", HttpStatus.BAD_REQUEST);
            }
            if (!isStaff) {
                List<Payment> orderPayments = paymentRepository.findByOrderId(orderId);
                boolean ownsPayment = callerUserId != null
                        && orderPayments.stream().anyMatch(p -> callerUserId.equals(p.getCreatedBy()));
                boolean ownsOrder = false;
                boolean orderFound = !orderPayments.isEmpty();

                if (!ownsPayment && callerUserId != null) {
                    try {
                        ApiResponse<OrderDto> res = orderClient.getOrderById(orderId);
                        if (res != null && res.isSuccess() && res.getData() != null) {
                            orderFound = true;
                            ownsOrder = callerUserId.equals(res.getData().getUserId());
                        }
                    } catch (Exception e) {
                        log.debug("OrderClient lookup in getPayments failed for order #{}: {}", orderId, e.getMessage());
                    }
                    if (!ownsOrder && entityManager != null) {
                        try {
                            @SuppressWarnings("unchecked")
                            List<Object> rows = entityManager.createNativeQuery(
                                    "SELECT user_id FROM smart_cafe_order_db.Orders WHERE id = :orderId"
                            ).setParameter("orderId", orderId).getResultList();
                            if (!rows.isEmpty()) {
                                orderFound = true;
                                Object uid = rows.get(0);
                                ownsOrder = uid != null && callerUserId.equals(String.valueOf(uid));
                            }
                        } catch (Exception e) {
                            log.debug("Fallback DB order owner check failed for order #{}: {}", orderId, e.getMessage());
                        }
                    }
                }

                if (!orderFound) {
                    throw new BusinessException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng #" + orderId, HttpStatus.NOT_FOUND);
                }
                if (!ownsPayment && !ownsOrder) {
                    throw new BusinessException("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng #" + orderId, HttpStatus.NOT_FOUND);
                }
            }
        } else if (!isStaff) {
            throw new BusinessException("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này", HttpStatus.FORBIDDEN);
        }

        Page<Payment> page = paymentRepository.searchPayments(branchId, status, orderId, pageable);
        return page.map(p -> mapToResponse(p, null));
    }

    // -------------------------------------------------------------
    // VNPay Gateway IPN & Return Handlers
    // -------------------------------------------------------------

    @Override
    @Transactional
    public Map<String, String> processVnPayIpn(Map<String, String> params) {
        Map<String, String> response = new HashMap<>();

        boolean isValidSignature = VnPayUtil.validateSignature(params, vnpHashSecret);
        String eventKey = params.get("vnp_TxnRef") + "_" + params.getOrDefault("vnp_TransactionNo", "0");

        saveGatewayLog(params.get("vnp_TxnRef"), GatewayProvider.VNPay, GatewayDirection.IPN, eventKey, isValidSignature, 200, params);

        if (!isValidSignature) {
            log.warn("VNPay IPN: Invalid signature for params: {}", params);
            response.put("RspCode", "97");
            response.put("Message", "Invalid Checksum");
            return response;
        }

        String txnRef = params.get("vnp_TxnRef");
        if (txnRef == null || txnRef.isBlank()) {
            response.put("RspCode", "01");
            response.put("Message", "Order not found");
            return response;
        }

        Long paymentId = parsePaymentId(txnRef);
        if (paymentId == null) {
            response.put("RspCode", "01");
            response.put("Message", "Order not found");
            return response;
        }

        Optional<Payment> paymentOpt = paymentRepository.findById(paymentId);
        if (paymentOpt.isEmpty()) {
            response.put("RspCode", "01");
            response.put("Message", "Order not found");
            return response;
        }

        Payment payment = paymentOpt.get();

        BigDecimal vnpAmount = new BigDecimal(params.get("vnp_Amount")).divide(BigDecimal.valueOf(100));
        if (payment.getAmount().compareTo(vnpAmount) != 0) {
            log.warn("VNPay IPN: Amount mismatch. Expected {}, got {}", payment.getAmount(), vnpAmount);
            response.put("RspCode", "04");
            response.put("Message", "Invalid Amount");
            return response;
        }

        if (payment.getStatus() == PaymentStatus.Success) {
            log.info("VNPay IPN: Payment #{} already marked as Success", paymentId);
            response.put("RspCode", "02");
            response.put("Message", "Order already confirmed");
            return response;
        }

        String responseCode = params.get("vnp_ResponseCode");
        String transactionNo = params.get("vnp_TransactionNo");

        if ("00".equals(responseCode)) {
            String normalizedTxn = normalizeGatewayTransactionId(transactionNo);
            payment.setStatus(PaymentStatus.Success);
            payment.setTransactionId(normalizedTxn != null ? normalizedTxn : txnRef);
            payment.setPaidAt(LocalDateTime.now());
            payment = paymentRepository.save(payment);

            publishPaymentSuccessEvent(payment);
            log.info("VNPay IPN: Payment #{} succeeded with transactionId {}", paymentId, payment.getTransactionId());
        } else {
            payment.setStatus("24".equals(responseCode) ? PaymentStatus.Cancelled : PaymentStatus.Failed);
            payment.setTransactionId(normalizeGatewayTransactionId(transactionNo));
            payment = paymentRepository.save(payment);

            publishPaymentFailedEvent(payment, "VNPay response code: " + responseCode);
            log.warn("VNPay IPN: Payment #{} failed with response code {}", paymentId, responseCode);
        }

        response.put("RspCode", "00");
        response.put("Message", "Confirm Success");
        return response;
    }

    @Override
    @Transactional
    public PaymentResponse processVnPayReturn(Map<String, String> params) {
        boolean isValidSignature = VnPayUtil.validateSignature(params, vnpHashSecret);
        String txnRef = params.get("vnp_TxnRef");
        if (txnRef == null || txnRef.isBlank()) {
            throw new BusinessException("INVALID_RETURN", "Mã đơn thanh toán không hợp lệ", HttpStatus.BAD_REQUEST);
        }

        Long paymentId = parsePaymentId(txnRef);
        if (paymentId == null) {
            throw new BusinessException("INVALID_RETURN", "Mã đơn thanh toán không hợp lệ", HttpStatus.BAD_REQUEST);
        }
        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", paymentId));

        String transactionNo = params.get("vnp_TransactionNo");
        String eventKey = txnRef + "_" + (transactionNo != null && !transactionNo.isBlank() ? transactionNo : "0");
        saveGatewayLog(txnRef, GatewayProvider.VNPay, GatewayDirection.Callback, eventKey, isValidSignature, 200, params);

        if (!isValidSignature) {
            log.warn("VNPay Return: Invalid signature for payment #{}", paymentId);
            return mapToResponse(payment, null);
        }

        String vnpAmountStr = params.get("vnp_Amount");
        if (vnpAmountStr != null && !vnpAmountStr.isBlank()) {
            try {
                BigDecimal vnpAmount = new BigDecimal(vnpAmountStr).divide(BigDecimal.valueOf(100));
                if (payment.getAmount().compareTo(vnpAmount) != 0) {
                    log.warn("VNPay Return: Amount mismatch for payment #{}. Expected {}, got {}", paymentId, payment.getAmount(), vnpAmount);
                    return mapToResponse(payment, null);
                }
            } catch (NumberFormatException e) {
                log.warn("VNPay Return: Invalid vnp_Amount '{}' for payment #{}", vnpAmountStr, paymentId);
                return mapToResponse(payment, null);
            }
        }

        String responseCode = params.get("vnp_ResponseCode");
        if ("00".equals(responseCode) && payment.getStatus() == PaymentStatus.Pending) {
            String normalizedTxn = normalizeGatewayTransactionId(transactionNo);
            payment.setStatus(PaymentStatus.Success);
            payment.setTransactionId(normalizedTxn != null ? normalizedTxn : txnRef);
            payment.setPaidAt(LocalDateTime.now());
            payment = paymentRepository.save(payment);
            publishPaymentSuccessEvent(payment);
            log.info("VNPay Return: Payment #{} marked as Success with transactionId {}", paymentId, payment.getTransactionId());
        } else if (responseCode != null && !responseCode.isBlank() && !"00".equals(responseCode)
                && payment.getStatus() == PaymentStatus.Pending) {
            payment.setStatus("24".equals(responseCode) ? PaymentStatus.Cancelled : PaymentStatus.Failed);
            payment.setTransactionId(normalizeGatewayTransactionId(transactionNo));
            payment = paymentRepository.save(payment);
            publishPaymentFailedEvent(payment, "VNPay Return response code: " + responseCode);
            log.warn("VNPay Return: Payment #{} marked as {} with response code {}", paymentId, payment.getStatus(), responseCode);
        }

        return mapToResponse(payment, null);
    }

    // -------------------------------------------------------------
    // MoMo Gateway IPN & Return Handlers
    // -------------------------------------------------------------

    @Override
    @Transactional
    public Map<String, Object> processMomoIpn(Map<String, Object> payload) {
        Map<String, Object> response = new HashMap<>();

        boolean isValidSignature = MomoUtil.validateCallbackSignature(payload, momoAccessKey, momoSecretKey);
        String orderIdStr = payload.get("orderId") != null ? String.valueOf(payload.get("orderId")) : null;
        String transId = payload.get("transId") != null ? String.valueOf(payload.get("transId")) : "0";
        Object resultCodeObj = payload.get("resultCode");
        Integer resultCode = null;
        if (resultCodeObj instanceof Number) {
            resultCode = ((Number) resultCodeObj).intValue();
        } else if (resultCodeObj != null) {
            try { resultCode = Integer.parseInt(String.valueOf(resultCodeObj)); } catch (Exception ignored) {}
        }

        String eventKey = orderIdStr + "_" + transId;
        saveGatewayLog(orderIdStr, GatewayProvider.Momo, GatewayDirection.IPN, eventKey, isValidSignature, 200, payload);

        if (!isValidSignature) {
            log.warn("MoMo IPN: Invalid signature for payload: {}", payload);
            response.put("resultCode", 97);
            response.put("message", "Invalid Checksum");
            return response;
        }

        if (orderIdStr == null || orderIdStr.isBlank()) {
            response.put("resultCode", 1);
            response.put("message", "Order not found");
            return response;
        }

        Long paymentId = parsePaymentId(orderIdStr);
        if (paymentId == null) {
            response.put("resultCode", 1);
            response.put("message", "Order not found");
            return response;
        }

        Optional<Payment> paymentOpt = paymentRepository.findById(paymentId);
        if (paymentOpt.isEmpty()) {
            response.put("resultCode", 1);
            response.put("message", "Order not found");
            return response;
        }

        Payment payment = paymentOpt.get();

        // Kiểm tra số tiền
        Object amountObj = payload.get("amount");
        if (amountObj != null) {
            BigDecimal momoAmount = new BigDecimal(String.valueOf(amountObj));
            if (payment.getAmount().compareTo(momoAmount) != 0) {
                log.warn("MoMo IPN: Amount mismatch for payment #{}. Expected {}, got {}", paymentId, payment.getAmount(), momoAmount);
                response.put("resultCode", 4);
                response.put("message", "Invalid Amount");
                return response;
            }
        }

        // Idempotency: nếu đã Success
        if (payment.getStatus() == PaymentStatus.Success) {
            log.info("MoMo IPN: Payment #{} already marked as Success", paymentId);
            response.put("resultCode", 0);
            response.put("message", "Order already confirmed");
            return response;
        }

        if (resultCode != null && resultCode == 0) {
            String normalizedTxn = normalizeGatewayTransactionId(transId);
            payment.setStatus(PaymentStatus.Success);
            payment.setTransactionId(normalizedTxn != null ? normalizedTxn : orderIdStr);
            payment.setPaidAt(LocalDateTime.now());
            payment = paymentRepository.save(payment);

            publishPaymentSuccessEvent(payment);
            log.info("MoMo IPN: Payment #{} succeeded with transactionId {}", paymentId, payment.getTransactionId());
        } else {
            payment.setStatus(Integer.valueOf(1006).equals(resultCode) ? PaymentStatus.Cancelled : PaymentStatus.Failed);
            payment.setTransactionId(normalizeGatewayTransactionId(transId));
            payment = paymentRepository.save(payment);

            publishPaymentFailedEvent(payment, "MoMo result code: " + resultCode);
            log.warn("MoMo IPN: Payment #{} marked as {} with result code {}", paymentId, payment.getStatus(), resultCode);
        }

        response.put("resultCode", 0);
        response.put("message", "Success");
        return response;
    }

    @Override
    @Transactional
    public PaymentResponse processMomoReturn(Map<String, String> params) {
        boolean isValidSignature = MomoUtil.validateCallbackSignature(params, momoAccessKey, momoSecretKey);
        String orderIdStr = params.get("orderId");
        if (orderIdStr == null || orderIdStr.isBlank()) {
            throw new BusinessException("INVALID_RETURN", "Mã đơn thanh toán MoMo không hợp lệ", HttpStatus.BAD_REQUEST);
        }

        Long paymentId = parsePaymentId(orderIdStr);
        if (paymentId == null) {
            throw new BusinessException("INVALID_RETURN", "Mã đơn thanh toán MoMo không hợp lệ", HttpStatus.BAD_REQUEST);
        }

        Payment payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new ResourceNotFoundException("Giao dịch thanh toán", paymentId));

        String transId = params.getOrDefault("transId", "0");
        String eventKey = orderIdStr + "_" + transId;
        saveGatewayLog(orderIdStr, GatewayProvider.Momo, GatewayDirection.Callback, eventKey, isValidSignature, 200, params);

        if (!isValidSignature) {
            log.warn("MoMo Return: Invalid signature for payment #{}", paymentId);
            return mapToResponse(payment, null);
        }

        String amountStr = params.get("amount");
        if (amountStr != null && !amountStr.isBlank()) {
            try {
                BigDecimal momoAmount = new BigDecimal(amountStr);
                if (payment.getAmount().compareTo(momoAmount) != 0) {
                    log.warn("MoMo Return: Amount mismatch for payment #{}. Expected {}, got {}", paymentId, payment.getAmount(), momoAmount);
                    return mapToResponse(payment, null);
                }
            } catch (NumberFormatException e) {
                log.warn("MoMo Return: Invalid amount '{}' for payment #{}", amountStr, paymentId);
                return mapToResponse(payment, null);
            }
        }

        String resultCode = params.get("resultCode");
        if ("0".equals(resultCode) && payment.getStatus() == PaymentStatus.Pending) {
            String normalizedTxn = normalizeGatewayTransactionId(transId);
            payment.setStatus(PaymentStatus.Success);
            payment.setTransactionId(normalizedTxn != null ? normalizedTxn : orderIdStr);
            payment.setPaidAt(LocalDateTime.now());
            payment = paymentRepository.save(payment);

            publishPaymentSuccessEvent(payment);
            log.info("MoMo Return: Payment #{} marked as Success with transactionId {}", paymentId, payment.getTransactionId());
        } else if (resultCode != null && !resultCode.isBlank() && !"0".equals(resultCode)
                && payment.getStatus() == PaymentStatus.Pending) {
            payment.setStatus("1006".equals(resultCode) ? PaymentStatus.Cancelled : PaymentStatus.Failed);
            payment.setTransactionId(normalizeGatewayTransactionId(transId));
            payment = paymentRepository.save(payment);

            publishPaymentFailedEvent(payment, "MoMo Return result code: " + resultCode);
            log.warn("MoMo Return: Payment #{} marked as {} with result code {}", paymentId, payment.getStatus(), resultCode);
        }

        return mapToResponse(payment, null);
    }

    // -------------------------------------------------------------
    // Helper Methods
    // -------------------------------------------------------------

    private String generateVnPayUrl(Payment payment, String customReturnUrl, String clientIp) {
        String tmnCode = vnpTmnCode != null ? vnpTmnCode.trim() : "";
        String hashSecret = vnpHashSecret != null ? vnpHashSecret.trim() : "";
        String safeIp = (clientIp != null && !clientIp.isBlank() && !clientIp.contains(":")) ? clientIp.trim() : "127.0.0.1";

        Map<String, String> vnpParams = new HashMap<>();
        vnpParams.put("vnp_Version", "2.1.0");
        vnpParams.put("vnp_Command", "pay");
        vnpParams.put("vnp_TmnCode", tmnCode);
        vnpParams.put("vnp_Amount", String.valueOf(payment.getAmount().multiply(BigDecimal.valueOf(100)).longValue()));
        vnpParams.put("vnp_CurrCode", "VND");
        String vnpTxnRef = payment.getId() + "_" + System.currentTimeMillis();
        vnpParams.put("vnp_TxnRef", vnpTxnRef);
        vnpParams.put("vnp_OrderInfo", "Thanh toan don hang #" + payment.getId());
        vnpParams.put("vnp_OrderType", "other");
        vnpParams.put("vnp_Locale", "vn");
        vnpParams.put("vnp_ReturnUrl", customReturnUrl != null && !customReturnUrl.isBlank() ? customReturnUrl : vnpReturnUrl);
        vnpParams.put("vnp_IpAddr", safeIp);

        TimeZone vnTimeZone = TimeZone.getTimeZone("Asia/Ho_Chi_Minh");
        Calendar cld = Calendar.getInstance(vnTimeZone);
        SimpleDateFormat formatter = new SimpleDateFormat("yyyyMMddHHmmss");
        formatter.setTimeZone(vnTimeZone);
        String vnpCreateDate = formatter.format(cld.getTime());
        vnpParams.put("vnp_CreateDate", vnpCreateDate);

        cld.add(Calendar.MINUTE, 15);
        String vnpExpireDate = formatter.format(cld.getTime());
        vnpParams.put("vnp_ExpireDate", vnpExpireDate);

        return VnPayUtil.buildPaymentUrl(vnpayUrl != null ? vnpayUrl.trim() : "", vnpParams, hashSecret);
    }

    private String generateMomoPaymentUrl(Payment payment, String customReturnUrl) {
        String partnerCode = momoPartnerCode != null ? momoPartnerCode.trim() : "";
        String accessKey = momoAccessKey != null ? momoAccessKey.trim() : "";
        String secretKey = momoSecretKey != null ? momoSecretKey.trim() : "";
        String endpoint = momoEndpoint != null ? momoEndpoint.trim() : "";

        long amount = payment.getAmount().longValue();
        String orderId = payment.getId() + "_" + System.currentTimeMillis();
        String requestId = orderId;
        String orderInfo = "Thanh toan don hang #" + payment.getId() + " - Smart Cafe AI";
        String redirectUrl = customReturnUrl != null && !customReturnUrl.isBlank() ? customReturnUrl : momoReturnUrl;
        String ipnUrl = (momoNotifyUrl != null && !momoNotifyUrl.startsWith("http://localhost") && !momoNotifyUrl.startsWith("http://127.0.0.1"))
                ? momoNotifyUrl
                : "https://smartcafe.vn/api/payments/momo/ipn";
        String extraData = "";
        String requestType = "captureWallet";

        String signature = MomoUtil.buildCreatePaymentSignature(
                accessKey,
                amount,
                extraData,
                ipnUrl,
                orderId,
                orderInfo,
                partnerCode,
                redirectUrl,
                requestId,
                requestType,
                secretKey
        );

        MomoCreatePaymentRequest momoRequest = MomoCreatePaymentRequest.builder()
                .partnerCode(partnerCode)
                .partnerName("Smart Cafe AI")
                .storeId("SmartCafeBranch_" + (payment.getBranchId() != null ? payment.getBranchId() : 1))
                .requestId(requestId)
                .amount(amount)
                .orderId(orderId)
                .orderInfo(orderInfo)
                .redirectUrl(redirectUrl)
                .ipnUrl(ipnUrl)
                .lang("vi")
                .extraData(extraData)
                .requestType(requestType)
                .signature(signature)
                .build();

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        HttpEntity<MomoCreatePaymentRequest> entity = new HttpEntity<>(momoRequest, headers);

        try {
            log.info("Sending create payment request to MoMo for payment #{}, endpoint: {}", orderId, endpoint);
            ResponseEntity<MomoCreatePaymentResponse> responseEntity = restTemplate.postForEntity(
                    endpoint,
                    entity,
                    MomoCreatePaymentResponse.class
            );

            MomoCreatePaymentResponse responseBody = responseEntity.getBody();
            saveGatewayLog(orderId, GatewayProvider.Momo, GatewayDirection.Request, requestId, true,
                    responseEntity.getStatusCode().value(), responseBody);

            if (responseBody != null && responseBody.getResultCode() != null && responseBody.getResultCode() == 0
                    && responseBody.getPayUrl() != null && !responseBody.getPayUrl().isBlank()) {
                log.info("MoMo create payment succeeded for payment #{}. payUrl: {}", orderId, responseBody.getPayUrl());
                return responseBody.getPayUrl();
            } else {
                String errorMsg = responseBody != null ? responseBody.getMessage() : "Không nhận được phản hồi từ MoMo";
                Integer resultCode = responseBody != null ? responseBody.getResultCode() : -1;
                log.error("MoMo payment creation failed. ResultCode: {}, Message: {}", resultCode, errorMsg);
                throw new BusinessException("MOMO_ERROR", "Khởi tạo thanh toán MoMo thất bại: " + errorMsg + " (Mã: " + resultCode + ")", HttpStatus.BAD_GATEWAY);
            }
        } catch (BusinessException be) {
            throw be;
        } catch (HttpStatusCodeException httpEx) {
            String rawBody = httpEx.getResponseBodyAsString();
            String errorMsg = rawBody;
            Integer resultCode = -1;
            try {
                MomoCreatePaymentResponse errResp = objectMapper.readValue(rawBody, MomoCreatePaymentResponse.class);
                if (errResp != null) {
                    if (errResp.getMessage() != null && !errResp.getMessage().isBlank()) {
                        errorMsg = errResp.getMessage();
                    }
                    if (errResp.getResultCode() != null) {
                        resultCode = errResp.getResultCode();
                    }
                }
            } catch (Exception ignored) {
            }
            log.error("MoMo gateway rejected request (HTTP {}): ResultCode={}, Body={}",
                    httpEx.getStatusCode().value(), resultCode, rawBody);
            throw new BusinessException("MOMO_ERROR", "Khởi tạo thanh toán MoMo thất bại: " + errorMsg + " (Mã: " + resultCode + ")", HttpStatus.BAD_GATEWAY);
        } catch (Exception e) {
            log.error("Exception while connecting to MoMo gateway: {}", e.getMessage(), e);
            throw new BusinessException("MOMO_CONNECTION_ERROR", "Không thể kết nối đến cổng MoMo: " + e.getMessage(), HttpStatus.BAD_GATEWAY);
        }
    }

    private void syncOrderPaymentStatus(Payment payment) {
        if (entityManager == null || payment == null) {
            return;
        }
        List<PaymentOrderAllocation> allocations = (payment.getAllocations() != null && !payment.getAllocations().isEmpty())
                ? payment.getAllocations()
                : allocationRepository.findByPaymentId(payment.getId());

        if (allocations == null || allocations.isEmpty()) {
            return;
        }

        for (PaymentOrderAllocation alloc : allocations) {
            if (alloc.getOrderId() != null) {
                try {
                    entityManager.createNativeQuery(
                            "UPDATE smart_cafe_order_db.Orders " +
                            "SET payment_status = 'Paid', " +
                            "    status = CASE WHEN status = 'Pending_Payment' THEN 'Pending' ELSE status END, " +
                            "    updated_at = NOW() " +
                            "WHERE id = :orderId"
                    ).setParameter("orderId", alloc.getOrderId())
                     .executeUpdate();

                    BigDecimal allocAmount = alloc.getAllocatedAmount() != null ? alloc.getAllocatedAmount() : payment.getAmount();
                    String entryKey = "payment:" + payment.getId() + ":" + alloc.getOrderId();
                    entityManager.createNativeQuery(
                            "INSERT INTO smart_cafe_order_db.Order_Payment_Entries (entry_key, order_id, entry_type, amount) " +
                            "VALUES (:entryKey, :orderId, 'Payment', :amount) " +
                            "ON DUPLICATE KEY UPDATE amount = VALUES(amount)"
                    ).setParameter("entryKey", entryKey)
                     .setParameter("orderId", alloc.getOrderId())
                     .setParameter("amount", allocAmount)
                     .executeUpdate();

                    log.info("Directly synchronized order #{} payment_status to 'Paid'", alloc.getOrderId());
                } catch (Exception e) {
                    log.warn("Failed to directly sync order #{} payment_status: {}", alloc.getOrderId(), e.getMessage());
                }
            }
        }
    }

    private void publishPaymentSuccessEvent(Payment payment) {
        List<PaymentOrderAllocation> allocations = (payment.getAllocations() != null && !payment.getAllocations().isEmpty())
                ? payment.getAllocations()
                : allocationRepository.findByPaymentId(payment.getId());

        List<Long> orderIds = allocations != null
                ? allocations.stream().map(PaymentOrderAllocation::getOrderId).collect(Collectors.toList())
                : Collections.emptyList();

        List<PaymentSucceededEvent.AllocationDto> eventAllocations = allocations != null
                ? allocations.stream().map(a -> PaymentSucceededEvent.AllocationDto.builder()
                        .orderId(a.getOrderId())
                        .allocatedAmount(a.getAllocatedAmount() != null ? a.getAllocatedAmount() : payment.getAmount())
                        .build()).collect(Collectors.toList())
                : Collections.emptyList();

        PaymentSucceededEvent event = PaymentSucceededEvent.builder()
                .eventId(UUID.randomUUID().toString())
                .paymentId(payment.getId())
                .branchId(payment.getBranchId())
                .paymentMethod(payment.getPaymentMethod().name())
                .amount(payment.getAmount())
                .transactionId(payment.getTransactionId())
                .orderIds(orderIds)
                .allocations(eventAllocations)
                .paidAt(payment.getPaidAt())
                .build();

        outboxService.recordEvent("Payment", payment.getId().toString(), "PaymentSucceeded", event);

        // Với thanh toán Online qua cổng (VNPay/Momo), khách không qua quầy nhập tay khi thu tiền:
        // tự động phát hành hóa đơn đã yêu cầu (nếu khách bật xuất HĐ lúc checkout) hoặc phát hành hóa đơn bán lẻ "Khách lẻ".
        if (autoIssueRetailInvoice && invoiceService != null
                && (payment.getPaymentMethod() == PaymentMethod.VNPay || payment.getPaymentMethod() == PaymentMethod.Momo)) {
            for (Long oId : orderIds) {
                if (oId != null) {
                    try {
                        invoiceService.ensureIssuedForOrder(oId, payment.getCreatedBy());
                    } catch (Exception e) {
                        log.warn("Auto-issue invoice skipped/failed for online order #{}: {}", oId, e.getMessage());
                    }
                }
            }
        }
    }

    private void publishPaymentFailedEvent(Payment payment, String reason) {
        List<PaymentOrderAllocation> allocations = (payment.getAllocations() != null && !payment.getAllocations().isEmpty())
                ? payment.getAllocations()
                : allocationRepository.findByPaymentId(payment.getId());

        List<Long> orderIds = allocations != null
                ? allocations.stream().map(PaymentOrderAllocation::getOrderId).collect(Collectors.toList())
                : Collections.emptyList();

        List<PaymentFailedEvent.AllocationDto> eventAllocations = allocations != null
                ? allocations.stream().map(a -> PaymentFailedEvent.AllocationDto.builder()
                        .orderId(a.getOrderId())
                        .allocatedAmount(a.getAllocatedAmount() != null ? a.getAllocatedAmount() : payment.getAmount())
                        .build()).collect(Collectors.toList())
                : Collections.emptyList();

        PaymentFailedEvent event = PaymentFailedEvent.builder()
                .eventId(UUID.randomUUID().toString())
                .paymentId(payment.getId())
                .branchId(payment.getBranchId())
                .orderIds(orderIds)
                .allocations(eventAllocations)
                .reason(reason)
                .failedAt(LocalDateTime.now())
                .build();

        outboxService.recordEvent("Payment", payment.getId().toString(), "PaymentFailed", event);
    }

    private void saveGatewayLog(String paymentIdStr, GatewayProvider provider, GatewayDirection direction,
                                String eventKey, Boolean signatureValid, Integer httpStatus, Object payload) {
        try {
            if (eventKey != null && gatewayLogRepository.existsByProviderAndDirectionAndEventKey(provider, direction, eventKey)) {
                return;
            }
            Long paymentId = parsePaymentId(paymentIdStr);
            String jsonPayload = objectMapper != null ? objectMapper.writeValueAsString(payload) : null;
            if (jsonPayload == null) {
                jsonPayload = "{}";
            }

            PaymentGatewayLog logEntry = PaymentGatewayLog.builder()
                    .paymentId(paymentId)
                    .provider(provider)
                    .direction(direction)
                    .eventKey(eventKey)
                    .signatureValid(signatureValid)
                    .httpStatus(httpStatus)
                    .rawPayload(jsonPayload)
                    .processedAt(LocalDateTime.now())
                    .build();

            gatewayLogRepository.save(logEntry);
        } catch (Exception e) {
            log.error("Failed to save gateway log: {}", e.getMessage());
        }
    }

    private String normalizeGatewayTransactionId(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty() || "0".equals(trimmed)) {
            return null;
        }
        return trimmed;
    }

    private Long parsePaymentId(String ref) {
        if (ref == null || ref.isBlank()) {
            return null;
        }
        String idStr = ref.contains("_") ? ref.split("_")[0] : ref;
        try {
            return Long.parseLong(idStr);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private PaymentResponse mapToResponse(Payment payment, String paymentUrl) {
        List<Long> allocatedOrderIds = payment.getAllocations() != null
                ? payment.getAllocations().stream().map(PaymentOrderAllocation::getOrderId).collect(Collectors.toList())
                : Collections.emptyList();

        Long firstOrderId = !allocatedOrderIds.isEmpty() ? allocatedOrderIds.get(0) : null;

        return PaymentResponse.builder()
                .id(payment.getId())
                .orderId(firstOrderId)
                .tableSessionId(payment.getTableSessionId())
                .branchId(payment.getBranchId())
                .cashierShiftId(payment.getCashierShiftId())
                .paymentMethod(payment.getPaymentMethod())
                .amount(payment.getAmount())
                .refundedAmount(payment.getRefundedAmount())
                .cashReceived(payment.getCashReceived())
                .changeAmount(payment.getChangeAmount())
                .collectedBy(payment.getCollectedBy())
                .transactionId(payment.getTransactionId())
                .status(payment.getStatus())
                .paymentUrl(paymentUrl)
                .allocatedOrderIds(allocatedOrderIds)
                .expiresAt(payment.getExpiresAt())
                .paidAt(payment.getPaidAt())
                .createdAt(payment.getCreatedAt())
                .build();
    }
}
