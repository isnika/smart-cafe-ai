package com.smart_cafe_ai.engagement_service.service;

import com.smart_cafe_ai.engagement_service.dto.OtpEmailEvent;
import com.smart_cafe_ai.engagement_service.dto.Requests.InvoiceEmailWrite;
import com.smart_cafe_ai.engagement_service.model.Notification;
import com.smart_cafe_ai.engagement_service.repository.NotificationRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import java.time.Instant;

@Service
public class NotificationService {
    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);
    private final NotificationRepository repository;
    private final EmailService emailService;

    public NotificationService(NotificationRepository repository, EmailService emailService) {
        this.repository = repository;
        this.emailService = emailService;
    }

    // Each repository write commits separately so FAILED survives listener retry/exception.
    // The consumer runs on a single active RabbitMQ consumer to serialize duplicate deliveries.
    public void sendOtpEmail(OtpEmailEvent event) {
        Notification notification = repository.findByEventId(event.eventId()).orElseGet(() ->
                repository.saveAndFlush(new Notification(event.eventId(), event.userId(), event.email(),
                        event.purpose(), event.expiresAt())));
        if (notification.getStatus() == Notification.Status.SENT
                || notification.getStatus() == Notification.Status.EXPIRED) {
            return;
        }
        if (!event.expiresAt().isAfter(Instant.now())) {
            notification.setStatus(Notification.Status.EXPIRED);
            notification.setLastError("OTP expired before email delivery");
            saveDelivery(notification);
            return;
        }
        notification.setAttemptCount(notification.getAttemptCount() + 1);
        notification.setStatus(Notification.Status.PENDING);
        notification.setLastError(null);
        saveDelivery(notification);
        try {
            emailService.sendOtpEmail(event);
        } catch (RuntimeException ex) {
            notification.setStatus(Notification.Status.FAILED);
            // SMTP exceptions can contain recipient/credentials; retain only the error class.
            notification.setLastError(ex.getClass().getSimpleName());
            saveDelivery(notification);
            log.warn("OTP email failed: eventId={}, attempt={}, error={}", event.eventId(),
                    notification.getAttemptCount(), ex.getClass().getSimpleName());
            throw new IllegalStateException("OTP email delivery failed; eventId=" + event.eventId());
        }
        notification.setStatus(Notification.Status.SENT);
        notification.setSentAt(Instant.now());
        saveDelivery(notification);
        log.info("OTP email accepted by SMTP: eventId={}", event.eventId());
    }

    public java.util.Map<String, Object> sendInvoiceEmail(InvoiceEmailWrite req) {
        String eventId = req.eventId() != null && !req.eventId().isBlank()
                ? req.eventId()
                : java.util.UUID.randomUUID().toString();
        Notification notification = repository.findByEventId(eventId).orElseGet(() ->
                repository.saveAndFlush(Notification.emailNotification(
                        eventId,
                        req.userId(),
                        req.recipientEmail(),
                        req.purpose() != null ? req.purpose() : "INVOICE_EMAIL",
                        req.subject(),
                        req.body()
                )));
        notification.setAttemptCount(notification.getAttemptCount() + 1);
        try {
            emailService.sendInvoiceEmail(req);
            notification.setStatus(Notification.Status.SENT);
            notification.setLastError(null);
            notification.setSentAt(Instant.now());
            saveDelivery(notification);
            return java.util.Map.of("event_id", eventId, "status", "SENT");
        } catch (RuntimeException ex) {
            notification.setStatus(Notification.Status.FAILED);
            String err = ex.getMessage() != null && ex.getMessage().length() > 240
                    ? ex.getMessage().substring(0, 240)
                    : (ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName());
            notification.setLastError(err);
            saveDelivery(notification);
            log.warn("Invoice email delivery failed: eventId={}, error={}", eventId, err);
            throw new com.smart_cafe_ai.engagement_service.exception.ApiException(
                    org.springframework.http.HttpStatus.BAD_GATEWAY,
                    "EMAIL_DELIVERY_FAILED",
                    "Gửi email hóa đơn thất bại: " + err
            );
        }
    }

    private void saveDelivery(Notification notification) {
        // Delivery updates must not overwrite a customer's concurrent mark-read action.
        repository.updateDelivery(notification.getId(), notification.getStatus(), notification.getAttemptCount(),
                notification.getLastError(), notification.getSentAt(), Instant.now());
    }
}
