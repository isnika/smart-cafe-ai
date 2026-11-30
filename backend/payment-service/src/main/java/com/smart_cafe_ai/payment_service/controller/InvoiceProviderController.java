package com.smart_cafe_ai.payment_service.controller;

import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.invoice_request.InvoiceRequestDtos.InvoiceProviderConfigResponse;
import com.smart_cafe_ai.payment_service.dto.invoice_request.InvoiceRequestDtos.UpdateInvoiceProviderConfigRequest;
import com.smart_cafe_ai.payment_service.service.InvoiceRequestService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping({
        "/invoice-providers",
        "/api/v1/invoice-providers",
        "/invoices/providers",
        "/api/v1/invoices/providers"
})
@RequiredArgsConstructor
public class InvoiceProviderController {

    private final InvoiceRequestService invoiceRequestService;

    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<List<InvoiceProviderConfigResponse>>> listProviders() {
        return ResponseEntity.ok(ApiResponse.success(invoiceRequestService.listProviderConfigs()));
    }

    @PutMapping("/{providerCode}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<InvoiceProviderConfigResponse>> updateProvider(
            @PathVariable("providerCode") String providerCode,
            @RequestBody UpdateInvoiceProviderConfigRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.updateProviderConfig(providerCode, request)
        ));
    }
}
