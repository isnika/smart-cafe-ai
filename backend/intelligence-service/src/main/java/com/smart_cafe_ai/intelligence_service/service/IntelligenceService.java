package com.smart_cafe_ai.intelligence_service.service;

import com.smart_cafe_ai.intelligence_service.client.AiServiceClient;
import com.smart_cafe_ai.intelligence_service.dto.chat.ChatRequest;
import com.smart_cafe_ai.intelligence_service.dto.chat.ChatResponse;
import com.smart_cafe_ai.intelligence_service.dto.chat.ReindexResponse;
import com.smart_cafe_ai.intelligence_service.dto.forecasting.ForecastingDto.*;
import com.smart_cafe_ai.intelligence_service.dto.recommendation.RecommendationRequest;
import com.smart_cafe_ai.intelligence_service.dto.recommendation.RecommendationResponse;
import com.smart_cafe_ai.intelligence_service.security.JwtService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;

@Service
@RequiredArgsConstructor
@Slf4j
public class IntelligenceService {

    private final AiServiceClient aiServiceClient;
    private final JwtService jwtService;

    /**
     * 1. Gửi tin nhắn chat tới AI.
     * Bảo mật user_id: Nếu có token, trích xuất userId từ token để gắn ngữ cảnh,
     * tuyệt đối không tin tưởng client truyền bừa user_id.
     */
    public ChatResponse chat(ChatRequest request, String authorization, Integer branchId) {
        // Chat là endpoint public cho guest; chỉ token hợp lệ mới được dùng để cá nhân hóa.
        // Không bao giờ tin user_id do client tự gửi trong JSON.
        request.setUserId(null);
        if (request.getHistory() == null) {
            request.setHistory(new ArrayList<>());
        }
        if (authorization != null && authorization.startsWith("Bearer ")) {
            String verifiedUserId = jwtService.extractUserId(authorization.substring(7));
            if (verifiedUserId != null && !verifiedUserId.isBlank()) {
                request.setUserId(verifiedUserId);
            }
        }
        return aiServiceClient.chat(request, authorization, branchId);
    }

    /**
     * 2. Reindex knowledge base
     */
    public ReindexResponse reindex(String key) {
        return aiServiceClient.reindex(key);
    }

    /**
     * 3. Lấy đề xuất món ăn
     * Bảo mật user_id: Nếu người dùng yêu cầu personalized / reorder,
     * ghi đè user_id bằng subject trích xuất từ JWT token.
     */
    public RecommendationResponse getRecommendations(RecommendationRequest request, String authorization, Integer branchId) {
        normalizeRecommendationRequest(request);
        request.setUserId(null);
        if (authorization != null && authorization.startsWith("Bearer ")) {
            String token = authorization.substring(7);
            String verifiedUserId = jwtService.extractUserId(token);
            if (verifiedUserId != null) {
                request.setUserId(verifiedUserId);
            }
        }
        return aiServiceClient.recommend(request, authorization, branchId);
    }

    private void normalizeRecommendationRequest(RecommendationRequest request) {
        if (request.getDiscovery() == null) {
            request.setDiscovery(false);
        }
        if (request.getTopK() == null) {
            request.setTopK(5);
        }
        if (request.getTopK() < 1 || request.getTopK() > 50) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "top_k phải nằm trong khoảng từ 1 đến 50");
        }
        if ("similar".equalsIgnoreCase(request.getMode()) && request.getProductId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "mode=similar yêu cầu product_id");
        }
    }

    /**
     * 4. Dự báo doanh thu
     */
    public RevenueForecastResponse forecastRevenue(RevenueForecastRequest request, String authorization) {
        requireForecastAccess(request.getBranchId(), authorization);
        return aiServiceClient.forecastRevenue(request, authorization);
    }

    /**
     * 5. Dự báo nhu cầu sản phẩm
     */
    public ProductForecastResponse forecastProducts(TargetDateRequest request, String authorization) {
        requireForecastAccess(request.getBranchId(), authorization);
        return aiServiceClient.forecastProducts(request, authorization);
    }

    /**
     * 6. Dự báo tiêu hao nguyên liệu
     */
    public InventoryForecastResponse forecastInventory(TargetDateRequest request, String authorization) {
        requireForecastAccess(request.getBranchId(), authorization);
        return aiServiceClient.forecastInventory(request, authorization);
    }

    private void requireForecastAccess(Integer branchId, String authorization) {
        if (branchId == null || branchId < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "branch_id là bắt buộc và phải là số dương");
        }
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Cần Bearer Token");
        }
        String token = authorization.substring(7).trim();
        if (!jwtService.isTokenValid(token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Token không hợp lệ hoặc đã hết hạn");
        }
        String role = jwtService.extractRole(token);
        if (role == null || !(role.equalsIgnoreCase("ROLE_MANAGER") || role.equalsIgnoreCase("ROLE_ADMIN")
                || role.equalsIgnoreCase("MANAGER") || role.equalsIgnoreCase("ADMIN"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Không có quyền xem forecasting");
        }
        Integer tokenBranch = jwtService.extractBranchId(token);
        if (tokenBranch != null && !role.toUpperCase().contains("ADMIN") && !tokenBranch.equals(branchId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Không có quyền trên chi nhánh này");
        }
    }
}
