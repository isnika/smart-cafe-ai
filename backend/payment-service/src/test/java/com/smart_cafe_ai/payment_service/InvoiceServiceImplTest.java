package com.smart_cafe_ai.payment_service;

import com.smart_cafe_ai.payment_service.client.OrderClient;
import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import com.smart_cafe_ai.payment_service.dto.invoice.CreateInvoiceRequest;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceResponse;
import com.smart_cafe_ai.payment_service.entity.Invoice;
import com.smart_cafe_ai.payment_service.entity.InvoiceItem;
import com.smart_cafe_ai.payment_service.entity.InvoiceOrder;
import com.smart_cafe_ai.payment_service.entity.Payment;
import com.smart_cafe_ai.payment_service.enums.InvoiceStatus;
import com.smart_cafe_ai.payment_service.enums.PaymentMethod;
import com.smart_cafe_ai.payment_service.enums.PaymentStatus;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import com.smart_cafe_ai.payment_service.repository.InvoiceItemRepository;
import com.smart_cafe_ai.payment_service.repository.InvoiceOrderRepository;
import com.smart_cafe_ai.payment_service.repository.InvoiceRepository;
import com.smart_cafe_ai.payment_service.repository.PaymentRepository;
import com.smart_cafe_ai.payment_service.service.OutboxService;
import com.smart_cafe_ai.payment_service.service.impl.InvoiceServiceImpl;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
public class InvoiceServiceImplTest {

    @Mock
    private InvoiceRepository invoiceRepository;
    @Mock
    private InvoiceOrderRepository invoiceOrderRepository;
    @Mock
    private InvoiceItemRepository invoiceItemRepository;
    @Mock
    private PaymentRepository paymentRepository;
    @Mock
    private OrderClient orderClient;
    @Mock
    private OutboxService outboxService;

    @InjectMocks
    private InvoiceServiceImpl invoiceService;

    private OrderDto sampleOrder(Long orderId) {
        return OrderDto.builder()
                .id(orderId)
                .orderCode("SC001024")
                .userId("cust_01")
                .branchId(1)
                .subTotal(new BigDecimal("100000"))
                .itemDiscountAmount(new BigDecimal("5000"))
                .voucherDiscountAmount(new BigDecimal("10000"))
                .deliveryFee(BigDecimal.ZERO)
                .vatAmount(new BigDecimal("6296"))
                .totalAmount(new BigDecimal("85000"))
                .status("Confirmed")
                .paymentStatus("Paid")
                .items(List.of(
                        OrderDto.OrderItemDto.builder()
                                .id(11L)
                                .itemName("Cà phê sữa đá")
                                .variantName("L")
                                .quantity(2)
                                .unitPrice(new BigDecimal("45000"))
                                .optionsUnitTotal(new BigDecimal("5000"))
                                .totalPrice(new BigDecimal("100000"))
                                .options(List.of(OrderDto.OrderOptionDto.builder().optionName("Ít ngọt").quantity(1).unitPrice(new BigDecimal("5000")).build()))
                                .build()
                ))
                .build();
    }

    private Payment sampleSuccessPayment(Long paymentId, PaymentMethod method) {
        return Payment.builder()
                .id(paymentId)
                .branchId(1)
                .paymentMethod(method)
                .amount(new BigDecimal("85000"))
                .status(PaymentStatus.Success)
                .paidAt(LocalDateTime.of(2026, 11, 30, 9, 0))
                .createdBy("cust_01")
                .build();
    }

    @Test
    @DisplayName("createInvoice - Bỏ trống tên người mua thì mặc định là 'Khách lẻ' và trả đủ trường đối chiếu")
    void createInvoice_DefaultsToRetailBuyerAndPopulatesReconciliationFields() {
        Long orderId = 1024L;
        OrderDto order = sampleOrder(orderId);
        Payment payment = sampleSuccessPayment(77L, PaymentMethod.Cash);

        when(invoiceOrderRepository.findByOrderIdAndIsActiveTrue(orderId)).thenReturn(Optional.empty());
        when(orderClient.getOrderById(orderId)).thenReturn(ApiResponse.success(order));
        when(paymentRepository.findByOrderIdAndStatus(orderId, PaymentStatus.Success)).thenReturn(List.of(payment));
        when(paymentRepository.findByOrderId(orderId)).thenReturn(List.of(payment));
        when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> {
            Invoice saved = inv.getArgument(0);
            saved.setId(21L);
            return saved;
        });
        AtomicLong itemSeq = new AtomicLong(100);
        when(invoiceItemRepository.save(any(InvoiceItem.class))).thenAnswer(inv -> {
            InvoiceItem item = inv.getArgument(0);
            item.setId(itemSeq.incrementAndGet());
            return item;
        });

