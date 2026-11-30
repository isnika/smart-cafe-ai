package com.smart_cafe_ai.payment_service.client;

import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;

import java.util.List;

@FeignClient(name = "order-service", path = "/api/v1")
public interface OrderClient {

    @GetMapping(value = "/internal/orders/{id}", headers = {"X-Service-Key=${app.internal-api-key:smart-cafe-internal-order-key}"})
    ApiResponse<OrderDto> getOrderById(@PathVariable("id") Long id);

    @GetMapping(value = "/internal/orders/by-table-session/{tableSessionId}", headers = {"X-Service-Key=${app.internal-api-key:smart-cafe-internal-order-key}"})
    ApiResponse<List<OrderDto>> getOrdersByTableSession(
            @PathVariable("tableSessionId") Long tableSessionId,
            @RequestParam(value = "payment_status", required = false) String paymentStatus
    );
}
