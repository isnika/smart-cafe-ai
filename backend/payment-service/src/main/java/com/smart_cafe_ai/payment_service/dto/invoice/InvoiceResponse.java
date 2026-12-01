package com.smart_cafe_ai.payment_service.dto.invoice;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.smart_cafe_ai.payment_service.enums.InvoiceEmailStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceRelationType;
import com.smart_cafe_ai.payment_service.enums.InvoiceStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceType;
import com.smart_cafe_ai.payment_service.enums.PaymentMethod;
import com.smart_cafe_ai.payment_service.enums.PaymentStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class InvoiceResponse {

    private Long id;
    private Long invoiceRequestId;
    private Integer branchId;
    private Long orderId;
    private String invoiceNumber;
    private String symbol;
    private String templateCode;
    private String companyName;
    private String buyerName;
    private String buyerTaxCode;
    private String buyerAddress;
    private String email;
    private String buyerPhone;
    private String sellerName;
    private String sellerTaxCode;
    private String sellerAddress;
    private String sellerPhone;
    private BigDecimal subtotalAmount;
    private BigDecimal vatRate;
    private BigDecimal vatAmount;
    private BigDecimal totalAmount;
    private BigDecimal grossAmount;
    private BigDecimal discountAmount;
    private BigDecimal deliveryFee;
    private String lookupCode;
    private String lookupUrl;
    private String providerName;
    private String providerReference;
    private InvoiceType invoiceType;
    private Boolean isSimulated;
    private String pdfUrl;
    private String xmlUrl;
    private InvoiceStatus status;
    private Long relatedInvoiceId;
    private InvoiceRelationType relationType;
    private InvoiceEmailStatus emailStatus;
    private LocalDateTime emailSentAt;
    private String emailLastError;
    private Long paymentId;
    private PaymentMethod paymentMethod;
    private PaymentStatus paymentStatus;
    private LocalDateTime paidAt;
    private String issuedBy;
    private String createdBy;
    private LocalDateTime issuedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private List<InvoiceOrderRefResponse> orders;
    private List<InvoiceDeliveryInfoResponse> deliveryInfos;
    private List<InvoiceItemResponse> items;
}
