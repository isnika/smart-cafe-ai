package com.smart_cafe_ai.payment_service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smart_cafe_ai.payment_service.client.EngagementClient;
import com.smart_cafe_ai.payment_service.client.OrderClient;
import com.smart_cafe_ai.payment_service.client.StoreClient;
import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.client.BranchDto;
import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import com.smart_cafe_ai.payment_service.dto.client.TableSessionDto;
import com.smart_cafe_ai.payment_service.dto.invoice_request.InvoiceRequestDtos.*;
import com.smart_cafe_ai.payment_service.entity.*;
import com.smart_cafe_ai.payment_service.enums.*;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderRegistry;
import com.smart_cafe_ai.payment_service.provider.impl.ExternalInvoiceProviders;
import com.smart_cafe_ai.payment_service.provider.impl.MockInvoiceProvider;
import com.smart_cafe_ai.payment_service.repository.*;
import com.smart_cafe_ai.payment_service.security.BranchAccessResolver;
import com.smart_cafe_ai.payment_service.security.JwtService;
import com.smart_cafe_ai.payment_service.service.InvoiceNotificationHelper;
import com.smart_cafe_ai.payment_service.service.OutboxService;
import com.smart_cafe_ai.payment_service.service.impl.InvoiceRequestServiceImpl;
import com.smart_cafe_ai.payment_service.service.impl.InvoiceServiceImpl;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
public class InvoiceRequestServiceImplTest {

    @Mock private InvoiceRequestRepository requestRepository;
    @Mock private InvoiceStatusHistoryRepository historyRepository;
    @Mock private InvoiceProviderConfigRepository providerConfigRepository;
    @Mock private InvoiceRepository invoiceRepository;
    @Mock private InvoiceOrderRepository invoiceOrderRepository;
    @Mock private InvoiceItemRepository invoiceItemRepository;
    @Mock private PaymentRepository paymentRepository;
    @Mock private OrderClient orderClient;
    @Mock private StoreClient storeClient;
    @Mock private EngagementClient engagementClient;
    @Mock private OutboxService outboxService;
    @Mock private JwtService jwtService;

    private MockInvoiceProvider mockProvider;
    private InvoiceProviderConfig activeConfig;
    private BranchAccessResolver branchAccessResolver;
    private InvoiceServiceImpl invoiceService;
    private InvoiceRequestServiceImpl requestService;

    private final Map<Long, InvoiceRequest> reqStore = new ConcurrentHashMap<>();
    private final Map<Long, Invoice> invStore = new ConcurrentHashMap<>();
    private final List<InvoiceOrder> invOrders = Collections.synchronizedList(new ArrayList<>());
    private final Map<Long, Payment> payStore = new ConcurrentHashMap<>();
    private final AtomicLong reqSeq = new AtomicLong(1);
    private final AtomicLong invSeq = new AtomicLong(100);
    private final AtomicLong histSeq = new AtomicLong(1);

