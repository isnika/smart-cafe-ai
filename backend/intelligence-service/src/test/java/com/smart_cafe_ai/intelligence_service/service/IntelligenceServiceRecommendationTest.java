package com.smart_cafe_ai.intelligence_service.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smart_cafe_ai.intelligence_service.client.AiServiceClient;
import com.smart_cafe_ai.intelligence_service.dto.recommendation.RecommendationRequest;
import com.smart_cafe_ai.intelligence_service.security.JwtService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;

@ExtendWith(MockitoExtension.class)
class IntelligenceServiceRecommendationTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Mock
    private AiServiceClient aiServiceClient;

    @Mock
    private JwtService jwtService;

    @Test
    void normalizesMissingDiscoveryAndTopKBeforeSendingToAi() throws Exception {
        IntelligenceService service = new IntelligenceService(aiServiceClient, jwtService);
        RecommendationRequest request = new RecommendationRequest(null, null, "personalized", null, null);

        service.getRecommendations(request, null, 1);

        ArgumentCaptor<RecommendationRequest> captor = ArgumentCaptor.forClass(RecommendationRequest.class);
        verify(aiServiceClient).recommend(captor.capture(), isNull(), eq(1));
        JsonNode payload = objectMapper.readTree(objectMapper.writeValueAsString(captor.getValue()));

        assertThat(payload.get("discovery").asBoolean()).isFalse();
        assertThat(payload.get("top_k").asInt()).isEqualTo(5);
        assertThat(payload.has("product_id")).isFalse();
        assertThat(payload.has("user_id")).isFalse();
    }

    @Test
    void rejectsSimilarRecommendationWithoutProductId() {
        IntelligenceService service = new IntelligenceService(aiServiceClient, jwtService);
        RecommendationRequest request = new RecommendationRequest(null, null, "similar", false, 5);

        assertThatThrownBy(() -> service.getRecommendations(request, null, 1))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));
    }

    @Test
    void rejectsTopKOutsideAiRange() {
        IntelligenceService service = new IntelligenceService(aiServiceClient, jwtService);
        RecommendationRequest request = new RecommendationRequest(null, null, "personalized", false, 51);

        assertThatThrownBy(() -> service.getRecommendations(request, null, 1))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        ex -> assertThat(ex.getStatusCode().value()).isEqualTo(400));
    }
}
