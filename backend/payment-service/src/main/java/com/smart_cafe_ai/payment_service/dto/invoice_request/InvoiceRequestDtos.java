package com.smart_cafe_ai.payment_service.dto.invoice_request;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceResponse;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceDeliveryInfoResponse;
import com.smart_cafe_ai.payment_service.enums.InvoiceEmailStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceRequestStatus;
import com.smart_cafe_ai.payment_service.enums.MockProviderMode;
import com.smart_cafe_ai.payment_service.enums.PaymentMethod;
import com.smart_cafe_ai.payment_service.enums.PaymentStatus;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.InvoiceLineSnapshot;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

public final class InvoiceRequestDtos {

    private InvoiceRequestDtos() {
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class SubmitInvoiceRequestDto {
        @JsonAlias({"paymentId", "payment_id"})
        private Long paymentId;

        @JsonAlias({"orderId", "order_id"})
        private Long orderId;

        @NotBlank(message = "Tên doanh nghiệp là bắt buộc")
        @Size(max = 255, message = "Tên doanh nghiệp tối đa 255 ký tự")
        @JsonAlias({"companyName", "company_name"})
        private String companyName;

        @NotBlank(message = "Mã số thuế là bắt buộc")
        @Size(max = 20, message = "Mã số thuế tối đa 20 ký tự")
        @JsonAlias({"taxCode", "tax_code"})
        private String taxCode;

        @NotBlank(message = "Địa chỉ đăng ký kinh doanh là bắt buộc")
        @Size(max = 500, message = "Địa chỉ đăng ký kinh doanh tối đa 500 ký tự")
        @JsonAlias({"companyAddress", "company_address"})
        private String companyAddress;

        @Size(max = 255, message = "Họ và tên người mua tối đa 255 ký tự")
        @JsonAlias({"buyerName", "buyer_name"})
        private String buyerName;

        @NotBlank(message = "Email nhận hóa đơn là bắt buộc")
        @Size(max = 150, message = "Email tối đa 150 ký tự")
        private String email;

        @Size(max = 30, message = "Số điện thoại tối đa 30 ký tự")
        private String phone;

        @Size(max = 500, message = "Ghi chú tối đa 500 ký tự")
        private String note;

        @JsonAlias({"issueImmediately", "issue_immediately"})
        private Boolean issueImmediately;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class SupplementInvoiceRequestDto {
        @NotBlank(message = "Tên doanh nghiệp là bắt buộc")
        @Size(max = 255)
        @JsonAlias({"companyName", "company_name"})
        private String companyName;

        @NotBlank(message = "Mã số thuế là bắt buộc")
        @Size(max = 20)
        @JsonAlias({"taxCode", "tax_code"})
        private String taxCode;

        @NotBlank(message = "Địa chỉ đăng ký kinh doanh là bắt buộc")
        @Size(max = 500)
        @JsonAlias({"companyAddress", "company_address"})
        private String companyAddress;

        @Size(max = 255)
        @JsonAlias({"buyerName", "buyer_name"})
        private String buyerName;

        @NotBlank(message = "Email nhận hóa đơn là bắt buộc")
        @Size(max = 150)
        private String email;

        @Size(max = 30)
        private String phone;

        @Size(max = 500)
        private String note;

        private Long version;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ReasonActionDto {
        @NotBlank(message = "Vui lòng nhập lý do")
        @Size(max = 500, message = "Lý do tối đa 500 ký tự")
        private String reason;

        private Long version;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ProcessInvoiceRequestDto {
        private Long version;
        private String note;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class InvoiceStatusHistoryResponse {
        private Long id;
        private Long invoiceRequestId;
        private InvoiceRequestStatus previousStatus;
        private InvoiceRequestStatus newStatus;
        private String action;
        private String changedBy;
        private String changedByRole;
        private String reason;
        private LocalDateTime createdAt;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public static class InvoiceRequestResponse {
        private Long id;
        private String requestCode;
        private Long paymentId;
        private String paymentTransactionId;
        private PaymentMethod paymentMethod;
        private PaymentStatus paymentStatus;
        private LocalDateTime paidAt;
        private Integer branchId;
        private String branchName;
        private Long tableSessionId;
        private List<Long> orderIds;
        private List<String> orderCodes;
        private List<InvoiceDeliveryInfoResponse> deliveryInfos;
        private String customerId;
        private String companyName;
        private String taxCode;
        private String companyAddress;
        private String buyerName;
        private String email;
        private String phone;
        private String note;
        private BigDecimal subtotalAmount;
        private BigDecimal taxAmount;
        private BigDecimal totalAmount;
        private List<InvoiceLineSnapshot> items;
        private InvoiceRequestStatus status;
        private String rejectionReason;
        private String informationRequiredReason;
        private String failureReason;
        private InvoiceEmailStatus emailStatus;
        private LocalDateTime emailSentAt;
        private String emailLastError;
        private LocalDateTime requestedAt;
        private String acceptedBy;
        private String processedBy;
        private LocalDateTime processedAt;
        private LocalDateTime createdAt;
        private LocalDateTime updatedAt;
        private Long version;
        private String guestAccessToken;
        private InvoiceResponse invoice;
        private List<InvoiceStatusHistoryResponse> histories;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public static class InvoiceRequestPreviewResponse {
        private Long paymentId;
        private String paymentTransactionId;
        private PaymentMethod paymentMethod;
        private PaymentStatus paymentStatus;
        private LocalDateTime paidAt;
        private Integer branchId;
        private String branchName;
        private String sellerName;
        private String sellerTaxCode;
        private String sellerAddress;
        private Long tableSessionId;
        private List<Long> orderIds;
        private List<String> orderCodes;
        private List<InvoiceDeliveryInfoResponse> deliveryInfos;
        private BigDecimal subtotalAmount;
        private BigDecimal taxAmount;
        private BigDecimal totalAmount;
        private List<InvoiceLineSnapshot> items;
        private Boolean canSubmitRequest;
        private String eligibilityMessage;
        private InvoiceRequestResponse activeRequest;
        private InvoiceResponse existingInvoice;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class DailyInvoiceStat {
        private String date;
        private long requestCount;
        private long issuedCount;
        private BigDecimal subtotalAmount;
        private BigDecimal taxAmount;
        private BigDecimal totalAmount;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class BranchInvoiceStat {
        private Integer branchId;
        private String branchName;
        private long pendingCount;
        private long failedCount;
        private long issuedCount;
        private BigDecimal subtotalAmount;
        private BigDecimal taxAmount;
        private BigDecimal totalAmount;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class InvoiceStatisticsResponse {
        private Integer branchId;
        private long totalRequests;
        private long pendingCount;
        private long needInfoCount;
        private long processingCount;
        private long issuedRequestCount;
        private long failedCount;
        private long rejectedCount;
        private long cancelledCount;
        private long totalIssuedInvoices;
        private BigDecimal totalSubtotalAmount;
        private BigDecimal totalTaxAmount;
        private BigDecimal totalInvoiceAmount;
        private Map<String, Long> requestsByStatus;
        private List<DailyInvoiceStat> dailyStats;
        private List<BranchInvoiceStat> branchStats;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class InvoiceProviderConfigResponse {
        private Long id;
        private String providerCode;
        private String providerName;
        private Integer branchId;
        private Boolean enabled;
        private Boolean isActiveDefault;
        private Boolean credentialsConfigured;
        private String apiBaseUrl;
        private String sellerName;
        private String sellerTaxCode;
        private String sellerAddress;
        private String sellerPhone;
        private String sellerEmail;
        private String invoiceSymbol;
        private String templateCode;
        private BigDecimal defaultFoodVatRate;
        private BigDecimal defaultServiceVatRate;
        private MockProviderMode mockMode;
        private Integer timeoutMs;
        private String updatedBy;
        private LocalDateTime updatedAt;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class UpdateInvoiceProviderConfigRequest {
        private Boolean enabled;

        @JsonAlias({"isActiveDefault", "is_active_default"})
        private Boolean isActiveDefault;

        @JsonAlias({"apiBaseUrl", "api_base_url"})
        private String apiBaseUrl;

        @JsonAlias({"sellerName", "seller_name"})
        private String sellerName;

        @JsonAlias({"sellerTaxCode", "seller_tax_code"})
        private String sellerTaxCode;

        @JsonAlias({"sellerAddress", "seller_address"})
        private String sellerAddress;

        @JsonAlias({"sellerPhone", "seller_phone"})
        private String sellerPhone;

        @JsonAlias({"sellerEmail", "seller_email"})
        private String sellerEmail;

        @JsonAlias({"invoiceSymbol", "invoice_symbol"})
        private String invoiceSymbol;

        @JsonAlias({"templateCode", "template_code"})
        private String templateCode;

        @JsonAlias({"defaultFoodVatRate", "default_food_vat_rate"})
        private BigDecimal defaultFoodVatRate;

        @JsonAlias({"defaultServiceVatRate", "default_service_vat_rate"})
        private BigDecimal defaultServiceVatRate;

        @JsonAlias({"mockMode", "mock_mode"})
        private MockProviderMode mockMode;

        @JsonAlias({"timeoutMs", "timeout_ms"})
        private Integer timeoutMs;
    }
}
