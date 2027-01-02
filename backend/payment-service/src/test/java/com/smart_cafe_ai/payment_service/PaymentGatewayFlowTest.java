package com.smart_cafe_ai.payment_service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smart_cafe_ai.payment_service.client.OrderClient;
import com.smart_cafe_ai.payment_service.client.StoreClient;
import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import com.smart_cafe_ai.payment_service.dto.payment.CreatePaymentRequest;
import com.smart_cafe_ai.payment_service.dto.payment.PaymentResponse;
import com.smart_cafe_ai.payment_service.entity.Payment;
import com.smart_cafe_ai.payment_service.entity.PaymentGatewayLog;
import com.smart_cafe_ai.payment_service.entity.PaymentOrderAllocation;
import com.smart_cafe_ai.payment_service.enums.GatewayDirection;
import com.smart_cafe_ai.payment_service.enums.GatewayProvider;
import com.smart_cafe_ai.payment_service.enums.PaymentMethod;
import com.smart_cafe_ai.payment_service.enums.PaymentStatus;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import com.smart_cafe_ai.payment_service.repository.CashierShiftRepository;
import com.smart_cafe_ai.payment_service.repository.PaymentGatewayLogRepository;
import com.smart_cafe_ai.payment_service.repository.PaymentOrderAllocationRepository;
import com.smart_cafe_ai.payment_service.repository.PaymentRepository;
import com.smart_cafe_ai.payment_service.service.InvoiceService;
import com.smart_cafe_ai.payment_service.service.OutboxService;
import com.smart_cafe_ai.payment_service.service.impl.PaymentServiceImpl;
import com.smart_cafe_ai.payment_service.util.MomoUtil;
import com.smart_cafe_ai.payment_service.util.VnPayUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
public class PaymentGatewayFlowTest {

    @Mock
    private PaymentRepository paymentRepository;
    @Mock
    private PaymentOrderAllocationRepository allocationRepository;
    @Mock
    private PaymentGatewayLogRepository gatewayLogRepository;
    @Mock
    private CashierShiftRepository cashierShiftRepository;
    @Mock
    private InvoiceService invoiceService;
    @Mock
    private OutboxService outboxService;
    @Mock
    private OrderClient orderClient;
    @Mock
    private StoreClient storeClient;
    @Mock
    private RestTemplate restTemplate;

    private ObjectMapper objectMapper;

    @InjectMocks
    private PaymentServiceImpl paymentService;

