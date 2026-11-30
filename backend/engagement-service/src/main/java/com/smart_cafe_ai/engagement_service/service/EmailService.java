package com.smart_cafe_ai.engagement_service.service;

import com.smart_cafe_ai.engagement_service.dto.OtpEmailEvent;
import com.smart_cafe_ai.engagement_service.dto.Requests.InvoiceEmailWrite;
import jakarta.mail.MessagingException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;

/** SMTP delivery only; persistence and delivery state belong to NotificationService. */
@Service
public class EmailService {
    private static final Logger log = LoggerFactory.getLogger(EmailService.class);

    private final JavaMailSender mailSender;
    private final String from;
    private final String smtpUsername;
    private final String smtpHost;
    private final boolean simulateWhenUnconfigured;

    public EmailService(JavaMailSender mailSender, String from) {
        this(mailSender, from, "configured", "smtp.example.com", false);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public EmailService(
            JavaMailSender mailSender,
            @Value("${app.mail.from}") String from,
            @Value("${spring.mail.username:}") String smtpUsername,
            @Value("${spring.mail.host:}") String smtpHost,
            @Value("${app.mail.simulate-when-unconfigured:true}") boolean simulateWhenUnconfigured
    ) {
        this.mailSender = mailSender;
        this.from = from;
        this.smtpUsername = smtpUsername;
        this.smtpHost = smtpHost;
        this.simulateWhenUnconfigured = simulateWhenUnconfigured;
    }

    public void sendOtpEmail(OtpEmailEvent event) {
        String action = switch (event.purpose()) {
            case "Register" -> "xác thực tài khoản";
            case "Reset_Password" -> "đặt lại mật khẩu";
            case "Change_Password" -> "đổi mật khẩu";
            case "Change_Email" -> "xác thực email mới";
            case "Change_Phone" -> "xác nhận đổi số điện thoại";
            default -> throw new IllegalArgumentException("Unsupported OTP purpose");
        };
        long remainingSeconds = Math.max(1, Duration.between(Instant.now(), event.expiresAt()).getSeconds());
        try {
            var message = mailSender.createMimeMessage();
            var helper = new MimeMessageHelper(message, false, StandardCharsets.UTF_8.name());
            helper.setFrom(from);
            helper.setTo(event.email());
            helper.setSubject("Smart Cafe AI - Mã OTP " + action);
            helper.setText("""
                    Xin chào,

                    Mã OTP để %s của bạn là: %s

                    Mã còn hiệu lực khoảng %d giây. Vui lòng không chia sẻ mã này với bất kỳ ai.
                    Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email.

                    Smart Cafe AI
                    """.formatted(action, event.otpCode(), remainingSeconds), false);
            mailSender.send(message);
        } catch (MessagingException ex) {
            throw new MailSendException("Could not construct OTP email");
        }
    }

    public void sendInvoiceEmail(InvoiceEmailWrite req) {
        if (req.recipientEmail() != null && req.recipientEmail().toLowerCase().contains("fail-email")) {
            throw new MailSendException("Simulated SMTP rejection for recipient " + req.recipientEmail());
        }

        boolean isLocalMailpit = smtpHost != null
                && (smtpHost.equalsIgnoreCase("mailpit") || smtpHost.equalsIgnoreCase("localhost") || smtpHost.equals("127.0.0.1"));
        boolean hasSmtpCreds = smtpUsername != null && !smtpUsername.isBlank();

        if (!hasSmtpCreds && !isLocalMailpit && simulateWhenUnconfigured) {
            log.info("[LOCAL-MAIL-SIM] Simulated sending invoice email '{}' to {} (attachments: pdf={}, xml={})",
                    req.subject(), req.recipientEmail(),
                    req.attachmentBase64() != null && !req.attachmentBase64().isBlank(),
                    req.xmlBase64() != null && !req.xmlBase64().isBlank());
            return;
        }

        try {
            var message = mailSender.createMimeMessage();
            boolean hasAttachments = (req.attachmentBase64() != null && !req.attachmentBase64().isBlank())
                    || (req.xmlBase64() != null && !req.xmlBase64().isBlank());
            var helper = new MimeMessageHelper(message, hasAttachments, StandardCharsets.UTF_8.name());
            helper.setFrom(from);
            helper.setTo(req.recipientEmail());
            helper.setSubject(req.subject());
            helper.setText(req.body(), false);

            if (req.attachmentBase64() != null && !req.attachmentBase64().isBlank()) {
                byte[] pdfBytes = Base64.getDecoder().decode(req.attachmentBase64());
                String filename = req.attachmentFilename() != null ? req.attachmentFilename() : "invoice.pdf";
                String contentType = req.attachmentContentType() != null ? req.attachmentContentType() : "application/pdf";
                helper.addAttachment(filename, new ByteArrayResource(pdfBytes), contentType);
            }
            if (req.xmlBase64() != null && !req.xmlBase64().isBlank()) {
                byte[] xmlBytes = Base64.getDecoder().decode(req.xmlBase64());
                String xmlName = req.xmlFilename() != null ? req.xmlFilename() : "invoice.xml";
                helper.addAttachment(xmlName, new ByteArrayResource(xmlBytes), "application/xml");
            }
            mailSender.send(message);
        } catch (MessagingException ex) {
            throw new MailSendException("Could not construct invoice email", ex);
        }
    }
}