    @BeforeEach
    void setUp() {
        reqStore.clear();
        invStore.clear();
        invOrders.clear();
        payStore.clear();

        mockProvider = new MockInvoiceProvider();
        activeConfig = InvoiceProviderConfig.builder()
                .id(1L)
                .providerCode(MockInvoiceProvider.CODE)
                .providerName("Mock Provider")
                .enabled(true)
                .isActiveDefault(true)
                .sellerName("CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM")
                .sellerTaxCode("0318889999")
                .sellerAddress("68 Nguyễn Huệ, Quận 1, TP. HCM")
                .sellerPhone("02838221199")
                .invoiceSymbol("1C26TAA")
                .templateCode("1/001")
                .defaultFoodVatRate(new BigDecimal("8.00"))
                .defaultServiceVatRate(new BigDecimal("8.00"))
                .mockMode(MockProviderMode.SUCCESS)
                .timeoutMs(10000)
                .build();

        when(providerConfigRepository.findAllByOrderByIdAsc()).thenReturn(List.of(activeConfig));
        when(providerConfigRepository.findFirstByIsActiveDefaultTrueAndEnabledTrue()).thenReturn(Optional.of(activeConfig));
        when(providerConfigRepository.findByProviderCode(MockInvoiceProvider.CODE)).thenReturn(Optional.of(activeConfig));

        InvoiceProviderRegistry registry = new InvoiceProviderRegistry(
                List.of(
                        mockProvider,
                        new ExternalInvoiceProviders.MisaMeInvoiceProvider(mockProvider),
                        new ExternalInvoiceProviders.ViettelSInvoiceProvider(mockProvider),
                        new ExternalInvoiceProviders.VnptInvoiceProvider(mockProvider)
                ),
                providerConfigRepository
        );

        branchAccessResolver = new BranchAccessResolver(jwtService, storeClient, orderClient);
        invoiceService = new InvoiceServiceImpl(
                invoiceRepository, invoiceOrderRepository, invoiceItemRepository, paymentRepository, orderClient, outboxService
        );
        invoiceService.setOptionalCollaborators(requestRepository, historyRepository, branchAccessResolver, registry);

        InvoiceNotificationHelper notificationHelper = new InvoiceNotificationHelper(outboxService, engagementClient);
        requestService = new InvoiceRequestServiceImpl(
                requestRepository,
                historyRepository,
                providerConfigRepository,
                invoiceRepository,
                invoiceOrderRepository,
                invoiceItemRepository,
                paymentRepository,
                orderClient,
                storeClient,
                branchAccessResolver,
                registry,
                notificationHelper,
                invoiceService,
                new ObjectMapper().findAndRegisterModules()
        );

        // In-memory repository stubs
        when(paymentRepository.findById(anyLong())).thenAnswer(i -> Optional.ofNullable(payStore.get(i.getArgument(0))));
        when(paymentRepository.findByOrderId(anyLong())).thenAnswer(i -> {
            Long oid = i.getArgument(0);
            return payStore.values().stream()
                    .filter(p -> p.getAllocations().stream().anyMatch(a -> oid.equals(a.getOrderId())))
                    .toList();
        });
        when(paymentRepository.findByOrderIdAndStatus(anyLong(), any())).thenAnswer(i -> {
            Long oid = i.getArgument(0);
            PaymentStatus st = i.getArgument(1);
            return payStore.values().stream()
                    .filter(p -> p.getStatus() == st && p.getAllocations().stream().anyMatch(a -> oid.equals(a.getOrderId())))
                    .toList();
        });

        when(requestRepository.saveAndFlush(any(InvoiceRequest.class))).thenAnswer(i -> saveReq(i.getArgument(0)));
        when(requestRepository.save(any(InvoiceRequest.class))).thenAnswer(i -> saveReq(i.getArgument(0)));
        when(requestRepository.findById(anyLong())).thenAnswer(i -> Optional.ofNullable(reqStore.get(i.getArgument(0))));
        when(requestRepository.findByActivePaymentLock(anyLong())).thenAnswer(i -> {
            Long pid = i.getArgument(0);
            return reqStore.values().stream().filter(r -> pid.equals(r.getActivePaymentLock())).findFirst();
        });
        when(requestRepository.findByPaymentIdOrderByIdDesc(anyLong())).thenAnswer(i -> {
            Long pid = i.getArgument(0);
            return reqStore.values().stream()
                    .filter(r -> pid.equals(r.getPaymentId()))
                    .sorted(Comparator.comparing(InvoiceRequest::getId).reversed())
                    .toList();
        });
        when(historyRepository.save(any(InvoiceStatusHistory.class))).thenAnswer(i -> {
            InvoiceStatusHistory h = i.getArgument(0);
            if (h.getId() == null) h.setId(histSeq.getAndIncrement());
            if (h.getCreatedAt() == null) h.setCreatedAt(LocalDateTime.now());
            return h;
        });
        when(historyRepository.findByInvoiceRequestIdOrderByCreatedAtAscIdAsc(anyLong())).thenAnswer(i -> {
            Long rid = i.getArgument(0);
            InvoiceRequest r = reqStore.get(rid);
            return r != null ? new ArrayList<>(r.getHistories()) : List.of();
        });

        when(invoiceRepository.saveAndFlush(any(Invoice.class))).thenAnswer(i -> saveInv(i.getArgument(0)));
        when(invoiceRepository.save(any(Invoice.class))).thenAnswer(i -> saveInv(i.getArgument(0)));
        when(invoiceRepository.findById(anyLong())).thenAnswer(i -> Optional.ofNullable(invStore.get(i.getArgument(0))));
        when(invoiceRepository.findFirstByInvoiceRequestIdOrderByIdDesc(anyLong())).thenAnswer(i -> {
            Long rid = i.getArgument(0);
            return invStore.values().stream()
                    .filter(inv -> rid.equals(inv.getInvoiceRequestId()))
                    .max(Comparator.comparing(Invoice::getId));
        });
        when(invoiceRepository.findByProviderReference(anyString())).thenAnswer(i -> {
            String ref = i.getArgument(0);
            return invStore.values().stream().filter(inv -> ref.equals(inv.getProviderReference())).findFirst();
        });
        when(invoiceRepository.findByPaymentIdOrderByIdDesc(anyLong())).thenAnswer(i -> {
            Long pid = i.getArgument(0);
            return invStore.values().stream()
                    .filter(inv -> pid.equals(inv.getPaymentId()))
                    .sorted(Comparator.comparing(Invoice::getId).reversed())
                    .toList();
        });
        when(invoiceOrderRepository.save(any(InvoiceOrder.class))).thenAnswer(i -> {
            InvoiceOrder io = i.getArgument(0);
            if (!invOrders.contains(io)) invOrders.add(io);
            return io;
        });
        when(invoiceOrderRepository.findByOrderIdAndIsActiveTrue(anyLong())).thenAnswer(i -> {
            Long oid = i.getArgument(0);
            return invOrders.stream().filter(io -> oid.equals(io.getOrderId()) && Boolean.TRUE.equals(io.getIsActive())).findFirst();
        });
        when(invoiceItemRepository.save(any(InvoiceItem.class))).thenAnswer(i -> i.getArgument(0));
        when(invoiceItemRepository.findByInvoiceIdOrderByLineNoAsc(anyLong())).thenAnswer(i -> {
            Invoice inv = invStore.get(i.<Long>getArgument(0));
            return inv != null ? inv.getItems() : List.of();
        });

        when(storeClient.getBranchById(anyInt())).thenAnswer(i -> ApiResponse.success(
                BranchDto.builder().id(i.getArgument(0)).name("Smart Café Chi nhánh #" + i.getArgument(0)).address("68 Nguyễn Huệ").build()
        ));
        when(engagementClient.sendInvoiceEmail(any())).thenReturn(ApiResponse.success(Map.of("status", "SENT")));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private InvoiceRequest saveReq(InvoiceRequest r) {
        r.syncActivePaymentLock();
        if (r.getId() == null) r.setId(reqSeq.getAndIncrement());
        if (r.getVersion() == null) r.setVersion(0L);
        reqStore.put(r.getId(), r);
        return r;
    }

    private Invoice saveInv(Invoice inv) {
        inv.syncActiveOriginalLock();
        if (inv.getId() == null) inv.setId(invSeq.getAndIncrement());
        invStore.put(inv.getId(), inv);
        return inv;
    }

    private void authenticateAs(String userId, String role, Integer branchId) {
        String token = "tok_" + userId + "_" + branchId;
        when(jwtService.extractBranchId(token)).thenReturn(branchId);
        List<SimpleGrantedAuthority> auths = List.of(
                new SimpleGrantedAuthority("ROLE_" + role),
                new SimpleGrantedAuthority(role)
        );
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(userId, token, auths)
        );
    }

