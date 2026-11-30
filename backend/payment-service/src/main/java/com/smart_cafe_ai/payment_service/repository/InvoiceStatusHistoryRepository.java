package com.smart_cafe_ai.payment_service.repository;

import com.smart_cafe_ai.payment_service.entity.InvoiceStatusHistory;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface InvoiceStatusHistoryRepository extends JpaRepository<InvoiceStatusHistory, Long> {

    List<InvoiceStatusHistory> findByInvoiceRequestIdOrderByCreatedAtAscIdAsc(Long invoiceRequestId);
}
