package com.smart_cafe_ai.payment_service.enums;

/**
 * Trạng thái gửi email hóa đơn / thông báo độc lập hoàn toàn với trạng thái phát hành hóa đơn.
 */
public enum InvoiceEmailStatus {
    NOT_SENT,
    PENDING,
    SENT,
    FAILED
}
