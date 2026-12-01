package com.smart_cafe_ai.payment_service.dto.invoice;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Snapshot giao hàng của đúng đơn được liên kết với hóa đơn. */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InvoiceDeliveryInfoResponse {
    private Long orderId;
    private String orderCode;
    private String fulfillmentType;
    private String deliveryName;
    private String deliveryPhone;
    private String deliveryAddress;
    /** Ghi chú checkout của đơn; chỉ có ý nghĩa với đơn Delivery. */
    private String deliveryNote;
}