    private Payment registerPayment(Long id, Integer branchId, PaymentStatus status, BigDecimal amount, String createdBy, Long sessionId, Long... orderIds) {
        Payment p = Payment.builder()
                .id(id)
                .branchId(branchId)
                .tableSessionId(sessionId)
                .paymentMethod(PaymentMethod.VNPay)
                .amount(amount)
                .refundedAmount(BigDecimal.ZERO)
                .status(status)
                .paidAt(status == PaymentStatus.Success ? LocalDateTime.now() : null)
                .createdBy(createdBy)
                .allocations(new ArrayList<>())
                .build();
        for (Long oid : orderIds) {
            p.getAllocations().add(PaymentOrderAllocation.builder()
                    .payment(p).orderId(oid).allocatedAmount(amount.divide(BigDecimal.valueOf(orderIds.length))).build());
        }
        payStore.put(id, p);
        return p;
    }

    private SubmitInvoiceRequestDto validSubmitDto(Long paymentId) {
        return SubmitInvoiceRequestDto.builder()
                .paymentId(paymentId)
                .companyName("CÔNG TY CỔ PHẦN CÔNG NGHỆ SAO VIỆT")
                .taxCode("0312345678")
                .companyAddress("123 Lê Lợi, Phường Bến Thành, Quận 1, TP. HCM")
                .buyerName("Nguyễn Văn Mua")
                .email("ketoan@saoviet.vn")
                .phone("0909123456")
                .build();
    }

