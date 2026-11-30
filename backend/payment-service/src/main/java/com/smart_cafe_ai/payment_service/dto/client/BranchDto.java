package com.smart_cafe_ai.payment_service.dto.client;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonIgnoreProperties(ignoreUnknown = true)
public class BranchDto {
    private Integer id;
    private String code;
    private String name;
    private String address;
    private String phone;
    private String status;

    @JsonAlias({"taxCode", "tax_code"})
    private String taxCode;
}
