package com.smart_cafe_ai.payment_service.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smart_cafe_ai.payment_service.entity.OutboxEvent;
import com.smart_cafe_ai.payment_service.enums.OutboxStatus;
import com.smart_cafe_ai.payment_service.repository.OutboxEventRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.core.AmqpTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class OutboxDispatcher {

    private final OutboxEventRepository outboxEventRepository;
    private final AmqpTemplate amqpTemplate;
    private final ObjectMapper objectMapper;

    @Value("${rabbitmq.exchange.payment:smart-cafe.payment}")
    private String paymentExchange;

    @Scheduled(fixedDelayString = "${outbox.dispatcher.interval:5000}")
    @Transactional
    public void dispatchEvents() {
        LocalDateTime now = LocalDateTime.now();
        List<OutboxEvent> pendingEvents = outboxEventRepository.findPendingEventsToPublish(
                OutboxStatus.Pending,
                now,
                PageRequest.of(0, 50)
        );

        if (pendingEvents.isEmpty()) {
            return;
        }

        for (OutboxEvent event : pendingEvents) {
            try {
                String routingKey = mapEventTypeToRoutingKey(event.getEventType());
                JsonNode jsonPayload = objectMapper.readTree(event.getPayload());
                if (jsonPayload instanceof ObjectNode objNode && !objNode.hasNonNull("event_type")) {
                    objNode.put("event_type", routingKey);
                }

                amqpTemplate.convertAndSend(paymentExchange, routingKey, jsonPayload, message -> {
                    message.getMessageProperties().setType(routingKey);
                    message.getMessageProperties().setMessageId(event.getEventId());
                    return message;
                });

                event.setStatus(OutboxStatus.Published);
                event.setPublishedAt(LocalDateTime.now());
                log.info("Dispatched outbox event {} (routingKey={}) to {}", event.getEventId(), routingKey, paymentExchange);
            } catch (Exception ex) {
                log.error("Failed to dispatch outbox event {}: {}", event.getEventId(), ex.getMessage());
                event.setRetryCount(event.getRetryCount() + 1);
                event.setLastError(ex.getMessage() != null && ex.getMessage().length() > 500
                        ? ex.getMessage().substring(0, 500)
                        : ex.getMessage());

                if (event.getRetryCount() >= 5) {
                    event.setStatus(OutboxStatus.Failed);
                } else {
                    long backoffSeconds = (long) Math.pow(2, event.getRetryCount()) * 5;
                    event.setNextRetryAt(now.plusSeconds(backoffSeconds));
                }
            }
            outboxEventRepository.save(event);
        }
    }

    private String mapEventTypeToRoutingKey(String eventType) {
        return switch (eventType) {
            case "PaymentSucceeded" -> "payment.succeeded";
            case "PaymentFailed" -> "payment.failed";
            case "RefundProcessed" -> "payment.refunded";
            case "InvoiceIssued" -> "invoice.issued";
            case "InvoiceRequestCreated" -> "invoice.request.created";
            case "InvoiceRequestNeedInfo" -> "invoice.request.need_info";
            case "InvoiceRequestRejected" -> "invoice.request.rejected";
            default -> "payment.general";
        };
    }
}
