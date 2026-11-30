package com.smart_cafe_ai.inventory_service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smart_cafe_ai.inventory_service.dto.event.OrderEventPayload;
import com.smart_cafe_ai.inventory_service.entity.*;
import com.smart_cafe_ai.inventory_service.repository.*;
import com.smart_cafe_ai.inventory_service.service.impl.InventoryServiceImpl;
import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class OrderPreparingTest {
    final InventoryRepository stocks=mock(InventoryRepository.class);
    final InventoryLogRepository logs=mock(InventoryLogRepository.class);
    final RecipeRepository recipes=mock(RecipeRepository.class);
    final OptionRecipeAdjustmentRepository options=mock(OptionRecipeAdjustmentRepository.class);
    final ProcessedEventRepository processed=mock(ProcessedEventRepository.class);
    final InventoryServiceImpl service=new InventoryServiceImpl(stocks,mock(IngredientRepository.class),logs,recipes,options,mock(OutboxEventRepository.class),processed,new ObjectMapper());
    OrderEventPayload payload() throws Exception {
        return new ObjectMapper().readValue("""
          {"event_id":"evt-1","event_type":"order.preparing","order_id":42,"branch_id":1,"items":[{"variant_id":1,"quantity":2,"options":[{"option_id":3,"quantity":2}]}]}
          """,OrderEventPayload.class);
    }
    @Test void deductsRecipeAndOptionsAndIgnoresRepeatedOrder() throws Exception {
        var p=payload();
        when(processed.claimOrder("order.preparing:42")).thenReturn(1,0);
        when(recipes.findByVariantId(1)).thenReturn(List.of(Recipe.builder().ingredientId(1).quantityRequired(new BigDecimal("20")).build()));
        when(options.findByOptionId(3)).thenReturn(List.of(OptionRecipeAdjustment.builder().ingredientId(1).quantityDelta(new BigDecimal("2")).build()));
        var stock=Inventory.builder().branchId(1).ingredientId(1).quantityInStock(new BigDecimal("50000")).reservedQuantity(BigDecimal.ZERO).build();
        when(stocks.findByBranchIdAndIngredientIdForUpdate(1,1)).thenReturn(Optional.of(stock));
        service.processOrderPreparing(p.getEventId(),p.getOrderId(),p.getBranchId(),p.getItems());
        service.processOrderPreparing("different-event",p.getOrderId(),p.getBranchId(),p.getItems());
        assertThat(stock.getQuantityInStock()).isEqualByComparingTo("49952");
        var captor=org.mockito.ArgumentCaptor.forClass(InventoryLog.class);
        verify(logs,times(1)).save(captor.capture());
        assertThat(captor.getValue().getQuantityChanged()).isEqualByComparingTo("-48");
        assertThat(captor.getValue().getReferenceId()).isEqualTo("42");
    }
    @Test void oneCupDeductsTwentyGrams() throws Exception {
        var p=payload(); p.getItems().get(0).setQuantity(1); p.getItems().get(0).setOptions(List.of());
        when(processed.claimOrder(anyString())).thenReturn(1);
        when(recipes.findByVariantId(1)).thenReturn(List.of(Recipe.builder().ingredientId(1).quantityRequired(new BigDecimal("20")).build()));
        var stock=Inventory.builder().quantityInStock(new BigDecimal("50000")).reservedQuantity(BigDecimal.ZERO).build();
        when(stocks.findByBranchIdAndIngredientIdForUpdate(1,1)).thenReturn(Optional.of(stock));
        service.processOrderPreparing(p.getEventId(),p.getOrderId(),p.getBranchId(),p.getItems());
        assertThat(stock.getQuantityInStock()).isEqualByComparingTo("49980");
    }
    @Test void cancellationDoesNotChangeStock() throws Exception {
        var consumer=new com.smart_cafe_ai.inventory_service.messaging.OrderEventConsumer(service,new ObjectMapper());
        var properties=new org.springframework.amqp.core.MessageProperties(); properties.setReceivedRoutingKey("order.cancelled");
        var acknowledgements=new ArrayList<Long>();
        var channel=(com.rabbitmq.client.Channel) java.lang.reflect.Proxy.newProxyInstance(
                getClass().getClassLoader(), new Class<?>[]{com.rabbitmq.client.Channel.class},
                (proxy, method, args) -> { if (method.getName().equals("basicAck")) acknowledgements.add((Long) args[0]); return null; });
        consumer.handlePreparing(new org.springframework.amqp.core.Message(new byte[0],properties),channel,7L);
        assertThat(acknowledgements).containsExactly(7L); verifyNoInteractions(stocks,logs,processed);
    }
    @Test void missingRecipeFailsInsteadOfMarkingSuccess() throws Exception {
        var p=payload(); when(processed.claimOrder(anyString())).thenReturn(1);
        assertThatThrownBy(()->service.processOrderPreparing(p.getEventId(),p.getOrderId(),p.getBranchId(),p.getItems())).hasMessageContaining("Missing recipe");
        verifyNoInteractions(stocks,logs);
    }
    @Test void insufficientStockFailsBeforeUpdating() throws Exception {
        var p=payload(); when(processed.claimOrder(anyString())).thenReturn(1);
        when(recipes.findByVariantId(1)).thenReturn(List.of(Recipe.builder().ingredientId(1).quantityRequired(new BigDecimal("20")).build()));
        var stock=Inventory.builder().quantityInStock(new BigDecimal("30")).reservedQuantity(BigDecimal.ZERO).build();
        when(stocks.findByBranchIdAndIngredientIdForUpdate(1,1)).thenReturn(Optional.of(stock));
        assertThatThrownBy(()->service.processOrderPreparing(p.getEventId(),p.getOrderId(),p.getBranchId(),p.getItems())).hasMessageContaining("Insufficient stock");
        verifyNoInteractions(logs); assertThat(stock.getQuantityInStock()).isEqualByComparingTo("30");
    }
}
