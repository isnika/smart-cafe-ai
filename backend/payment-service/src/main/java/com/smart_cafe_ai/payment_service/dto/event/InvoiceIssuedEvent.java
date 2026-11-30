package com.smart_cafe_ai.payment_service.dto.event;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InvoiceIssuedEvent {
    private String eventId;
    private Long invoiceId;
    private String invoiceNumber;
    private String lookupCode;
    private String buyerName;
    private String buyerTaxCode;
    private String email;
    private BigDecimal subtotalAmount;
    private BigDecimal vatRate;
    private BigDecimal vatAmount;
    private BigDecimal totalAmount;
    private List<Long> orderIds;
    private LocalDateTime issuedAt;
}
