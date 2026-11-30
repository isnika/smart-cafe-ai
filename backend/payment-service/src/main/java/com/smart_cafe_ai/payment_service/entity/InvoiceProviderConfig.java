package com.smart_cafe_ai.payment_service.entity;

import com.smart_cafe_ai.payment_service.enums.MockProviderMode;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "Invoice_Provider_Configs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InvoiceProviderConfig {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "provider_code", nullable = false, length = 40, unique = true)
    private String providerCode;

    @Column(name = "provider_name", nullable = false, length = 120)
    private String providerName;

    @Column(name = "branch_id")
    private Integer branchId;

    @Column(name = "enabled", nullable = false)
    @Builder.Default
    private Boolean enabled = true;

    @Column(name = "is_active_default", nullable = false)
    @Builder.Default
    private Boolean isActiveDefault = false;

    @Column(name = "api_base_url", length = 255)
    private String apiBaseUrl;

    @Column(name = "seller_name", nullable = false, length = 255)
    private String sellerName;

    @Column(name = "seller_tax_code", nullable = false, length = 30)
    private String sellerTaxCode;

    @Column(name = "seller_address", nullable = false, length = 500)
    private String sellerAddress;

    @Column(name = "seller_phone", length = 30)
    private String sellerPhone;

    @Column(name = "seller_email", length = 150)
    private String sellerEmail;

    @Column(name = "invoice_symbol", nullable = false, length = 20)
    @Builder.Default
    private String invoiceSymbol = "1C26TAA";

    @Column(name = "template_code", nullable = false, length = 20)
    @Builder.Default
    private String templateCode = "1/001";

    @Column(name = "default_food_vat_rate", nullable = false, precision = 5, scale = 2)
    @Builder.Default
    private BigDecimal defaultFoodVatRate = new BigDecimal("8.00");

    @Column(name = "default_service_vat_rate", nullable = false, precision = 5, scale = 2)
    @Builder.Default
    private BigDecimal defaultServiceVatRate = new BigDecimal("8.00");

    @Enumerated(EnumType.STRING)
    @Column(name = "mock_mode", nullable = false, length = 40)
    @Builder.Default
    private MockProviderMode mockMode = MockProviderMode.SUCCESS;

    @Column(name = "timeout_ms", nullable = false)
    @Builder.Default
    private Integer timeoutMs = 10000;

    @Column(name = "updated_by", length = 50)
    private String updatedBy;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;
}
