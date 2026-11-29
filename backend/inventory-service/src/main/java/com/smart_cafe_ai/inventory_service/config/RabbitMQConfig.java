package com.smart_cafe_ai.inventory_service.config;

import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.config.SimpleRabbitListenerContainerFactory;
import org.springframework.amqp.rabbit.connection.ConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.support.converter.Jackson2JsonMessageConverter;
import org.springframework.amqp.support.converter.MessageConverter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class RabbitMQConfig {

    // --- Exchange names ---
    public static final String ORDER_EVENTS_EXCHANGE = "smart-cafe.order";
    public static final String INVENTORY_EVENTS_EXCHANGE = "inventory.events";

    public static final String PREPARING_QUEUE = "inventory.order.preparing.v1";
    public static final String PREPARING_DLQ = PREPARING_QUEUE + ".dlq";
    public static final String PREPARING_DLX = "smart-cafe.inventory.dlx";

    // --- Outbox routing keys ---
    public static final String VARIANT_AVAILABILITY_CHANGED_ROUTING_KEY = "inventory.variant.availability.changed";
    public static final String PURCHASE_ORDER_COMPLETED_ROUTING_KEY = "inventory.purchase_order.completed";

    // ============================
    // Exchanges
    // ============================

    @Bean
    public TopicExchange orderEventsExchange() {
        return ExchangeBuilder.topicExchange(ORDER_EVENTS_EXCHANGE)
                .durable(true)
                .build();
    }

    @Bean
    public TopicExchange inventoryEventsExchange() {
        return ExchangeBuilder.topicExchange(INVENTORY_EVENTS_EXCHANGE)
                .durable(true)
                .build();
    }

    @Bean
    public Declarables orderPreparingTopology() {
        var exchange = new TopicExchange(ORDER_EVENTS_EXCHANGE, true, false);
        var dlx = new DirectExchange(PREPARING_DLX, true, false);
        var queue = QueueBuilder.durable(PREPARING_QUEUE).withArgument("x-single-active-consumer", true)
                .deadLetterExchange(PREPARING_DLX).deadLetterRoutingKey(PREPARING_QUEUE).build();
        var dlq = QueueBuilder.durable(PREPARING_DLQ).build();
        return new Declarables(dlx, queue, dlq,
                BindingBuilder.bind(queue).to(exchange).with("order.#"),
                BindingBuilder.bind(dlq).to(dlx).with(PREPARING_QUEUE));
    }

    // ============================
    // Message Converter
    // ============================

    @Bean
    public MessageConverter jsonMessageConverter() {
        return new Jackson2JsonMessageConverter();
    }

    @Bean
    public RabbitTemplate rabbitTemplate(ConnectionFactory connectionFactory) {
        RabbitTemplate template = new RabbitTemplate(connectionFactory);
        template.setMessageConverter(jsonMessageConverter());
        return template;
    }

    @Bean
    public SimpleRabbitListenerContainerFactory rabbitListenerContainerFactory(
            ConnectionFactory connectionFactory) {
        SimpleRabbitListenerContainerFactory factory = new SimpleRabbitListenerContainerFactory();
        factory.setConnectionFactory(connectionFactory);
        factory.setMessageConverter(jsonMessageConverter());
        factory.setAcknowledgeMode(org.springframework.amqp.core.AcknowledgeMode.MANUAL);
        return factory;
    }
}
