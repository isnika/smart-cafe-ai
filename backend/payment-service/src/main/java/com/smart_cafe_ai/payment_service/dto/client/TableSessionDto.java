package com.smart_cafe_ai.payment_service.dto.client;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonIgnoreProperties(ignoreUnknown = true)
public class TableSessionDto {
    private Long id;

    @JsonProperty("branch_id")
    @JsonAlias({"branchId", "branch_id"})
    private Integer branchId;

    @JsonProperty("table_id")
    @JsonAlias({"tableId", "table_id"})
    private Integer tableId;

    @JsonProperty("table_number")
    @JsonAlias({"tableNumber", "table_number"})
    private String tableNumber;

    @JsonProperty("session_code")
    @JsonAlias({"sessionCode", "session_code"})
    private String sessionCode;

    @JsonProperty("customer_id")
    @JsonAlias({"customerId", "customer_id"})
    private String customerId;

    private String status;

    @JsonProperty("total_amount")
    @JsonAlias({"totalAmount", "total_amount"})
    private BigDecimal totalAmount;

    @JsonProperty("order_ids")
    @JsonAlias({"orderIds", "order_ids"})
    private List<Long> orderIds;
}
