package com.smart_cafe_ai.payment_service.dto.client;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonIgnoreProperties(ignoreUnknown = true)
public class StaffProfileDto {
    private Long id;

    @JsonProperty("user_id")
    @JsonAlias({"userId", "user_id"})
    private String userId;

    @JsonProperty("branch_id")
    @JsonAlias({"branchId", "branch_id"})
    private Integer branchId;

    @JsonProperty("branch_name")
    @JsonAlias({"branchName", "branch_name"})
    private String branchName;

    @JsonProperty("job_title")
    @JsonAlias({"jobTitle", "job_title"})
    private String jobTitle;

    private String status;
}