    @Test
    @DisplayName("1. Giao dịch chưa thanh toán yêu cầu xuất hóa đơn -> chặn 409 PAYMENT_NOT_COMPLETED")
    void unpaidPaymentCannotRequestInvoice() {
        registerPayment(10L, 1, PaymentStatus.Pending, new BigDecimal("108000"), "cust_1", null, 501L);
        authenticateAs("cust_1", "CUSTOMER", null);

        BusinessException ex = assertThrows(BusinessException.class, () ->
                requestService.submitRequest(validSubmitDto(10L), null));
        assertEquals("PAYMENT_NOT_COMPLETED", ex.getErrorCode());
    }

    @Test
    @DisplayName("2. Khách gửi yêu cầu trùng, bổ sung thông tin, hủy yêu cầu và Thu ngân xác nhận phát hành PDF/XML mô phỏng")
    void fullCustomerAndCashierLifecycle_NeedInfo_Supplement_Issue_PdfXml() {
        registerPayment(11L, 1, PaymentStatus.Success, new BigDecimal("108000"), "cust_1", null, 502L);
        when(orderClient.getOrderById(502L)).thenReturn(ApiResponse.success(OrderDto.builder()
                .id(502L).orderCode("SC000502").userId("cust_1").branchId(1)
                .totalAmount(new BigDecimal("108000"))
                .items(List.of(OrderDto.OrderItemDto.builder()
                        .productId(1).itemName("Cà phê Arabica").quantity(2)
                        .unitPrice(new BigDecimal("54000")).totalPrice(new BigDecimal("108000"))
                        .vatRate(new BigDecimal("8.00")).build()))
                .build()));

        authenticateAs("cust_1", "CUSTOMER", null);
        InvoiceRequestResponse created = requestService.submitRequest(validSubmitDto(11L), null);
        assertEquals(InvoiceRequestStatus.PENDING, created.getStatus());
        assertEquals(new BigDecimal("100000"), created.getSubtotalAmount());
        assertEquals(new BigDecimal("8000"), created.getTaxAmount());
        assertEquals(new BigDecimal("108000"), created.getTotalAmount());

        // Chống gửi trùng khi đang PENDING
        BusinessException dup = assertThrows(BusinessException.class, () ->
                requestService.submitRequest(validSubmitDto(11L), null));
        assertEquals("INVOICE_REQUEST_ALREADY_EXISTS", dup.getErrorCode());

        // Thu ngân chi nhánh 1 yêu cầu bổ sung thông tin (bắt buộc nhập lý do)
        authenticateAs("cashier_q1", "CASHIER", 1);
        InvoiceRequestResponse needInfo = requestService.requestAdditionalInformation(
                created.getId(), ReasonActionDto.builder().reason("Sai địa chỉ trên giấy phép ĐKKD").build()
        );
        assertEquals(InvoiceRequestStatus.NEED_INFORMATION, needInfo.getStatus());
        assertEquals("Sai địa chỉ trên giấy phép ĐKKD", needInfo.getInformationRequiredReason());

        // Khách hàng bổ sung thông tin -> quay lại PENDING
        authenticateAs("cust_1", "CUSTOMER", null);
        InvoiceRequestResponse supplemented = requestService.supplementRequest(
                created.getId(),
                SupplementInvoiceRequestDto.builder()
                        .companyName("CÔNG TY CỔ PHẦN CÔNG NGHỆ SAO VIỆT")
                        .taxCode("0312345678")
                        .companyAddress("456 Nguyễn Thị Minh Khai, Quận 3, TP. HCM")
                        .buyerName("Nguyễn Văn Mua")
                        .email("ketoan@saoviet.vn")
                        .build(),
                null,
                null
        );
        assertEquals(InvoiceRequestStatus.PENDING, supplemented.getStatus());

        // Thu ngân chi nhánh 1 xác nhận xử lý phát hành -> ISSUED
        authenticateAs("cashier_q1", "CASHIER", 1);
        InvoiceRequestResponse issued = requestService.processAndIssue(created.getId(), new ProcessInvoiceRequestDto());
        assertEquals(InvoiceRequestStatus.ISSUED, issued.getStatus());
        assertEquals(InvoiceEmailStatus.SENT, issued.getEmailStatus());
        assertNotNull(issued.getInvoice());
        assertNotNull(issued.getInvoice().getInvoiceNumber());

        // Khách hàng tải PDF & XML (có đóng dấu HÓA ĐƠN MÔ PHỎNG – KHÔNG CÓ GIÁ TRỊ PHÁP LÝ)
        authenticateAs("cust_1", "CUSTOMER", null);
        byte[] pdf = invoiceService.generateInvoicePdfSecured(issued.getInvoice().getId(), null, null, null);
        assertTrue(pdf.length > 500);
        byte[] xml = invoiceService.generateInvoiceXmlSecured(issued.getInvoice().getId(), null, null, null);
        String xmlText = new String(xml, StandardCharsets.UTF_8);
        assertTrue(xmlText.contains("HDonMoPhong"));
        assertTrue(xmlText.contains("0312345678"));
    }

