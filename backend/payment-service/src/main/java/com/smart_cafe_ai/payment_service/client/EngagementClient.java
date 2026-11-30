package com.smart_cafe_ai.payment_service.client;

import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

import java.util.Map;

@FeignClient(name = "engagement-service", path = "/api/v1")
public interface EngagementClient {

    @PostMapping(
            value = "/internal/notifications/invoice-email",
            headers = {"X-Service-Key=${app.engagement-internal-api-key:smart-cafe-internal-engagement-key}"}
    )
    ApiResponse<Map<String, Object>> sendInvoiceEmail(@RequestBody InvoiceEmailPayload payload);

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    class InvoiceEmailPayload {
        private String eventId;
        private String userId;
        private String recipientEmail;
        private String purpose;
        private String subject;
        private String body;
        private String attachmentFilename;
        private String attachmentBase64;
        private String attachmentContentType;
        private String xmlFilename;
        private String xmlBase64;
    }
}
