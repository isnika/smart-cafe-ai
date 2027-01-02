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
public class RefundProcessedEvent {
    private String eventId;
    private Long refundId;
    private Long paymentId;
    private Integer branchId;
    private BigDecimal amount;
    private List<Long> orderIds;
    private List<AllocationDto> allocations;
    private boolean restockInventory;
    private boolean reverseLoyalty;
    private LocalDateTime processedAt;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class AllocationDto {
        private Long orderId;
        private BigDecimal amount;
        private boolean reverseLoyalty;
    }
}