    private static final String VNP_SECRET = "TESTVNPAYHASHSECRET1234567890ABCDEF";
    private static final String MOMO_PARTNER = "MOMO";
    private static final String MOMO_ACCESS = "F8BBA842ECF85";
    private static final String MOMO_SECRET = "K951B6PE1waDMi640xX08PD3vg6EkVlz";

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        ReflectionTestUtils.setField(paymentService, "objectMapper", objectMapper);
        ReflectionTestUtils.setField(paymentService, "vnpayUrl", "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html");
        ReflectionTestUtils.setField(paymentService, "vnpTmnCode", "TESTTMN1");
        ReflectionTestUtils.setField(paymentService, "vnpHashSecret", VNP_SECRET);
        ReflectionTestUtils.setField(paymentService, "vnpReturnUrl", "http://localhost:5173/payment/1/return");
        ReflectionTestUtils.setField(paymentService, "momoEndpoint", "https://test-payment.momo.vn/v2/gateway/api/create");
        ReflectionTestUtils.setField(paymentService, "momoPartnerCode", MOMO_PARTNER);
        ReflectionTestUtils.setField(paymentService, "momoAccessKey", MOMO_ACCESS);
        ReflectionTestUtils.setField(paymentService, "momoSecretKey", MOMO_SECRET);
        ReflectionTestUtils.setField(paymentService, "momoReturnUrl", "http://localhost:5173/payment/1/return");
        ReflectionTestUtils.setField(paymentService, "momoNotifyUrl", "http://localhost:8085/payments/momo/ipn");
    }

    @Test
    @DisplayName("VnPayUtil - bỏ qua tham số ngoài vnp_* và không sinh dấu & thừa khi giá trị cuối rỗng")
    void testVnPayValidateSignature_IgnoresExtraParamsAndEmptyLastParam() {
        Map<String, String> params = new HashMap<>();
        params.put("vnp_Amount", "5400000");
        params.put("vnp_ResponseCode", "00");
        params.put("vnp_TxnRef", "101_1700000000000");
        params.put("vnp_ZEmpty", "");

        String url = VnPayUtil.buildPaymentUrl("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html", params, VNP_SECRET);
        String query = url.substring(url.indexOf('?') + 1);
        assertFalse(query.contains("&&"));
        String hash = query.substring(query.indexOf("vnp_SecureHash=") + "vnp_SecureHash=".length());

        params.put("vnp_SecureHash", hash);
        params.put("paymentId", "101"); // extra non-vnp param should be ignored
        assertTrue(VnPayUtil.validateSignature(params, VNP_SECRET));
    }

    @Test
    @DisplayName("processVnPayReturn - khách hủy trên VNPay (code=24) cập nhật Cancelled và không lưu transactionId='0'")
    void testProcessVnPayReturn_CancelledDoesNotStoreZeroTransactionId() {
        Payment payment = Payment.builder()
                .id(201L)
                .amount(new BigDecimal("54000"))
                .status(PaymentStatus.Pending)
                .paymentMethod(PaymentMethod.VNPay)
                .allocations(new ArrayList<>(List.of(
                        PaymentOrderAllocation.builder().id(1L).orderId(88L).allocatedAmount(new BigDecimal("54000")).build()
                )))
                .build();
        when(paymentRepository.findById(201L)).thenReturn(Optional.of(payment));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));

        Map<String, String> params = new HashMap<>();
        params.put("vnp_Amount", "5400000");
        params.put("vnp_ResponseCode", "24");
        params.put("vnp_TransactionNo", "0");
        params.put("vnp_TxnRef", "201_1700000000001");
        String url = VnPayUtil.buildPaymentUrl("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html", params, VNP_SECRET);
        String hash = url.substring(url.indexOf("vnp_SecureHash=") + "vnp_SecureHash=".length());
        params.put("vnp_SecureHash", hash);

        PaymentResponse res = paymentService.processVnPayReturn(params);

        assertEquals(PaymentStatus.Cancelled, res.getStatus());
        assertNull(res.getTransactionId());
        verify(outboxService, times(1)).recordEvent(eq("Payment"), eq("201"), eq("PaymentFailed"), any());

        ArgumentCaptor<PaymentGatewayLog> logCaptor = ArgumentCaptor.forClass(PaymentGatewayLog.class);
        verify(gatewayLogRepository).save(logCaptor.capture());
        assertEquals(201L, logCaptor.getValue().getPaymentId());
    }

    @Test
    @DisplayName("processMomoReturn - hủy giao dịch (resultCode=1006, transId=0) đặt Cancelled, transactionId=null và bỏ qua log trùng")
    void testProcessMomoReturn_CancelledAndDuplicateLogSkipped() {
        Payment payment = Payment.builder()
                .id(301L)
                .amount(new BigDecimal("60000"))
                .status(PaymentStatus.Pending)
                .paymentMethod(PaymentMethod.Momo)
                .allocations(new ArrayList<>(List.of(
                        PaymentOrderAllocation.builder().id(2L).orderId(99L).allocatedAmount(new BigDecimal("60000")).build()
                )))
                .build();
        when(paymentRepository.findById(301L)).thenReturn(Optional.of(payment));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));
        when(gatewayLogRepository.existsByProviderAndDirectionAndEventKey(
                GatewayProvider.Momo, GatewayDirection.Callback, "301_1700000000002_0"))
                .thenReturn(false)
                .thenReturn(true);

        Map<String, String> params = new HashMap<>();
        params.put("partnerCode", MOMO_PARTNER);
        params.put("orderId", "301_1700000000002");
        params.put("requestId", "301_1700000000002");
        params.put("amount", "60000");
        params.put("orderInfo", "Thanh toan don hang #301");
        params.put("orderType", "momo_wallet");
        params.put("transId", "0");
        params.put("resultCode", "1006");
        params.put("message", "Giao dịch bị từ chối bởi người dùng.");
        params.put("payType", "qr");
        params.put("responseTime", "1798863828585");
        params.put("extraData", "");

        String raw = "accessKey=" + MOMO_ACCESS
                + "&amount=60000&extraData=&message=Giao dịch bị từ chối bởi người dùng."
                + "&orderId=301_1700000000002&orderInfo=Thanh toan don hang #301&orderType=momo_wallet"
                + "&partnerCode=" + MOMO_PARTNER + "&payType=qr&requestId=301_1700000000002"
                + "&responseTime=1798863828585&resultCode=1006&transId=0";
        params.put("signature", MomoUtil.hmacSHA256(MOMO_SECRET, raw));

        PaymentResponse first = paymentService.processMomoReturn(params);
        PaymentResponse second = paymentService.processMomoReturn(params);

        assertEquals(PaymentStatus.Cancelled, first.getStatus());
        assertNull(first.getTransactionId());
        assertEquals(PaymentStatus.Cancelled, second.getStatus());
        verify(gatewayLogRepository, times(1)).save(any(PaymentGatewayLog.class));
    }

    @Test
    @DisplayName("createPayment - idempotent replay cho VNPay Pending vẫn trả paymentUrl hợp lệ")
    void testCreatePayment_IdempotentReplayReturnsPaymentUrl() {
        Payment existing = Payment.builder()
                .id(401L)
                .branchId(1)
                .idempotencyKey("idem-key-401")
                .paymentMethod(PaymentMethod.VNPay)
                .amount(new BigDecimal("45000"))
                .status(PaymentStatus.Pending)
                .allocations(new ArrayList<>(List.of(
                        PaymentOrderAllocation.builder().id(3L).orderId(77L).allocatedAmount(new BigDecimal("45000")).build()
                )))
                .build();
        when(paymentRepository.findByIdempotencyKey("idem-key-401")).thenReturn(Optional.of(existing));

        CreatePaymentRequest req = CreatePaymentRequest.builder()
                .orderId(77L)
                .paymentMethod(PaymentMethod.VNPay)
                .idempotencyKey("idem-key-401")
                .returnUrl("http://localhost:5173/payment/77/return")
                .build();

        PaymentResponse response = paymentService.createPayment(req, "cust-1", "0:0:0:0:0:0:0:1");

        assertNotNull(response.getPaymentUrl());
        assertTrue(response.getPaymentUrl().startsWith("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?"));
        assertTrue(response.getPaymentUrl().contains("vnp_IpAddr=127.0.0.1"));
        verify(paymentRepository, never()).save(any());
    }

    @Test
    @DisplayName("createPayment MoMo - HTTP 400 từ MoMo trả BusinessException MOMO_ERROR kèm mã lỗi thật")
    void testCreatePayment_MomoHttp400ReturnsMomoError() {
        OrderDto orderDto = OrderDto.builder().id(12L).branchId(1).totalAmount(new BigDecimal("54000")).build();
        when(orderClient.getOrderById(12L)).thenReturn(ApiResponse.success(orderDto));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> {
            Payment p = inv.getArgument(0);
            if (p.getId() == null) p.setId(501L);
            return p;
        });
        String body = "{\"resultCode\":11007,\"message\":\"Invalid signature. Check raw signature before signed.\"}";
        when(restTemplate.postForEntity(anyString(), any(), any()))
                .thenThrow(HttpClientErrorException.create(
                        HttpStatus.BAD_REQUEST, "Bad Request", HttpHeaders.EMPTY,
                        body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8));

        CreatePaymentRequest req = CreatePaymentRequest.builder()
                .orderId(12L)
                .paymentMethod(PaymentMethod.Momo)
                .returnUrl("http://localhost:5173/payment/12/return")
                .build();

        BusinessException ex = assertThrows(BusinessException.class,
                () -> paymentService.createPayment(req, "cust-1", "127.0.0.1"));
        assertEquals("MOMO_ERROR", ex.getErrorCode());
        assertTrue(ex.getMessage().contains("11007"));
    }

    @Test
    @DisplayName("createPayment - không fallback số tiền giả khi Order Service không phản hồi")
    void testCreatePayment_OrderClientFailureThrowsBadGateway() {
        when(orderClient.getOrderById(99L)).thenThrow(new RuntimeException("Connection refused"));

        CreatePaymentRequest req = CreatePaymentRequest.builder()
                .orderId(99L)
                .paymentMethod(PaymentMethod.VNPay)
                .build();

        BusinessException ex = assertThrows(BusinessException.class,
                () -> paymentService.createPayment(req, "cust-1", "127.0.0.1"));
        assertEquals("ORDER_SERVICE_UNAVAILABLE", ex.getErrorCode());
        assertEquals(HttpStatus.BAD_GATEWAY, ex.getStatus());
        verify(paymentRepository, never()).save(any());
    }
}
