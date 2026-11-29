package com.smart_cafe_ai.inventory_service.dto.event;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class OrderOptionEvent {
    @JsonProperty("option_id")
    private Integer optionId;
    private Integer quantity;
}
