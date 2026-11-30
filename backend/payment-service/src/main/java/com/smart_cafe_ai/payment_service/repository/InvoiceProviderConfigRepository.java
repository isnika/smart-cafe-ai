package com.smart_cafe_ai.payment_service.repository;

import com.smart_cafe_ai.payment_service.entity.InvoiceProviderConfig;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface InvoiceProviderConfigRepository extends JpaRepository<InvoiceProviderConfig, Long> {

    Optional<InvoiceProviderConfig> findByProviderCode(String providerCode);

    Optional<InvoiceProviderConfig> findFirstByIsActiveDefaultTrueAndEnabledTrue();

    List<InvoiceProviderConfig> findAllByOrderByIdAsc();
}
