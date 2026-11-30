package com.smart_cafe_ai.payment_service.provider;

import com.smart_cafe_ai.payment_service.entity.InvoiceProviderConfig;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

public final class ProviderModels {

    private ProviderModels() {
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class InvoiceLineSnapshot {
        private Integer lineNo;
        private Long orderId;
        private String orderCode;
        private Integer productId;
        private String description;
        private String unit;
        private BigDecimal quantity;
        private BigDecimal unitPrice;
        private BigDecimal subtotalAmount;
        private BigDecimal vatRate;
        private BigDecimal vatAmount;
        private BigDecimal totalAmount;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ProviderIssueCommand {
        private String providerReference;
        private Long invoiceRequestId;
        private Long paymentId;
        private Integer branchId;
        private String companyName;
        private String taxCode;
        private String companyAddress;
        private String buyerName;
        private String email;
        private String phone;
        private String note;
        private String sellerName;
        private String sellerTaxCode;
        private String sellerAddress;
        private String sellerPhone;
        private String invoiceSymbol;
        private String templateCode;
        private BigDecimal subtotalAmount;
        private BigDecimal taxAmount;
        private BigDecimal totalAmount;
        private List<InvoiceLineSnapshot> items;
        private InvoiceProviderConfig config;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ProviderReplaceCommand {
        private Long originalInvoiceId;
        private String originalInvoiceNumber;
        private String originalSymbol;
        private String reason;
        private ProviderIssueCommand replacement;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ProviderAdjustCommand {
        private String providerReference;
        private Long originalInvoiceId;
        private String originalInvoiceNumber;
        private String originalSymbol;
        private String reason;
        private BigDecimal adjustSubtotal;
        private BigDecimal adjustTax;
        private BigDecimal adjustTotal;
        private InvoiceProviderConfig config;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ProviderIssueResult {
        private String providerCode;
        private String providerReference;
        private String invoiceNumber;
        private String invoiceSymbol;
        private String templateCode;
        private String lookupCode;
        private String lookupUrl;
        private boolean simulated;
        private LocalDateTime issuedAt;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ProviderInvoiceData {
        private String providerCode;
        private String providerReference;
        private String invoiceNumber;
        private String invoiceSymbol;
        private String templateCode;
        private String lookupCode;
        private String lookupUrl;
        private String status;
        private boolean simulated;
        private LocalDateTime issuedAt;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ProviderStatusResult {
        private String providerReference;
        private boolean exists;
        private String status;
        private ProviderInvoiceData invoiceData;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class InvoicePdfModel {
        private Long invoiceId;
        private String invoiceNumber;
        private String invoiceSymbol;
        private String templateCode;
        private String invoiceType;
        private Long relatedInvoiceId;
        private String lookupCode;
        private String lookupUrl;
        private String providerName;
        private String providerReference;
        private boolean simulated;
        private LocalDateTime issuedAt;
        private String sellerName;
        private String sellerTaxCode;
        private String sellerAddress;
        private String sellerPhone;
        private String companyName;
        private String buyerName;
        private String buyerTaxCode;
        private String buyerAddress;
        private String buyerEmail;
        private String buyerPhone;
        private String paymentMethod;
        private Long paymentId;
        private List<String> orderCodes;
        private BigDecimal subtotalAmount;
        private BigDecimal taxAmount;
        private BigDecimal totalAmount;
        private List<InvoiceLineSnapshot> items;
    }
}
