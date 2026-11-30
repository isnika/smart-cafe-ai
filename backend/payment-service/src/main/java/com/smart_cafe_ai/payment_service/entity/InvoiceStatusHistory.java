package com.smart_cafe_ai.payment_service.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.smart_cafe_ai.payment_service.enums.InvoiceRequestStatus;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(
        name = "Invoice_Status_Histories",
        indexes = {
                @Index(name = "idx_inv_history_request", columnList = "invoice_request_id, created_at")
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InvoiceStatusHistory {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "invoice_request_id", nullable = false)
    @JsonIgnore
    private InvoiceRequest invoiceRequest;

    @Enumerated(EnumType.STRING)
    @Column(name = "previous_status", length = 30)
    private InvoiceRequestStatus previousStatus;

    @Enumerated(EnumType.STRING)
    @Column(name = "new_status", nullable = false, length = 30)
    private InvoiceRequestStatus newStatus;

    @Column(name = "action", length = 50)
    private String action;

    @Column(name = "changed_by", nullable = false, length = 50)
    private String changedBy;

    @Column(name = "changed_by_role", length = 30)
    private String changedByRole;

    @Column(name = "reason", length = 500)
    private String reason;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;
}
