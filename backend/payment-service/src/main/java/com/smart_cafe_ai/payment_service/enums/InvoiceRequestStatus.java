package com.smart_cafe_ai.payment_service.enums;

import com.smart_cafe_ai.payment_service.exception.BusinessException;
import org.springframework.http.HttpStatus;

import java.util.EnumSet;
import java.util.Set;

/**
 * State Machine chính thức của Yêu cầu xuất hóa đơn VAT (Invoice Request).
 * Mọi chuyển đổi trạng thái bắt buộc đi qua {@link #assertCanTransitionTo(InvoiceRequestStatus)}.
 */
public enum InvoiceRequestStatus {
    PENDING,
    NEED_INFORMATION,
    PROCESSING,
    ISSUED,
    FAILED,
    REJECTED,
    CANCELLED;

    public Set<InvoiceRequestStatus> allowedNextStatuses() {
        return switch (this) {
            case PENDING -> EnumSet.of(PROCESSING, NEED_INFORMATION, REJECTED, CANCELLED);
            case NEED_INFORMATION -> EnumSet.of(PENDING, CANCELLED);
            case PROCESSING -> EnumSet.of(ISSUED, FAILED);
            case FAILED -> EnumSet.of(PROCESSING);
            case ISSUED, REJECTED, CANCELLED -> EnumSet.noneOf(InvoiceRequestStatus.class);
        };
    }

    public boolean canTransitionTo(InvoiceRequestStatus target) {
        return target != null && allowedNextStatuses().contains(target);
    }

    public void assertCanTransitionTo(InvoiceRequestStatus target) {
        if (!canTransitionTo(target)) {
            throw new BusinessException(
                    "INVALID_STATE_TRANSITION",
                    "Không thể chuyển trạng thái yêu cầu xuất hóa đơn từ " + this + " sang " + target,
                    HttpStatus.CONFLICT
            );
        }
    }

    /**
     * Trả về true nếu yêu cầu vẫn đang khóa giao dịch thanh toán (không cho tạo thêm yêu cầu mới).
     * Chỉ khi REJECTED hoặc CANCELLED thì khách mới được gửi yêu cầu mới cho cùng payment_id.
     */
    public boolean locksPayment() {
        return this != REJECTED && this != CANCELLED;
    }
}
