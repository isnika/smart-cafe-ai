package com.smart_cafe_ai.payment_service.service;

import com.smart_cafe_ai.payment_service.client.EngagementClient;
import com.smart_cafe_ai.payment_service.client.EngagementClient.InvoiceEmailPayload;
import com.smart_cafe_ai.payment_service.dto.event.InvoiceWorkflowEvent;
import com.smart_cafe_ai.payment_service.entity.Invoice;
import com.smart_cafe_ai.payment_service.entity.InvoiceRequest;
import com.smart_cafe_ai.payment_service.enums.InvoiceEmailStatus;
import com.smart_cafe_ai.payment_service.provider.impl.MockInvoiceProvider;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

/**
 * Điều phối thông báo RabbitMQ (cho Thu ngân chi nhánh & Khách hàng) và gửi Email hóa đơn / bổ sung / từ chối.
 * Trạng thái gửi email được xử lý độc lập — lỗi gửi email KHÔNG bao giờ làm hỏng trạng thái hóa đơn đã phát hành.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class InvoiceNotificationHelper {

    private final OutboxService outboxService;
    private final EngagementClient engagementClient;

    public void notifyBranchCashiersNewRequest(InvoiceRequest req, List<Long> orderIds) {
        InvoiceWorkflowEvent event = InvoiceWorkflowEvent.builder()
                .eventId(UUID.randomUUID().toString())
                .eventType("invoice.request.created")
                .branchId(req.getBranchId())
                .userId(req.getCustomerId())
                .paymentId(req.getPaymentId())
                .invoiceRequestId(req.getId())
                .requestCode(req.getRequestCode())
                .companyName(req.getCompanyName())
                .taxCode(req.getTaxCode())
                .email(req.getEmail())
                .orderIds(orderIds)
                .totalAmount(req.getTotalAmount())
                .occurredAt(LocalDateTime.now())
                .build();
        outboxService.recordEvent("InvoiceRequest", String.valueOf(req.getId()), "InvoiceRequestCreated", event);
    }

    public EmailDispatchOutcome notifyCustomerNeedInformation(InvoiceRequest req, List<Long> orderIds) {
        InvoiceWorkflowEvent event = InvoiceWorkflowEvent.builder()
                .eventId(UUID.randomUUID().toString())
                .eventType("invoice.request.need_info")
                .branchId(req.getBranchId())
                .userId(req.getCustomerId())
                .paymentId(req.getPaymentId())
                .invoiceRequestId(req.getId())
                .requestCode(req.getRequestCode())
                .companyName(req.getCompanyName())
                .taxCode(req.getTaxCode())
                .email(req.getEmail())
                .reason(req.getInformationRequiredReason())
                .orderIds(orderIds)
                .totalAmount(req.getTotalAmount())
                .occurredAt(LocalDateTime.now())
                .build();
        outboxService.recordEvent("InvoiceRequest", String.valueOf(req.getId()), "InvoiceRequestNeedInfo", event);

        String subject = "[Smart Café AI] Yêu cầu bổ sung thông tin xuất hóa đơn VAT #" + req.getRequestCode();
        String body = """
                Xin chào Quý khách,

                Yêu cầu xuất hóa đơn VAT mã %s (Giao dịch #%d - Doanh nghiệp: %s, MST: %s) cần bổ sung/chỉnh sửa thông tin từ Thu ngân chi nhánh.

                Lý do cần bổ sung:
                %s

                Vui lòng truy cập trang Chi tiết đơn hàng / Giao dịch trên Smart Café AI để cập nhật lại thông tin và gửi lại yêu cầu.

                Trân trọng,
                Smart Café AI
                """.formatted(
                req.getRequestCode(),
                req.getPaymentId(),
                req.getCompanyName(),
                req.getTaxCode(),
                req.getInformationRequiredReason()
        );
        return dispatchEmail(req.getCustomerId(), req.getEmail(), "INVOICE_NEED_INFO", subject, body, null, null, null, null);
    }

    public EmailDispatchOutcome notifyCustomerRejected(InvoiceRequest req, List<Long> orderIds) {
        InvoiceWorkflowEvent event = InvoiceWorkflowEvent.builder()
                .eventId(UUID.randomUUID().toString())
                .eventType("invoice.request.rejected")
                .branchId(req.getBranchId())
                .userId(req.getCustomerId())
                .paymentId(req.getPaymentId())
                .invoiceRequestId(req.getId())
                .requestCode(req.getRequestCode())
                .companyName(req.getCompanyName())
                .taxCode(req.getTaxCode())
                .email(req.getEmail())
                .reason(req.getRejectionReason())
                .orderIds(orderIds)
                .totalAmount(req.getTotalAmount())
                .occurredAt(LocalDateTime.now())
                .build();
        outboxService.recordEvent("InvoiceRequest", String.valueOf(req.getId()), "InvoiceRequestRejected", event);

        String subject = "[Smart Café AI] Thông báo từ chối yêu cầu xuất hóa đơn VAT #" + req.getRequestCode();
        String body = """
                Xin chào Quý khách,

                Yêu cầu xuất hóa đơn VAT mã %s (Giao dịch #%d) chưa thể thực hiện.

                Lý do từ chối:
                %s

                Nếu cần hỗ trợ thêm, Quý khách có thể gửi lại yêu cầu mới với thông tin hợp lệ hoặc liên hệ trực tiếp cửa hàng.

                Trân trọng,
                Smart Café AI
                """.formatted(req.getRequestCode(), req.getPaymentId(), req.getRejectionReason());
        return dispatchEmail(req.getCustomerId(), req.getEmail(), "INVOICE_REJECTED", subject, body, null, null, null, null);
    }

    public void recordInvoiceIssuedEvent(Invoice invoice, InvoiceRequest req, List<Long> orderIds) {
        InvoiceWorkflowEvent event = InvoiceWorkflowEvent.builder()
                .eventId(UUID.randomUUID().toString())
                .eventType("invoice.issued")
                .branchId(invoice.getBranchId())
                .userId(req != null ? req.getCustomerId() : invoice.getCreatedBy())
                .paymentId(invoice.getPaymentId())
                .invoiceRequestId(req != null ? req.getId() : null)
                .requestCode(req != null ? req.getRequestCode() : null)
                .invoiceId(invoice.getId())
                .invoiceNumber(invoice.getInvoiceNumber())
                .lookupCode(invoice.getLookupCode())
                .lookupUrl(invoice.getLookupUrl())
                .pdfUrl(invoice.getPdfUrl())
                .xmlUrl(invoice.getXmlUrl())
                .companyName(invoice.getCompanyName() != null ? invoice.getCompanyName() : invoice.getBuyerName())
                .taxCode(invoice.getBuyerTaxCode())
                .email(invoice.getEmail())
                .orderIds(orderIds)
                .totalAmount(invoice.getTotalAmount())
                .occurredAt(invoice.getIssuedAt() != null ? invoice.getIssuedAt() : LocalDateTime.now())
                .build();
        outboxService.recordEvent("Invoice", String.valueOf(invoice.getId()), "InvoiceIssued", event);
    }

    public EmailDispatchOutcome sendIssuedInvoiceEmail(
            Invoice invoice,
            InvoiceRequest req,
            byte[] pdfBytes,
            byte[] xmlBytes
    ) {
        if (invoice.getEmail() == null || invoice.getEmail().isBlank()) {
            return new EmailDispatchOutcome(InvoiceEmailStatus.NOT_SENT, null);
        }
        // Phục vụ kiểm thử trường hợp gửi email thất bại mà không ảnh hưởng hóa đơn đã phát hành
        if (invoice.getEmail().toLowerCase().contains("fail-email")
                || (req != null && req.getNote() != null && req.getNote().toUpperCase().contains("[SIM_EMAIL_FAIL]"))) {
            return new EmailDispatchOutcome(
                    InvoiceEmailStatus.FAILED,
                    "Không thể gửi email tới địa chỉ " + invoice.getEmail() + " (lỗi kết nối SMTP / địa chỉ từ chối nhận)"
            );
        }

        String simNote = Boolean.TRUE.equals(invoice.getIsSimulated())
                ? "\nLƯU Ý: " + MockInvoiceProvider.SIMULATED_DISCLAIMER_VI + ".\n"
                : "";
        String downloadPdfUrl = "/api/v1/invoices/" + invoice.getId() + "/pdf?lookup_code=" + invoice.getLookupCode();
        String downloadXmlUrl = "/api/v1/invoices/" + invoice.getId() + "/xml?lookup_code=" + invoice.getLookupCode();

        String subject = "[Smart Café AI] Hóa đơn điện tử VAT số " + invoice.getInvoiceNumber()
                + " (" + invoice.getSymbol() + ")";
        String body = """
                Xin chào Quý khách %s,
                %s
                Hóa đơn điện tử GTGT của Quý khách đã được phát hành thành công:
                - Đơn vị mua: %s
                - Mã số thuế: %s
                - Mẫu số / Ký hiệu: %s - %s
                - Số hóa đơn: %s
                - Mã tra cứu bảo mật: %s
                - Tổng tiền trước thuế: %s VND
                - Tổng tiền thuế GTGT: %s VND
                - Tổng tiền thanh toán: %s VND
                - Đường dẫn tải PDF an toàn: %s
                - Đường dẫn tải XML an toàn: %s

                File PDF & XML đã được đính kèm trực tiếp trong email này.

                Trân trọng,
                Smart Café AI
                """.formatted(
                invoice.getBuyerName() != null ? invoice.getBuyerName() : invoice.getCompanyName(),
                simNote,
                invoice.getCompanyName() != null ? invoice.getCompanyName() : invoice.getBuyerName(),
                invoice.getBuyerTaxCode() != null ? invoice.getBuyerTaxCode() : "-",
                invoice.getTemplateCode(),
                invoice.getSymbol(),
                invoice.getInvoiceNumber(),
                invoice.getLookupCode(),
                invoice.getSubtotalAmount(),
                invoice.getVatAmount(),
                invoice.getTotalAmount(),
                downloadPdfUrl,
                downloadXmlUrl
        );

        String pdfB64 = pdfBytes != null && pdfBytes.length > 0 ? Base64.getEncoder().encodeToString(pdfBytes) : null;
        String xmlB64 = xmlBytes != null && xmlBytes.length > 0 ? Base64.getEncoder().encodeToString(xmlBytes) : null;

        return dispatchEmail(
                req != null ? req.getCustomerId() : invoice.getCreatedBy(),
                invoice.getEmail(),
                "INVOICE_ISSUED",
                subject,
                body,
                "invoice_" + invoice.getInvoiceNumber() + ".pdf",
                pdfB64,
                "invoice_" + invoice.getInvoiceNumber() + ".xml",
                xmlB64
        );
    }

    private EmailDispatchOutcome dispatchEmail(
            String userId,
            String recipientEmail,
            String purpose,
            String subject,
            String body,
            String pdfName,
            String pdfBase64,
            String xmlName,
            String xmlBase64
    ) {
        if (recipientEmail == null || recipientEmail.isBlank()) {
            return new EmailDispatchOutcome(InvoiceEmailStatus.NOT_SENT, null);
        }
        try {
            InvoiceEmailPayload payload = InvoiceEmailPayload.builder()
                    .eventId(UUID.randomUUID().toString())
                    .userId(userId)
                    .recipientEmail(recipientEmail.trim())
                    .purpose(purpose)
                    .subject(subject)
                    .body(body)
                    .attachmentFilename(pdfName)
                    .attachmentBase64(pdfBase64)
                    .attachmentContentType("application/pdf")
                    .xmlFilename(xmlName)
                    .xmlBase64(xmlBase64)
                    .build();
            var res = engagementClient.sendInvoiceEmail(payload);
            if (res != null && res.isSuccess()) {
                return new EmailDispatchOutcome(InvoiceEmailStatus.SENT, null);
            }
            String errMsg = res != null && res.getError() != null
                    ? res.getError().getMessage()
                    : "Dịch vụ gửi email trả về trạng thái không thành công";
            return new EmailDispatchOutcome(InvoiceEmailStatus.FAILED, truncate(errMsg));
        } catch (Exception e) {
            log.warn("Invoice email dispatch failed for {}: {}", recipientEmail, e.getMessage());
            return new EmailDispatchOutcome(InvoiceEmailStatus.FAILED, truncate(e.getMessage()));
        }
    }

    private String truncate(String msg) {
        if (msg == null) return "Lỗi kết nối máy chủ gửi email";
        return msg.length() > 480 ? msg.substring(0, 480) : msg;
    }

    public record EmailDispatchOutcome(InvoiceEmailStatus status, String errorMessage) {
    }
}