    @Test
    @DisplayName("3. Phân quyền chi nhánh & tách biệt nhiệm vụ: Thu ngân CN2, Manager, Admin, Khách lạ bị chặn 403")
    void branchIsolationAndRoleSeparation() {
        registerPayment(12L, 1, PaymentStatus.Success, new BigDecimal("54000"), "cust_1", null, 503L);
        authenticateAs("cust_1", "CUSTOMER", null);
        InvoiceRequestResponse created = requestService.submitRequest(validSubmitDto(12L), null);

        // Thu ngân chi nhánh 2 cố xử lý yêu cầu chi nhánh 1 -> 403 FORBIDDEN_BRANCH
        authenticateAs("cashier_bt", "CASHIER", 2);
        BusinessException crossBranch = assertThrows(BusinessException.class, () ->
                requestService.processAndIssue(created.getId(), null));
        assertEquals("FORBIDDEN_BRANCH", crossBranch.getErrorCode());
        assertEquals(HttpStatus.FORBIDDEN, crossBranch.getStatus());

        // Manager chi nhánh 1 xem được nhưng KHÔNG được trực tiếp phát hành -> 403 FORBIDDEN
        authenticateAs("manager_q1", "MANAGER", 1);
        assertNotNull(requestService.getRequestById(created.getId(), null, null));
        assertThrows(BusinessException.class, () -> requestService.processAndIssue(created.getId(), null));

        // Manager chi nhánh 2 KHÔNG xem được dữ liệu chi nhánh 1 -> 403 FORBIDDEN_BRANCH
        authenticateAs("manager_bt", "MANAGER", 2);
        assertThrows(BusinessException.class, () -> requestService.getRequestById(created.getId(), null, null));

        // Admin xem được toàn hệ thống nhưng KHÔNG trực tiếp phát hành thay thu ngân -> 403 FORBIDDEN
        authenticateAs("admin_1", "ADMIN", null);
        assertNotNull(requestService.getRequestById(created.getId(), null, null));
        assertThrows(BusinessException.class, () -> requestService.processAndIssue(created.getId(), null));

        // Khách hàng khác (cust_2) cố truy cập yêu cầu của cust_1 -> 403 FORBIDDEN
        authenticateAs("cust_2", "CUSTOMER", null);
        assertThrows(BusinessException.class, () -> requestService.getRequestById(created.getId(), null, null));
    }

    @Test
    @DisplayName("4. Hai thu ngân đồng thời xử lý cùng yêu cầu (stale version) -> 409 VERSION_CONFLICT")
    void concurrentCashierProcessing_OptimisticVersionConflict() {
        registerPayment(13L, 1, PaymentStatus.Success, new BigDecimal("54000"), "cust_1", null, 504L);
        authenticateAs("cust_1", "CUSTOMER", null);
        InvoiceRequestResponse created = requestService.submitRequest(validSubmitDto(13L), null);

        reqStore.get(created.getId()).setVersion(2L);
        authenticateAs("cashier_q1", "CASHIER", 1);
        BusinessException ex = assertThrows(BusinessException.class, () ->
                requestService.processAndIssue(created.getId(), ProcessInvoiceRequestDto.builder().version(0L).build()));
        assertEquals("VERSION_CONFLICT", ex.getErrorCode());
    }

