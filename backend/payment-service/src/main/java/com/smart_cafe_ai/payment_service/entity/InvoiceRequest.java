package com.smart_cafe_ai.payment_service.entity;

import com.smart_cafe_ai.payment_service.enums.InvoiceEmailStatus;
import com.smart_cafe_ai.payment_service.enums.InvoiceRequestStatus;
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
        name = "Invoice_Requests",
        uniqueConstraints = {
                @UniqueConstraint(name = "uq_inv_req_code", columnNames = {"request_code"}),
                @UniqueConstraint(name = "uq_inv_req_active_payment", columnNames = {"active_payment_lock"})
        },
        indexes = {
                @Index(name = "idx_inv_req_branch_status", columnList = "branch_id, status, requested_at"),
                @Index(name = "idx_inv_req_payment", columnList = "payment_id"),
                @Index(name = "idx_inv_req_customer", columnList = "customer_id, created_at"),
                @Index(name = "idx_inv_req_tax_code", columnList = "tax_code")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InvoiceRequest {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "request_code", nullable = false, length = 40, unique = true)
    private String requestCode;

    @Column(name = "payment_id", nullable = false)
    private Long paymentId;

    @Column(name = "active_payment_lock", unique = true)
    private Long activePaymentLock;

    @Column(name = "branch_id", nullable = false)
    private Integer branchId;

    @Column(name = "table_session_id")
    private Long tableSessionId;

    @Column(name = "customer_id", length = 36)
    private String customerId;

    @Column(name = "guest_access_token_hash", length = 128)
    private String guestAccessTokenHash;

    @Column(name = "company_name", nullable = false, length = 255)
    private String companyName;

    @Column(name = "tax_code", nullable = false, length = 20)
    private String taxCode;

    @Column(name = "company_address", nullable = false, length = 500)
    private String companyAddress;

    @Column(name = "buyer_name", length = 255)
    private String buyerName;

    @Column(name = "email", nullable = false, length = 150)
    private String email;

    @Column(name = "phone", length = 30)
    private String phone;

    @Column(name = "note", length = 500)
    private String note;

    @Column(name = "subtotal_amount", nullable = false, precision = 15, scale = 0)
    private BigDecimal subtotalAmount;

    @Column(name = "tax_amount", nullable = false, precision = 15, scale = 0)
    private BigDecimal taxAmount;

    @Column(name = "total_amount", nullable = false, precision = 15, scale = 0)
    private BigDecimal totalAmount;

    @Lob
    @Column(name = "items_snapshot_json", nullable = false, columnDefinition = "LONGTEXT")
    private String itemsSnapshotJson;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 30)
    @Builder.Default
    private InvoiceRequestStatus status = InvoiceRequestStatus.PENDING;

    @Column(name = "rejection_reason", length = 500)
    private String rejectionReason;

    @Column(name = "information_required_reason", length = 500)
    private String informationRequiredReason;

    @Column(name = "failure_reason", length = 500)
    private String failureReason;

    @Column(name = "provider_attempt_ref", length = 100)
    private String providerAttemptRef;

    @Enumerated(EnumType.STRING)
    @Column(name = "email_status", nullable = false, length = 30)
    @Builder.Default
    private InvoiceEmailStatus emailStatus = InvoiceEmailStatus.NOT_SENT;

    @Column(name = "email_sent_at")
    private LocalDateTime emailSentAt;

    @Column(name = "email_last_error", length = 500)
    private String emailLastError;

    @Column(name = "requested_at", nullable = false)
    @Builder.Default
    private LocalDateTime requestedAt = LocalDateTime.now();

    @Column(name = "accepted_by", length = 50)
    private String acceptedBy;

    @Column(name = "processed_by", length = 50)
    private String processedBy;

    @Column(name = "processed_at")
    private LocalDateTime processedAt;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @Version
    @Column(name = "version", nullable = false)
    @Builder.Default
    private Long version = 0L;

    @OneToMany(mappedBy = "invoiceRequest", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("createdAt ASC, id ASC")
    @Builder.Default
    private List<InvoiceStatusHistory> histories = new ArrayList<>();

    @PrePersist
    @PreUpdate
    public void syncActivePaymentLock() {
        if (this.status != null && this.status.locksPayment()) {
            this.activePaymentLock = this.paymentId;
        } else {
            this.activePaymentLock = null;
        }
    }
}
