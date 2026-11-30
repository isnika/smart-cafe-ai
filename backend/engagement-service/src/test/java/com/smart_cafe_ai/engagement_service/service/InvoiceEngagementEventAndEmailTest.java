package com.smart_cafe_ai.engagement_service.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smart_cafe_ai.engagement_service.dto.Requests.InvoiceEmailWrite;
import com.smart_cafe_ai.engagement_service.exception.ApiException;
import com.smart_cafe_ai.engagement_service.model.Notification;
import com.smart_cafe_ai.engagement_service.model.ProcessedEvent;
import com.smart_cafe_ai.engagement_service.repository.NotificationRepository;
import com.smart_cafe_ai.engagement_service.repository.ProcessedEventRepository;
import com.smart_cafe_ai.engagement_service.repository.VerifiedPurchaseRepository;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.Test;
import org.springframework.mail.javamail.JavaMailSender;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class InvoiceEngagementEventAndEmailTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void engagementEventService_consumesInvoiceEventsAndDeduplicatesByEventId() throws Exception {
        ProcessedEventRepository processed = mock(ProcessedEventRepository.class);
        VerifiedPurchaseRepository purchases = mock(VerifiedPurchaseRepository.class);
        LoyaltyService loyalty = mock(LoyaltyService.class);
        VoucherService vouchers = mock(VoucherService.class);
        CustomerNotificationService notifications = mock(CustomerNotificationService.class);
        OrderBenefitService benefits = mock(OrderBenefitService.class);
        OrderBenefitGuard guard = mock(OrderBenefitGuard.class);

        EngagementEventService svc = new EngagementEventService(
                processed, purchases, loyalty, vouchers, notifications, benefits, guard
        );

        when(processed.findById(anyString())).thenReturn(Optional.empty());

        // 1. invoice.request.need_info -> notifies customer in-app
        String needInfoEventId = UUID.randomUUID().toString();
        var needInfoJson = mapper.readTree("""
                {
                  "event_id": "%s",
                  "event_type": "invoice.request.need_info",
                  "user_id": "cust-uuid-001",
                  "invoice_request_id": 25,
                  "request_code": "VAT20261130001",
                  "reason": "Mã số thuế thiếu chi nhánh đăng ký"
                }
                """.formatted(needInfoEventId));
        svc.consume(needInfoJson, "invoice.request.need_info");
        verify(notifications).inApp(eq("cust-uuid-001"), eq("invoice_need_info"),
                contains("bổ sung"), contains("Mã số thuế thiếu chi nhánh đăng ký"), anyMap());

        // 2. invoice.request.rejected -> notifies customer in-app
        String rejectedEventId = UUID.randomUUID().toString();
        var rejectedJson = mapper.readTree("""
                {
                  "event_id": "%s",
                  "event_type": "invoice.request.rejected",
                  "user_id": "cust-uuid-001",
                  "invoice_request_id": 25,
                  "request_code": "VAT20261130001",
                  "reason": "MST không tồn tại trên hệ thống thuế"
                }
                """.formatted(rejectedEventId));
        svc.consume(rejectedJson, "invoice.request.rejected");
        verify(notifications).inApp(eq("cust-uuid-001"), eq("invoice_rejected"),
                contains("từ chối"), contains("MST không tồn tại"), anyMap());

        // 3. invoice.issued -> notifies customer in-app with lookup_code & pdf/xml urls
        String issuedEventId = UUID.randomUUID().toString();
        var issuedJson = mapper.readTree("""
                {
                  "event_id": "%s",
                  "event_type": "invoice.issued",
                  "user_id": "cust-uuid-001",
                  "invoice_id": 88,
                  "invoice_number": "0001009",
                  "lookup_code": "SIM-1234567890",
                  "pdf_url": "/api/v1/invoices/88/pdf",
                  "xml_url": "/api/v1/invoices/88/xml"
                }
                """.formatted(issuedEventId));
        svc.consume(issuedJson, "invoice.issued");
        verify(notifications).inApp(eq("cust-uuid-001"), eq("invoice"),
                contains("phát hành"), contains("0001009"), argThat(map ->
                        "0001009".equals(map.get("invoice_number"))
                                && "SIM-1234567890".equals(map.get("lookup_code"))));

        // 4. Duplicate delivery of same event_id is ignored idempotently
        ProcessedEvent existing = new ProcessedEvent();
        existing.eventId = issuedEventId;
        existing.eventType = "invoice.issued";
        when(processed.findById(issuedEventId)).thenReturn(Optional.of(existing));
        svc.consume(issuedJson, "invoice.issued");
        verify(notifications, times(1)).inApp(eq("cust-uuid-001"), eq("invoice"), anyString(), anyString(), anyMap());
    }

    @Test
    void notificationService_sendInvoiceEmail_attachesPdfAndXmlAndRecordsStatusIndependently() {
        NotificationRepository repo = mock(NotificationRepository.class);
        JavaMailSender mailSender = mock(JavaMailSender.class);
        when(mailSender.createMimeMessage()).thenAnswer(inv -> new MimeMessage(Session.getInstance(new Properties())));

        EmailService emailService = new EmailService(mailSender, "no-reply@smartcafe.vn", "smtp-user", "smtp.smartcafe.vn", false);
        NotificationService notificationService = new NotificationService(repo, emailService);

        when(repo.findByEventId(anyString())).thenReturn(Optional.empty());
        when(repo.saveAndFlush(any(Notification.class))).thenAnswer(inv -> {
            Notification n = inv.getArgument(0);
            n.setId(501L);
            return n;
        });

        String pdfB64 = Base64.getEncoder().encodeToString("%PDF-1.4 simulated".getBytes(StandardCharsets.UTF_8));
        String xmlB64 = Base64.getEncoder().encodeToString("<HDonMoPhong/>".getBytes(StandardCharsets.UTF_8));

        InvoiceEmailWrite okReq = new InvoiceEmailWrite(
                UUID.randomUUID().toString(),
                "cust-uuid-001",
                "ke-toan@company.vn",
                "INVOICE_ISSUED",
                "Smart Café AI - Hóa đơn điện tử VAT #0001009",
                "Đính kèm hóa đơn điện tử VAT (PDF + XML).",
                "HD_0001009.pdf",
                pdfB64,
                "application/pdf",
                "HD_0001009.xml",
                xmlB64
        );

        Map<String, Object> result = notificationService.sendInvoiceEmail(okReq);
        assertEquals("SENT", result.get("status"));
        verify(mailSender, times(1)).send(any(MimeMessage.class));
        verify(repo).updateDelivery(eq(501L), eq(Notification.Status.SENT), eq(1), isNull(), any(), any());

        // Simulated SMTP failure records FAILED in Notifications and throws EMAIL_DELIVERY_FAILED
        InvoiceEmailWrite failReq = new InvoiceEmailWrite(
                UUID.randomUUID().toString(),
                "cust-uuid-001",
                "fail-email@company.vn",
                "INVOICE_ISSUED",
                "Smart Café AI - Hóa đơn điện tử VAT #0001010",
                "Đính kèm hóa đơn điện tử VAT.",
                "HD_0001010.pdf",
                pdfB64,
                "application/pdf",
                "HD_0001010.xml",
                xmlB64
        );

        ApiException ex = assertThrows(ApiException.class, () -> notificationService.sendInvoiceEmail(failReq));
        assertEquals("EMAIL_DELIVERY_FAILED", ex.code);
        verify(repo).updateDelivery(eq(501L), eq(Notification.Status.FAILED), eq(1), contains("Simulated SMTP rejection"), isNull(), any());
    }
}
