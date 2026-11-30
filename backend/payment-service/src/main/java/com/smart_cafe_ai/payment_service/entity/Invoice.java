package com.smart_cafe_ai.payment_service.entity;

import com.smart_cafe_ai.payment_service.enums.InvoiceEmailStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceRelationType;
import com.smart_cafe_ai.payment_service.enums.InvoiceStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceType;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(
        name = "Invoices",
        uniqueConstraints = {
                @UniqueConstraint(name = "uq_invoices_active_orig_payment", columnNames = {"active_original_payment_lock"})
        },
        indexes = {
                @Index(name = "idx_invoices_status", columnList = "status, created_at"),
                @Index(name = "idx_invoices_branch", columnList = "branch_id, created_at"),
                @Index(name = "idx_invoices_payment", columnList = "payment_id")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Invoice {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "invoice_request_id")
    private Long invoiceRequestId;

    @Column(name = "payment_id")
    private Long paymentId;

    @Column(name = "branch_id")
    private Integer branchId;

    @Column(name = "invoice_number", length = 50, unique = true)
    private String invoiceNumber;

    @Column(name = "symbol", length = 20)
    private String symbol;

    @Column(name = "template_code", length = 20)
    private String templateCode;

    @Column(name = "company_name", length = 255)
    private String companyName;

    @Column(name = "buyer_name", nullable = false, length = 255)
    private String buyerName;

    @Column(name = "buyer_tax_code", length = 20)
    private String buyerTaxCode;

    @Column(name = "buyer_address", length = 255)
    private String buyerAddress;

    @Column(name = "email", length = 100)
    private String email;

    @Column(name = "buyer_phone", length = 30)
    private String buyerPhone;

    @Column(name = "seller_name", length = 255)
    private String sellerName;

    @Column(name = "seller_tax_code", length = 30)
    private String sellerTaxCode;

    @Column(name = "seller_address", length = 500)
    private String sellerAddress;

    @Column(name = "seller_phone", length = 30)
    private String sellerPhone;

    @Column(name = "subtotal_amount", nullable = false, precision = 15, scale = 0)
    private BigDecimal subtotalAmount;

    @Column(name = "vat_rate", nullable = false, precision = 5, scale = 2)
    @Builder.Default
    private BigDecimal vatRate = new BigDecimal("8.00");

    @Column(name = "vat_amount", nullable = false, precision = 15, scale = 0)
    private BigDecimal vatAmount;

    @Column(name = "total_amount", nullable = false, precision = 15, scale = 0)
    private BigDecimal totalAmount;

    @Column(name = "lookup_code", length = 100)
    private String lookupCode;

    @Column(name = "provider_name", length = 50)
    private String providerName;

    @Column(name = "provider_reference", length = 100, unique = true)
    private String providerReference;

    @Enumerated(EnumType.STRING)
    @Column(name = "invoice_type", length = 30)
    @Builder.Default
    private InvoiceType invoiceType = InvoiceType.ORIGINAL;

    @Column(name = "pdf_url", length = 255)
    private String pdfUrl;

    @Column(name = "xml_url", length = 255)
    private String xmlUrl;

    @Column(name = "lookup_url", length = 255)
    private String lookupUrl;

    @Column(name = "is_simulated", nullable = false)
    @Builder.Default
    private Boolean isSimulated = true;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 20)
    @Builder.Default
    private InvoiceStatus status = InvoiceStatus.Requested;

    @Column(name = "related_invoice_id")
    private Long relatedInvoiceId;

    @Enumerated(EnumType.STRING)
    @Column(name = "relation_type", length = 20)
    private InvoiceRelationType relationType;

    @Enumerated(EnumType.STRING)
    @Column(name = "email_status", nullable = false, length = 30)
    @Builder.Default
    private InvoiceEmailStatus emailStatus = InvoiceEmailStatus.NOT_SENT;

    @Column(name = "email_sent_at")
    private LocalDateTime emailSentAt;

    @Column(name = "email_last_error", length = 500)
    private String emailLastError;

    @Column(name = "issued_at")
    private LocalDateTime issuedAt;

    @Column(name = "issued_by", length = 50)
    private String issuedBy;

    @Column(name = "created_by", length = 50)
    private String createdBy;

    @Column(name = "active_original_payment_lock", unique = true)
    private Long activeOriginalPaymentLock;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @OneToMany(mappedBy = "invoice", cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private List<InvoiceItem> items = new ArrayList<>();

    @OneToMany(mappedBy = "invoice", cascade = CascadeType.ALL, orphanRemoval = true)
    @Builder.Default
    private List<InvoiceOrder> orders = new ArrayList<>();

    @PrePersist
    @PreUpdate
    public void syncActiveOriginalLock() {
        boolean isActiveOriginal = this.paymentId != null
                && this.relatedInvoiceId == null
                && (this.status == InvoiceStatus.Issued || this.status == InvoiceStatus.Adjusted);
        this.activeOriginalPaymentLock = isActiveOriginal ? this.paymentId : null;
    }
}
