package com.smart_cafe_ai.payment_service.dto.event;

import com.fasterxml.jackson.annotation.JsonInclude;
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
@JsonInclude(JsonInclude.Include.NON_NULL)
public class InvoiceWorkflowEvent {
    private String eventId;
    private String eventType;
    private Integer branchId;
    private String userId;
    private Long paymentId;
    private Long invoiceRequestId;
    private String requestCode;
    private Long invoiceId;
    private String invoiceNumber;
    private String lookupCode;
    private String lookupUrl;
    private String pdfUrl;
    private String xmlUrl;
    private String companyName;
    private String taxCode;
    private String email;
    private String reason;
    private List<Long> orderIds;
    private BigDecimal totalAmount;
    private LocalDateTime occurredAt;
}
