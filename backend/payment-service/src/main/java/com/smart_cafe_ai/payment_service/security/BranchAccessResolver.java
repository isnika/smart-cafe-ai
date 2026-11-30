package com.smart_cafe_ai.payment_service.security;

import com.smart_cafe_ai.payment_service.client.OrderClient;
import com.smart_cafe_ai.payment_service.client.StoreClient;
import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.client.OrderDto;
import com.smart_cafe_ai.payment_service.dto.client.StaffProfileDto;
import com.smart_cafe_ai.payment_service.dto.client.TableSessionDto;
import com.smart_cafe_ai.payment_service.entity.InvoiceRequest;
import com.smart_cafe_ai.payment_service.entity.Payment;
import com.smart_cafe_ai.payment_service.entity.PaymentOrderAllocation;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;

/**
 * Trung tâm kiểm soát phân quyền theo Role + Chi nhánh (Branch Isolation)
 * và xác thực quyền sở hữu giao dịch cho cả Khách thành viên lẫn Khách QR không tài khoản.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class BranchAccessResolver {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final JwtService jwtService;
    private final StoreClient storeClient;
    private final OrderClient orderClient;

    @PersistenceContext
    private EntityManager entityManager;

    /**
     * Lấy branch_id bắt buộc của nhân sự đang đăng nhập (Cashier / Manager).
     * Admin có quyền toàn hệ thống nên trả về requestedBranchId (có thể null).
     */
    public Integer resolveScopedBranchId(Integer requestedBranchId) {
        if (SecurityUtils.isAdmin()) {
            return requestedBranchId;
        }
        String userId = SecurityUtils.getCurrentUserId();
        if (userId == null) {
            throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập để thực hiện thao tác này", HttpStatus.UNAUTHORIZED);
        }
        if (!SecurityUtils.isCashierOperator() && !SecurityUtils.isManager()) {
            throw new BusinessException("FORBIDDEN", "Bạn không có quyền truy cập chức năng này", HttpStatus.FORBIDDEN);
        }

        Integer staffBranchId = resolveStaffBranchId(userId);
        if (staffBranchId == null) {
            throw new BusinessException("BRANCH_NOT_ASSIGNED", "Tài khoản nhân sự chưa được phân công chi nhánh", HttpStatus.FORBIDDEN);
        }
        if (requestedBranchId != null && !Objects.equals(requestedBranchId, staffBranchId)) {
            throw new BusinessException(
                    "FORBIDDEN_BRANCH",
                    "Bạn chỉ được phép truy cập dữ liệu thuộc chi nhánh #" + staffBranchId,
                    HttpStatus.FORBIDDEN
            );
        }
        return staffBranchId;
    }

    /**
     * Bắt buộc tài khoản hiện tại là Thu ngân của đúng chi nhánh targetBranchId.
     * Manager và Admin bị từ chối khi cố thực hiện nghiệp vụ phát hành trực tiếp.
     */
    public Integer requireCashierOfBranch(Integer targetBranchId) {
        String userId = SecurityUtils.getCurrentUserId();
        if (userId == null) {
            throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập để thực hiện thao tác này", HttpStatus.UNAUTHORIZED);
        }
        if (!SecurityUtils.isCashierOperator()) {
            throw new BusinessException(
                    "FORBIDDEN",
                    "Chỉ Thu ngân thuộc chi nhánh mới được thực hiện nghiệp vụ xử lý/phát hành hóa đơn VAT",
                    HttpStatus.FORBIDDEN
            );
        }
        Integer cashierBranchId = resolveStaffBranchId(userId);
        if (cashierBranchId == null || (targetBranchId != null && !Objects.equals(cashierBranchId, targetBranchId))) {
            throw new BusinessException(
                    "FORBIDDEN_BRANCH",
                    "Thu ngân không có quyền xử lý yêu cầu thuộc chi nhánh khác",
                    HttpStatus.FORBIDDEN
            );
        }
        return cashierBranchId;
    }

    public void assertCanViewBranchData(Integer targetBranchId) {
        if (SecurityUtils.isAdmin()) {
            return;
        }
        String userId = SecurityUtils.getCurrentUserId();
        if (userId == null || (!SecurityUtils.isCashierOperator() && !SecurityUtils.isManager())) {
            throw new BusinessException("FORBIDDEN", "Bạn không có quyền truy cập dữ liệu chi nhánh này", HttpStatus.FORBIDDEN);
        }
        Integer staffBranchId = resolveStaffBranchId(userId);
        if (staffBranchId == null || (targetBranchId != null && !Objects.equals(staffBranchId, targetBranchId))) {
            throw new BusinessException(
                    "FORBIDDEN_BRANCH",
                    "Bạn không được phép truy cập dữ liệu của chi nhánh khác",
                    HttpStatus.FORBIDDEN
            );
        }
    }

    public Integer resolveStaffBranchId(String userId) {
        String token = SecurityUtils.getCurrentToken();
        if (token != null) {
            Integer jwtBranch = jwtService.extractBranchId(token);
            if (jwtBranch != null && jwtBranch > 0) {
                return jwtBranch;
            }
        }
        try {
            ApiResponse<StaffProfileDto> res = storeClient.getStaffProfileByUserId(userId);
            if (res != null && res.isSuccess() && res.getData() != null
                    && "Active".equalsIgnoreCase(res.getData().getStatus())
                    && res.getData().getBranchId() != null) {
                return res.getData().getBranchId();
            }
        } catch (Exception e) {
            log.debug("StoreClient staff profile lookup failed for {}: {}", userId, e.getMessage());
        }
        if (entityManager != null) {
            try {
                @SuppressWarnings("unchecked")
                List<Object> rows = entityManager.createNativeQuery(
                        "SELECT branch_id FROM smart_cafe_store_db.Staff_Profiles WHERE user_id = :uid AND status = 'Active' LIMIT 1"
                ).setParameter("uid", userId).getResultList();
                if (!rows.isEmpty() && rows.get(0) instanceof Number n) {
                    return n.intValue();
                }
            } catch (Exception ignored) {
            }
            try {
                @SuppressWarnings("unchecked")
                List<Object> rows = entityManager.createNativeQuery(
                        "SELECT branch_id FROM smart_cafe_identity_db.Users WHERE id = :uid LIMIT 1"
                ).setParameter("uid", userId).getResultList();
                if (!rows.isEmpty() && rows.get(0) instanceof Number n) {
                    return n.intValue();
                }
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    /**
     * Xác thực quyền sở hữu giao dịch thanh toán cho Khách hàng có tài khoản HOẶC Khách QR tại bàn.
     * Tuyệt đối KHÔNG cho phép truy cập chỉ bằng cách đoán paymentId hoặc orderId.
     */
    public boolean verifyCustomerOrGuestPaymentOwnership(
            Payment payment,
            List<OrderDto> orders,
            String tableSessionCode,
            String invoiceAccessToken,
            InvoiceRequest existingRequest
    ) {
        String currentUserId = SecurityUtils.getCurrentUserId();

        // 1. Nếu có Invoice Access Token (cấp riêng cho khách QR sau khi gửi yêu cầu) -> so khớp SHA-256
        if (existingRequest != null
                && existingRequest.getGuestAccessTokenHash() != null
                && invoiceAccessToken != null
                && !invoiceAccessToken.isBlank()) {
            if (MessageDigest.isEqual(
                    existingRequest.getGuestAccessTokenHash().getBytes(StandardCharsets.UTF_8),
                    sha256Hex(invoiceAccessToken.trim()).getBytes(StandardCharsets.UTF_8)
            )) {
                return true;
            }
        }

        // 2. Khách hàng đã đăng nhập tài khoản thành viên
        if (currentUserId != null) {
            if (existingRequest != null && currentUserId.equals(existingRequest.getCustomerId())) {
                return true;
            }
            if (payment != null && currentUserId.equals(payment.getCreatedBy())) {
                return true;
            }
            if (orders != null && !orders.isEmpty()) {
                boolean ownsAny = orders.stream().anyMatch(o -> o != null && currentUserId.equals(o.getUserId()));
                boolean allOwnedOrNull = orders.stream().allMatch(o -> o != null && currentUserId.equals(o.getUserId()));
                if (ownsAny && allOwnedOrNull) {
                    return true;
                }
            }
        }

        // 3. Khách đặt món qua QR tại bàn (không tài khoản): xác thực bằng X-Table-Session-Code bí mật
        if (tableSessionCode != null && !tableSessionCode.isBlank()) {
            Long verifiedSessionId = resolveSessionIdFromCode(tableSessionCode.trim());
            if (verifiedSessionId != null) {
                if (payment != null && verifiedSessionId.equals(payment.getTableSessionId())) {
                    return true;
                }
                if (existingRequest != null && verifiedSessionId.equals(existingRequest.getTableSessionId())) {
                    return true;
                }
                if (orders != null && !orders.isEmpty()) {
                    boolean matchesAllOrders = orders.stream()
                            .allMatch(o -> o != null && verifiedSessionId.equals(o.getTableSessionId()));
                    if (matchesAllOrders) {
                        return true;
                    }
                }
                // Fallback kiểm tra trực tiếp order allocations trong DB nếu OrderDto chưa có tableSessionId
                if (payment != null && payment.getAllocations() != null && !payment.getAllocations().isEmpty() && entityManager != null) {
                    try {
                        for (PaymentOrderAllocation alloc : payment.getAllocations()) {
                            @SuppressWarnings("unchecked")
                            List<Object> rows = entityManager.createNativeQuery(
                                    "SELECT table_session_id FROM smart_cafe_order_db.Orders WHERE id = :oid"
                            ).setParameter("oid", alloc.getOrderId()).getResultList();
                            if (rows.isEmpty() || !(rows.get(0) instanceof Number n) || n.longValue() != verifiedSessionId) {
                                return false;
                            }
                        }
                        return true;
                    } catch (Exception ignored) {
                    }
                }
            }
        }

        return false;
    }

    public Long resolveSessionIdFromCode(String sessionCode) {
        if (sessionCode == null || sessionCode.isBlank()) {
            return null;
        }
        try {
            ApiResponse<TableSessionDto> res = storeClient.getTableSessionByCode(sessionCode);
            if (res != null && res.isSuccess() && res.getData() != null && res.getData().getId() != null) {
                return res.getData().getId();
            }
        } catch (Exception e) {
            log.debug("StoreClient session lookup by code failed: {}", e.getMessage());
        }
        if (entityManager != null) {
            try {
                @SuppressWarnings("unchecked")
                List<Object> rows = entityManager.createNativeQuery(
                        "SELECT id FROM smart_cafe_store_db.Table_Sessions WHERE session_code = :code LIMIT 1"
                ).setParameter("code", sessionCode).getResultList();
                if (!rows.isEmpty() && rows.get(0) instanceof Number n) {
                    return n.longValue();
                }
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    public String generateGuestAccessToken() {
        byte[] bytes = new byte[24];
        SECURE_RANDOM.nextBytes(bytes);
        return "iat_" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public String sha256Hex(String raw) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }
}