    @Test
    @DisplayName("5. Khách đặt món QR không tài khoản: chặn nếu chỉ biết paymentId, cho phép với X-Table-Session-Code và X-Invoice-Access-Token")
    void qrGuestWithoutAccount_SecureSessionAndTokenVerification() {
        registerPayment(14L, 1, PaymentStatus.Success, new BigDecimal("218000"), null, 99L, 601L, 602L);
        when(storeClient.getTableSessionByCode("SESS-SECRET-QR99")).thenReturn(
                ApiResponse.success(TableSessionDto.builder().id(99L).branchId(1).sessionCode("SESS-SECRET-QR99").build())
        );
        // Table Session gồm 2 đơn hàng với 2 mức thuế suất khác nhau (8% đồ uống, 10% sản phẩm đóng gói)
        when(orderClient.getOrderById(601L)).thenReturn(ApiResponse.success(OrderDto.builder()
                .id(601L).orderCode("SC-QR-01").branchId(1).tableSessionId(99L).totalAmount(new BigDecimal("108000"))
                .items(List.of(OrderDto.OrderItemDto.builder().productId(10).itemName("Trà đào cam sả").quantity(2)
                        .unitPrice(new BigDecimal("54000")).totalPrice(new BigDecimal("108000")).vatRate(new BigDecimal("8.00")).build()))
                .build()));
        when(orderClient.getOrderById(602L)).thenReturn(ApiResponse.success(OrderDto.builder()
                .id(602L).orderCode("SC-QR-02").branchId(1).tableSessionId(99L).totalAmount(new BigDecimal("110000"))
                .items(List.of(OrderDto.OrderItemDto.builder().productId(20).itemName("Hạt cà phê rang xay 500g").quantity(1)
                        .unitPrice(new BigDecimal("110000")).totalPrice(new BigDecimal("110000")).vatRate(new BigDecimal("10.00")).build()))
                .build()));

        // Không có tài khoản, chỉ đoán paymentId = 14 -> 401 UNAUTHORIZED
        SecurityContextHolder.clearContext();
        assertThrows(BusinessException.class, () -> requestService.submitRequest(validSubmitDto(14L), null));

        // Có X-Table-Session-Code hợp lệ -> tạo thành công, gộp đúng cả 2 Order với thuế 8% (8.000) + 10% (10.000) = 18.000
        InvoiceRequestResponse qrReq = requestService.submitRequest(validSubmitDto(14L), "SESS-SECRET-QR99");
        assertEquals(InvoiceRequestStatus.PENDING, qrReq.getStatus());
        assertNotNull(qrReq.getGuestAccessToken());
        assertEquals(2, qrReq.getOrderIds().size());
        assertEquals(new BigDecimal("200000"), qrReq.getSubtotalAmount());
        assertEquals(new BigDecimal("18000"), qrReq.getTaxAmount());
        assertEquals(new BigDecimal("218000"), qrReq.getTotalAmount());

        // Sau khi bàn đóng phiên (không còn gửi X-Table-Session-Code), khách dùng X-Invoice-Access-Token vẫn xem được, người lạ bị chặn
        assertThrows(BusinessException.class, () -> requestService.getRequestById(qrReq.getId(), null, "wrong-token"));
        InvoiceRequestResponse tracked = requestService.getRequestById(qrReq.getId(), null, qrReq.getGuestAccessToken());
        assertEquals(qrReq.getRequestCode(), tracked.getRequestCode());
    }

    @Test
    @DisplayName("6. Nhà cung cấp timeout nhưng ĐÃ phát hành hóa đơn -> Retry đối soát thành công, KHÔNG phát hành trùng")
    void providerTimeoutAlreadyIssued_RetryReconcilesWithoutDuplicate() {
        registerPayment(15L, 1, PaymentStatus.Success, new BigDecimal("108000"), "cust_1", null, 701L);
        authenticateAs("cust_1", "CUSTOMER", null);
        SubmitInvoiceRequestDto dto = validSubmitDto(15L);
        dto.setNote("[SIM_TIMEOUT_ISSUED]");
        InvoiceRequestResponse created = requestService.submitRequest(dto, null);

        // Lần 1: Nhà cung cấp đã cấp số bên trong nhưng timeout kết nối -> trạng thái chuyển sang FAILED
        authenticateAs("cashier_q1", "CASHIER", 1);
        InvoiceRequestResponse firstAttempt = requestService.processAndIssue(created.getId(), null);
        assertEquals(InvoiceRequestStatus.FAILED, firstAttempt.getStatus());
        assertTrue(firstAttempt.getFailureReason().contains("TIMEOUT_ALREADY_ISSUED"));

        // Lần 2: Thu ngân bấm Retry -> hệ thống đối soát bằng providerAttemptRef, nhận về đúng số HĐ cũ mà không cấp số mới
        InvoiceRequestResponse retried = requestService.retryFailedIssue(
                created.getId(),
                ProcessInvoiceRequestDto.builder().note("Đối soát sau timeout").build()
        );
        assertEquals(InvoiceRequestStatus.ISSUED, retried.getStatus());
        assertNotNull(retried.getInvoice());
        assertEquals("0001001", retried.getInvoice().getInvoiceNumber());
        assertTrue(retried.getHistories().stream().anyMatch(h -> "RECONCILED_AND_ISSUED".equals(h.getAction())));
    }

