package com.smart_cafe_ai.payment_service.repository;

import com.smart_cafe_ai.payment_service.entity.Invoice;
import com.smart_cafe_ai.payment_service.enums.InvoiceStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Repository
public interface InvoiceRepository extends JpaRepository<Invoice, Long> {

    Optional<Invoice> findByInvoiceNumber(String invoiceNumber);

    Optional<Invoice> findByLookupCode(String lookupCode);

    Optional<Invoice> findByProviderReference(String providerReference);

    Optional<Invoice> findFirstByInvoiceRequestIdOrderByIdDesc(Long invoiceRequestId);

    List<Invoice> findByPaymentIdOrderByIdDesc(Long paymentId);

    Page<Invoice> findByStatus(InvoiceStatus status, Pageable pageable);

    Page<Invoice> findByCreatedBy(String createdBy, Pageable pageable);

    @Query("SELECT i FROM Invoice i WHERE i.createdBy = :createdBy OR i.createdBy IS NULL")
    Page<Invoice> findByCreatedByOrCreatedByIsNull(@Param("createdBy") String createdBy, Pageable pageable);

    @Query("SELECT DISTINCT i FROM Invoice i JOIN i.orders io WHERE io.orderId = :orderId AND io.isActive = true AND (:status IS NULL OR i.status = :status)")
    Page<Invoice> findActiveByOrderIdAndStatus(
            @Param("orderId") Long orderId,
            @Param("status") InvoiceStatus status,
            Pageable pageable
    );

    @Query("""
            SELECT i FROM Invoice i
            WHERE (:branchId IS NULL OR i.branchId = :branchId)
              AND (:status IS NULL OR i.status = :status)
              AND (:paymentId IS NULL OR i.paymentId = :paymentId)
              AND (:fromDate IS NULL OR COALESCE(i.issuedAt, i.createdAt) >= :fromDate)
              AND (:toDate IS NULL OR COALESCE(i.issuedAt, i.createdAt) <= :toDate)
              AND (:q IS NULL OR (
                  (i.invoiceNumber IS NOT NULL AND LOWER(i.invoiceNumber) LIKE LOWER(CONCAT('%', :q, '%')))
                  OR (i.lookupCode IS NOT NULL AND LOWER(i.lookupCode) LIKE LOWER(CONCAT('%', :q, '%')))
                  OR (i.buyerName IS NOT NULL AND LOWER(i.buyerName) LIKE LOWER(CONCAT('%', :q, '%')))
                  OR (i.companyName IS NOT NULL AND LOWER(i.companyName) LIKE LOWER(CONCAT('%', :q, '%')))
                  OR (i.buyerTaxCode IS NOT NULL AND LOWER(i.buyerTaxCode) LIKE LOWER(CONCAT('%', :q, '%')))
              ))
            """)
    Page<Invoice> searchInvoices(
            @Param("branchId") Integer branchId,
            @Param("status") InvoiceStatus status,
            @Param("paymentId") Long paymentId,
            @Param("q") String q,
            @Param("fromDate") LocalDateTime fromDate,
            @Param("toDate") LocalDateTime toDate,
            Pageable pageable
    );

    @Query("""
            SELECT i FROM Invoice i
            WHERE i.status IN (com.smart_cafe_ai.payment_service.enums.InvoiceStatus.Issued, com.smart_cafe_ai.payment_service.enums.InvoiceStatus.Adjusted)
              AND (:branchId IS NULL OR i.branchId = :branchId)
              AND (:fromDate IS NULL OR COALESCE(i.issuedAt, i.createdAt) >= :fromDate)
              AND (:toDate IS NULL OR COALESCE(i.issuedAt, i.createdAt) <= :toDate)
            """)
    List<Invoice> findIssuedForStatistics(
            @Param("branchId") Integer branchId,
            @Param("fromDate") LocalDateTime fromDate,
            @Param("toDate") LocalDateTime toDate
    );
}
