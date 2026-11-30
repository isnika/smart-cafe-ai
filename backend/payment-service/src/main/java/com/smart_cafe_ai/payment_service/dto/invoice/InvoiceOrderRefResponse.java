package com.smart_cafe_ai.payment_service.dto.invoice;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InvoiceOrderRefResponse {
    private Long id;
    private String orderCode;
}
