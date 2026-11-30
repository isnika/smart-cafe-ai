package com.smart_cafe_ai.payment_service.repository;

import com.smart_cafe_ai.payment_service.entity.InvoiceRequest;
import com.smart_cafe_ai.payment_service.enums.InvoiceRequestStatus;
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
public interface InvoiceRequestRepository extends JpaRepository<InvoiceRequest, Long> {

    Optional<InvoiceRequest> findByRequestCode(String requestCode);

    Optional<InvoiceRequest> findByActivePaymentLock(Long paymentId);

    List<InvoiceRequest> findByPaymentIdOrderByIdDesc(Long paymentId);

    Page<InvoiceRequest> findByCustomerIdOrderByCreatedAtDesc(String customerId, Pageable pageable);

    long countByBranchIdAndStatus(Integer branchId, InvoiceRequestStatus status);

    long countByStatus(InvoiceRequestStatus status);

    @Query("""
            SELECT r FROM InvoiceRequest r
            LEFT JOIN Payment p ON p.id = r.paymentId
            WHERE (:branchId IS NULL OR r.branchId = :branchId)
              AND (:status IS NULL OR r.status = :status)
              AND (:fromDate IS NULL OR r.requestedAt >= :fromDate)
              AND (:toDate IS NULL OR r.requestedAt <= :toDate)
              AND (:taxCode IS NULL OR LOWER(r.taxCode) LIKE LOWER(CONCAT('%', :taxCode, '%')))
              AND (:companyName IS NULL OR LOWER(r.companyName) LIKE LOWER(CONCAT('%', :companyName, '%')))
              AND (:transactionCode IS NULL OR (
                  STR(r.paymentId) LIKE CONCAT('%', :transactionCode, '%')
                  OR LOWER(r.requestCode) LIKE LOWER(CONCAT('%', :transactionCode, '%'))
                  OR (p.transactionId IS NOT NULL AND LOWER(p.transactionId) LIKE LOWER(CONCAT('%', :transactionCode, '%')))
              ))
              AND (:q IS NULL OR (
                  LOWER(r.requestCode) LIKE LOWER(CONCAT('%', :q, '%'))
                  OR LOWER(r.companyName) LIKE LOWER(CONCAT('%', :q, '%'))
                  OR LOWER(r.taxCode) LIKE LOWER(CONCAT('%', :q, '%'))
                  OR LOWER(r.email) LIKE LOWER(CONCAT('%', :q, '%'))
                  OR STR(r.paymentId) LIKE CONCAT('%', :q, '%')
                  OR (p.transactionId IS NOT NULL AND LOWER(p.transactionId) LIKE LOWER(CONCAT('%', :q, '%')))
              ))
            """)
    Page<InvoiceRequest> searchRequests(
            @Param("branchId") Integer branchId,
            @Param("status") InvoiceRequestStatus status,
            @Param("taxCode") String taxCode,
            @Param("companyName") String companyName,
            @Param("transactionCode") String transactionCode,
            @Param("q") String q,
            @Param("fromDate") LocalDateTime fromDate,
            @Param("toDate") LocalDateTime toDate,
            Pageable pageable
    );

    @Query("""
            SELECT r FROM InvoiceRequest r
            WHERE (:branchId IS NULL OR r.branchId = :branchId)
              AND (:fromDate IS NULL OR r.requestedAt >= :fromDate)
              AND (:toDate IS NULL OR r.requestedAt <= :toDate)
            """)
    List<InvoiceRequest> findForStatistics(
            @Param("branchId") Integer branchId,
            @Param("fromDate") LocalDateTime fromDate,
            @Param("toDate") LocalDateTime toDate
    );
}
