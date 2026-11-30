package com.smart_cafe_ai.payment_service.service;

import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import com.smart_cafe_ai.payment_service.dto.invoice.CreateInvoiceRequest;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceResponse;
import com.smart_cafe_ai.payment_service.entity.Invoice;
import com.smart_cafe_ai.payment_service.entity.Payment;
import com.smart_cafe_ai.payment_service.entity.Refund;
import com.smart_cafe_ai.payment_service.enums.InvoiceStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

import java.time.LocalDateTime;

public interface InvoiceService {

    InvoiceResponse createInvoice(CreateInvoiceRequest request, String currentUserId);

    InvoiceResponse issueInvoice(Long id, String actorUserId, boolean isStaff);

    default InvoiceResponse issueInvoice(Long id, String staffUserId) {
        return issueInvoice(id, staffUserId, true);
    }

    InvoiceResponse ensureIssuedForOrder(Long orderId, String actorUserId);

    InvoiceResponse getInvoiceById(Long id);

    default InvoiceResponse getInvoiceByIdSecured(
            Long id,
            String lookupCode,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        return getInvoiceById(id);
    }

    InvoiceResponse getInvoiceByLookupCode(String lookupCode);

    Page<InvoiceResponse> getMyInvoices(String userId, Pageable pageable);

    Page<InvoiceResponse> getInvoices(InvoiceStatus status, Long orderId, String callerUserId, boolean isStaff, Pageable pageable);

    default Page<InvoiceResponse> searchInvoicesSecured(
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
        return getInvoices(status, orderId, null, true, pageable);
    }

    byte[] generateInvoicePdf(Long id);

    default byte[] generateInvoicePdfSecured(
            Long id,
            String lookupCode,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        return generateInvoicePdf(id);
    }

    default byte[] generateInvoiceXmlSecured(
            Long id,
            String lookupCode,
            String tableSessionCode,
            String invoiceAccessToken
    ) {
        return new byte[0];
    }

    default void handlePostRefundAdjustment(Payment payment, Refund refund, String actorUserId) {
    }

    default InvoiceResponse toInvoiceResponse(Invoice invoice, OrderDto orderHint, Payment paymentHint) {
        return null;
    }
}
