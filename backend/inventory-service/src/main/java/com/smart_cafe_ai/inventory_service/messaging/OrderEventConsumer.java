package com.smart_cafe_ai.inventory_service.messaging;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rabbitmq.client.Channel;
import com.smart_cafe_ai.inventory_service.config.RabbitMQConfig;
import com.smart_cafe_ai.inventory_service.dto.event.OrderEventPayload;
import com.smart_cafe_ai.inventory_service.service.InventoryService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.amqp.support.AmqpHeaders;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.stereotype.Component;
import java.io.IOException;

@Component
@RequiredArgsConstructor
@Slf4j
public class OrderEventConsumer {
    private final InventoryService inventoryService;
    private final ObjectMapper objectMapper;

    @RabbitListener(queues = RabbitMQConfig.PREPARING_QUEUE, containerFactory = "rabbitListenerContainerFactory")
    public void handlePreparing(Message message, Channel channel, @Header(AmqpHeaders.DELIVERY_TAG) long deliveryTag) throws IOException {
        if (!"order.preparing".equals(message.getMessageProperties().getReceivedRoutingKey())) {
            channel.basicAck(deliveryTag, false);
            return;
        }
        try {
            OrderEventPayload payload = objectMapper.readValue(message.getBody(), OrderEventPayload.class);
            inventoryService.processOrderPreparing(payload.getEventId(), payload.getOrderId(), payload.getBranchId(), payload.getItems());
        } catch (Exception e) {
            log.error("Cannot deduct inventory; message sent to DLQ", e);
            channel.basicNack(deliveryTag, false, false);
            return;
        }
        channel.basicAck(deliveryTag, false);
    }
}
