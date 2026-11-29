package com.smart_cafe_ai.inventory_service.repository;

import com.smart_cafe_ai.inventory_service.entity.ProcessedEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

@Repository
public interface ProcessedEventRepository extends JpaRepository<ProcessedEvent, String> {
    boolean existsByEventId(String eventId);

    // The unique key serializes concurrent deliveries for the same order. It is
    // committed or rolled back together with all inventory changes.
    @Modifying
    @Query(value = "INSERT IGNORE INTO Processed_Events (event_id, event_type, source_service, processed_at) VALUES (:key, 'order.preparing', 'order-service', CURRENT_TIMESTAMP)", nativeQuery = true)
    int claimOrder(@Param("key") String key);
}