        InvoiceResponse res = invoiceService.createInvoice(
                CreateInvoiceRequest.builder().orderId(orderId).buyerName("   ").build(),
                "staff_01"
        );

        assertEquals(21L, res.getId());
        assertEquals("Khách lẻ", res.getBuyerName());
        assertNull(res.getBuyerTaxCode());
        assertEquals(InvoiceStatus.Requested, res.getStatus());
        assertEquals(new BigDecimal("85000"), res.getTotalAmount());
        assertEquals(new BigDecimal("78704"), res.getSubtotalAmount());
        assertEquals(new BigDecimal("6296"), res.getVatAmount());
        assertEquals(new BigDecimal("100000"), res.getGrossAmount());
        assertEquals(new BigDecimal("15000"), res.getDiscountAmount());
        assertEquals(77L, res.getPaymentId());
        assertEquals(PaymentMethod.Cash, res.getPaymentMethod());
        assertEquals(PaymentStatus.Success, res.getPaymentStatus());
        assertEquals(1, res.getOrders().size());
        assertEquals("SC001024", res.getOrders().get(0).getOrderCode());
        assertEquals(1, res.getItems().size());
        assertEquals("Cà phê sữa đá (Size L, Ít ngọt)", res.getItems().get(0).getDescription());
        assertEquals(new BigDecimal("50000"), res.getItems().get(0).getUnitPrice());
        assertEquals(new BigDecimal("100000"), res.getItems().get(0).getAmount());
    }

    @Test
    @DisplayName("createInvoice - Chống tạo trùng: ném 409 INVOICE_ALREADY_EXISTS khi đơn đã có hóa đơn active")
    void createInvoice_DuplicateOrderThrowsConflict() {
        Invoice existing = Invoice.builder().id(99L).status(InvoiceStatus.Issued).build();
        InvoiceOrder link = InvoiceOrder.builder().id(1L).invoice(existing).orderId(1024L).isActive(true).build();
        when(invoiceOrderRepository.findByOrderIdAndIsActiveTrue(1024L)).thenReturn(Optional.of(link));

        BusinessException ex = assertThrows(BusinessException.class, () ->
                invoiceService.createInvoice(CreateInvoiceRequest.builder().orderId(1024L).buyerName("Công ty A").build(), "staff_01")
        );
        assertEquals("INVOICE_ALREADY_EXISTS", ex.getErrorCode());
        assertEquals(HttpStatus.CONFLICT, ex.getStatus());
        verify(invoiceRepository, never()).save(any());
    }

    @Test
    @DisplayName("issueInvoice - Chặn phát hành khi đơn chưa có giao dịch thành công (409 PAYMENT_NOT_COMPLETED)")
    void issueInvoice_UnpaidOrderThrowsPaymentNotCompleted() {
        Invoice invoice = Invoice.builder()
                .id(30L)
                .buyerName("Khách lẻ")
                .subtotalAmount(new BigDecimal("50000"))
                .vatAmount(new BigDecimal("4000"))
                .totalAmount(new BigDecimal("54000"))
                .status(InvoiceStatus.Requested)
                .orders(new ArrayList<>())
                .items(new ArrayList<>())
                .build();
        invoice.getOrders().add(InvoiceOrder.builder().id(1L).invoice(invoice).orderId(2002L).isActive(true).build());

        when(invoiceRepository.findById(30L)).thenReturn(Optional.of(invoice));
        when(paymentRepository.findByOrderIdAndStatus(2002L, PaymentStatus.Success)).thenReturn(List.of());

        BusinessException ex = assertThrows(BusinessException.class, () -> invoiceService.issueInvoice(30L, "staff_01"));
        assertEquals("PAYMENT_NOT_COMPLETED", ex.getErrorCode());
        assertEquals(HttpStatus.CONFLICT, ex.getStatus());
        verify(outboxService, never()).recordEvent(any(), any(), any(), any());
    }

    @Test
    @DisplayName("issueInvoice - Phát hành thành công ghi Outbox InvoiceIssued và gọi lại lần 2 trả idempotent")
    void issueInvoice_SuccessAndIdempotentReplay() {
        Long orderId = 1024L;
        Invoice invoice = Invoice.builder()
                .id(31L)
                .buyerName("Công ty TNHH Smart")
                .buyerTaxCode("0101234567")
                .subtotalAmount(new BigDecimal("78704"))
                .vatRate(new BigDecimal("8.00"))
                .vatAmount(new BigDecimal("6296"))
                .totalAmount(new BigDecimal("85000"))
                .status(InvoiceStatus.Requested)
                .orders(new ArrayList<>())
                .items(new ArrayList<>())
                .build();
        invoice.getOrders().add(InvoiceOrder.builder().id(1L).invoice(invoice).orderId(orderId).isActive(true).build());

        Payment payment = sampleSuccessPayment(88L, PaymentMethod.VNPay);
        when(invoiceRepository.findById(31L)).thenReturn(Optional.of(invoice));
        when(paymentRepository.findByOrderIdAndStatus(orderId, PaymentStatus.Success)).thenReturn(List.of(payment));
        when(orderClient.getOrderById(orderId)).thenReturn(ApiResponse.success(sampleOrder(orderId)));
        when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

        InvoiceResponse first = invoiceService.issueInvoice(31L, "staff_01");
        assertEquals(InvoiceStatus.Issued, first.getStatus());
        assertNotNull(first.getInvoiceNumber());
        assertNotNull(first.getLookupCode());
        assertEquals("/api/v1/invoices/31/pdf", first.getPdfUrl());
        verify(outboxService, times(1)).recordEvent(eq("Invoice"), eq("31"), eq("InvoiceIssued"), any());

        // Gọi lại lần 2 khi đã Issued -> idempotent, không save/publish thêm
        InvoiceResponse second = invoiceService.issueInvoice(31L, "staff_01");
        assertEquals(first.getInvoiceNumber(), second.getInvoiceNumber());
        verify(outboxService, times(1)).recordEvent(eq("Invoice"), eq("31"), eq("InvoiceIssued"), any());
    }

    @Test
    @DisplayName("getInvoices - Tra cứu theo order_id trả về hóa đơn kèm thông tin đối chiếu thanh toán")
    void getInvoices_FilterByOrderIdReturnsReconciledInvoice() {
        Long orderId = 1024L;
        Invoice invoice = Invoice.builder()
                .id(40L)
                .invoiceNumber("INV202611300040")
                .lookupCode("LK123456")
                .buyerName("Khách lẻ")
                .subtotalAmount(new BigDecimal("78704"))
                .vatRate(new BigDecimal("8.00"))
                .vatAmount(new BigDecimal("6296"))
                .totalAmount(new BigDecimal("85000"))
                .status(InvoiceStatus.Issued)
                .issuedAt(LocalDateTime.of(2026, 11, 30, 9, 1))
                .orders(new ArrayList<>())
                .items(new ArrayList<>())
                .build();
        invoice.getOrders().add(InvoiceOrder.builder().id(1L).invoice(invoice).orderId(orderId).isActive(true).build());
        invoice.getItems().add(InvoiceItem.builder().id(5L).invoice(invoice).lineNo(1).description("Cà phê sữa đá").quantity(BigDecimal.valueOf(2)).unitPrice(new BigDecimal("50000")).amount(new BigDecimal("100000")).vatRate(new BigDecimal("8.00")).build());

        Payment payment = sampleSuccessPayment(90L, PaymentMethod.VNPay);
        when(orderClient.getOrderById(orderId)).thenReturn(ApiResponse.success(sampleOrder(orderId)));
        when(paymentRepository.findByOrderIdAndStatus(orderId, PaymentStatus.Success)).thenReturn(List.of(payment));
        when(paymentRepository.findByOrderId(orderId)).thenReturn(List.of(payment));
        when(invoiceOrderRepository.findByOrderIdAndIsActiveTrue(orderId)).thenReturn(Optional.of(invoice.getOrders().get(0)));
        when(invoiceRepository.findActiveByOrderIdAndStatus(eq(orderId), eq(null), any())).thenReturn(new PageImpl<>(List.of(invoice)));

        Page<InvoiceResponse> page = invoiceService.getInvoices(null, orderId, "staff_01", true, PageRequest.of(0, 20));
        assertEquals(1, page.getTotalElements());
        InvoiceResponse item = page.getContent().get(0);
        assertEquals("INV202611300040", item.getInvoiceNumber());
        assertEquals(90L, item.getPaymentId());
        assertEquals(PaymentMethod.VNPay, item.getPaymentMethod());
        assertEquals("SC001024", item.getOrders().get(0).getOrderCode());
    }
}
