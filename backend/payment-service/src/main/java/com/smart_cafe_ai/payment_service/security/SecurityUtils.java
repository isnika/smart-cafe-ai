package com.smart_cafe_ai.payment_service.security;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

@Component
public class SecurityUtils {

    public static String getCurrentUserId() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof String principal) {
            if (!"anonymousUser".equalsIgnoreCase(principal) && !principal.isBlank()) {
                return principal;
            }
        }
        return null;
    }

    public static String getCurrentToken() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getCredentials() instanceof String token && !token.isBlank()) {
            return token;
        }
        return null;
    }

    public static List<String> getCurrentRoles() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getAuthorities() != null) {
            return authentication.getAuthorities().stream()
                    .map(a -> a.getAuthority())
                    .collect(Collectors.toList());
        }
        return Collections.emptyList();
    }

    public static boolean hasRole(String role) {
        String targetRole = role.toUpperCase().startsWith("ROLE_") ? role.toUpperCase() : "ROLE_" + role.toUpperCase();
        return getCurrentRoles().contains(targetRole);
    }

    public static boolean isAdmin() {
        return hasRole("ADMIN");
    }

    public static boolean isManager() {
        return hasRole("MANAGER");
    }

    /**
     * Thu ngân được phép xử lý phát hành hóa đơn VAT (CASHIER hoặc STAFF quầy).
     * Manager và Admin chỉ được giám sát/thống kê theo đúng phân tách nhiệm vụ.
     */
    public static boolean isCashierOperator() {
        if (isAdmin() || isManager() || hasRole("BARISTA")) {
            return false;
        }
        return hasRole("CASHIER") || hasRole("STAFF");
    }

    public static boolean isInternalViewer() {
        return isCashierOperator() || isManager() || isAdmin();
    }

    public static String primaryRoleLabel() {
        if (isAdmin()) return "ADMIN";
        if (isManager()) return "MANAGER";
        if (hasRole("CASHIER")) return "CASHIER";
        if (hasRole("STAFF")) return "CASHIER";
        if (hasRole("CUSTOMER")) return "CUSTOMER";
        return "GUEST";
    }
}