    @Test
    @DisplayName("7. Gửi email thất bại KHÔNG đổi trạng thái ISSUED; Gửi lại email thành công không gọi lại Provider")
    void emailFailureDoesNotAffectIssuedInvoice_AndResendWorks() {
        registerPayment(16L, 1, PaymentStatus.Success, new BigDecimal("108000"), "cust_1", null, 702L);
        authenticateAs("cust_1", "CUSTOMER", null);
        SubmitInvoiceRequestDto dto = validSubmitDto(16L);
        dto.setNote("[SIM_EMAIL_FAIL]");
        InvoiceRequestResponse created = requestService.submitRequest(dto, null);

        authenticateAs("cashier_q1", "CASHIER", 1);
        InvoiceRequestResponse issued = requestService.processAndIssue(created.getId(), null);
        assertEquals(InvoiceRequestStatus.ISSUED, issued.getStatus());
        assertEquals(InvoiceEmailStatus.FAILED, issued.getEmailStatus());
        String originalInvoiceNumber = issued.getInvoice().getInvoiceNumber();

        // Thu ngân bấm Gửi lại email -> emailStatus lên SENT, số hóa đơn giữ nguyên tuyệt đối
        InvoiceRequestResponse resent = requestService.resendInvoiceEmail(created.getId());
        assertEquals(InvoiceRequestStatus.ISSUED, resent.getStatus());
        assertEquals(InvoiceEmailStatus.SENT, resent.getEmailStatus());
        assertEquals(originalInvoiceNumber, resent.getInvoice().getInvoiceNumber());
    }

    @Test
    @DisplayName("8. Giao dịch đã có hóa đơn bán lẻ trước khi gửi yêu cầu -> lập hóa đơn THAY THẾ (REPLACEMENT), và Hoàn tiền sau phát hành -> lập HĐ ĐIỀU CHỈNH (ADJUSTMENT)")
    void preExistingRetailInvoiceReplaced_AndPostRefundAdjusted() {
        Payment payment = registerPayment(17L, 1, PaymentStatus.Success, new BigDecimal("108000"), "cust_1", null, 703L);
        when(orderClient.getOrderById(703L)).thenReturn(ApiResponse.success(OrderDto.builder()
                .id(703L).orderCode("SC000703").userId("cust_1").branchId(1).totalAmount(new BigDecimal("108000")).paymentStatus("Paid").build()));

        // Giả sử trước đó quầy đã lập hóa đơn bán lẻ "Khách lẻ"
        authenticateAs("cashier_q1", "CASHIER", 1);
        var retail = invoiceService.ensureIssuedForOrder(703L, "cashier_q1");
        assertEquals(InvoiceStatus.Issued, retail.getStatus());

        // Khách gửi yêu cầu xuất hóa đơn VAT cho công ty -> hệ thống cho phép và thực hiện THAY THẾ (Replace)
        authenticateAs("cust_1", "CUSTOMER", null);
        InvoiceRequestResponse req = requestService.submitRequest(validSubmitDto(17L), null);

        authenticateAs("cashier_q1", "CASHIER", 1);
        InvoiceRequestResponse issued = requestService.processAndIssue(req.getId(), null);
        assertEquals(InvoiceRequestStatus.ISSUED, issued.getStatus());
        assertEquals(InvoiceType.REPLACEMENT, issued.getInvoice().getInvoiceType());
        assertEquals(InvoiceRelationType.Replace, issued.getInvoice().getRelationType());
        assertEquals(retail.getId(), issued.getInvoice().getRelatedInvoiceId());
        assertEquals(InvoiceStatus.Replaced, invStore.get(retail.getId()).getStatus());

        // Sau đó phát sinh hoàn tiền một phần 54.000đ -> lập hóa đơn ĐIỀU CHỈNH (ADJUSTMENT)
        payment.setRefundedAmount(new BigDecimal("54000"));
        Refund refund = Refund.builder()
                .id(900L).paymentId(17L).amount(new BigDecimal("54000")).reason("Hoàn 1 món lỗi").status(RefundStatus.Processed).build();
        invoiceService.handlePostRefundAdjustment(payment, refund, "cashier_q1");

        assertEquals(InvoiceStatus.Adjusted, invStore.get(issued.getInvoice().getId()).getStatus());
        boolean hasAdjustment = invStore.values().stream()
                .anyMatch(i -> i.getInvoiceType() == InvoiceType.ADJUSTMENT
                        && Objects.equals(i.getRelatedInvoiceId(), issued.getInvoice().getId())
                        && new BigDecimal("54000").compareTo(i.getTotalAmount()) == 0);
        assertTrue(hasAdjustment);
    }

