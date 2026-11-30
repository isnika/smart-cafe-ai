package com.smart_cafe_ai.intelligence_service.dto.recommendation;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonInclude(JsonInclude.Include.NON_NULL)
public class RecommendationRequest {
    @JsonProperty("user_id")
    private String userId;

    @JsonProperty("product_id")
    private Integer productId;

    private String mode; // "personalized", "similar", "trending", "reorder"

    @Builder.Default
    private Boolean discovery = false;

    @JsonProperty("top_k")
    @Builder.Default
    private Integer topK = 5;
}