    @Test
    @DisplayName("9. Khách hủy yêu cầu (PENDING / NEED_INFORMATION), Thu ngân từ chối bắt buộc lý do, và Tạo yêu cầu tại quầy")
    void customerCancel_CashierRejectMandatoryReason_AndCounterImmediateIssue() {
        registerPayment(18L, 1, PaymentStatus.Success, new BigDecimal("54000"), "cust_1", null, 704L);

        // 9a. Khách gửi -> Hủy khi đang PENDING -> Cho phép gửi lại yêu cầu mới trên cùng giao dịch
        authenticateAs("cust_1", "CUSTOMER", null);
        InvoiceRequestResponse req1 = requestService.submitRequest(validSubmitDto(18L), null);
        InvoiceRequestResponse cancelled1 = requestService.cancelRequest(req1.getId(), "Đổi ý chưa xuất", null, null);
        assertEquals(InvoiceRequestStatus.CANCELLED, cancelled1.getStatus());

        // 9b. Gửi lại -> Thu ngân yêu cầu bổ sung (thiếu lý do bị chặn) -> Khách hủy ở NEED_INFORMATION
        InvoiceRequestResponse req2 = requestService.submitRequest(validSubmitDto(18L), null);
        authenticateAs("cashier_q1", "CASHIER", 1);
        assertThrows(BusinessException.class, () ->
                requestService.requestAdditionalInformation(req2.getId(), ReasonActionDto.builder().reason("   ").build()));
        requestService.requestAdditionalInformation(req2.getId(), ReasonActionDto.builder().reason("Thiếu tên phường").build());

        authenticateAs("cust_1", "CUSTOMER", null);
        InvoiceRequestResponse cancelled2 = requestService.cancelRequest(req2.getId(), "Hủy luôn", null, null);
        assertEquals(InvoiceRequestStatus.CANCELLED, cancelled2.getStatus());

        // 9c. Gửi lại -> Thu ngân từ chối (thiếu lý do bị chặn, có lý do -> REJECTED)
        InvoiceRequestResponse req3 = requestService.submitRequest(validSubmitDto(18L), null);
        authenticateAs("cashier_q1", "CASHIER", 1);
        assertThrows(BusinessException.class, () ->
                requestService.rejectRequest(req3.getId(), ReasonActionDto.builder().reason("").build()));
        InvoiceRequestResponse rejected = requestService.rejectRequest(
                req3.getId(), ReasonActionDto.builder().reason("MST đã ngừng hoạt động").build());
        assertEquals(InvoiceRequestStatus.REJECTED, rejected.getStatus());

        // 9d. Thu ngân tạo thay khách thanh toán trực tiếp tại quầy và phát hành ngay -> Khách không thể hủy sau khi ISSUED
        SubmitInvoiceRequestDto counterDto = validSubmitDto(18L);
        counterDto.setIssueImmediately(true);
        InvoiceRequestResponse counterIssued = requestService.createByCashier(counterDto);
        assertEquals(InvoiceRequestStatus.ISSUED, counterIssued.getStatus());
        assertNotNull(counterIssued.getInvoice());

        authenticateAs("cust_1", "CUSTOMER", null);
        assertThrows(BusinessException.class, () ->
                requestService.cancelRequest(counterIssued.getId(), "Cố tình hủy sau khi đã phát hành", null, null));
    }
}
