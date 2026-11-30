package com.smart_cafe_ai.payment_service.service;

import com.smart_cafe_ai.payment_service.dto.invoice_request.InvoiceRequestDtos.*;
import com.smart_cafe_ai.payment_service.enums.InvoiceRequestStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

import java.time.LocalDateTime;
import java.util.List;

public interface InvoiceRequestService {

    InvoiceRequestPreviewResponse getPreview(
            Long paymentId,
            Long orderId,
            String tableSessionCode,
            String invoiceAccessToken
    );

    InvoiceRequestResponse submitRequest(
            SubmitInvoiceRequestDto dto,
            String tableSessionCode
    );

    InvoiceRequestResponse createByCashier(SubmitInvoiceRequestDto dto);

    InvoiceRequestResponse getRequestById(
            Long id,
            String tableSessionCode,
            String invoiceAccessToken
    );

    InvoiceRequestResponse getLatestByPayment(
            Long paymentId,
            String tableSessionCode,
            String invoiceAccessToken
    );

    InvoiceRequestResponse getLatestByOrder(
            Long orderId,
            String tableSessionCode,
            String invoiceAccessToken
    );

    Page<InvoiceRequestResponse> getMyRequests(String customerId, Pageable pageable);

    Page<InvoiceRequestResponse> searchRequests(
            Integer requestedBranchId,
            InvoiceRequestStatus status,
            String taxCode,
            String companyName,
            String transactionCode,
            String q,
            LocalDateTime fromDate,
            LocalDateTime toDate,
            Pageable pageable
    );

    InvoiceRequestResponse supplementRequest(
            Long id,
            SupplementInvoiceRequestDto dto,
            String tableSessionCode,
            String invoiceAccessToken
    );

    InvoiceRequestResponse cancelRequest(
            Long id,
            String reason,
            String tableSessionCode,
            String invoiceAccessToken
    );

    InvoiceRequestResponse requestAdditionalInformation(Long id, ReasonActionDto dto);

    InvoiceRequestResponse rejectRequest(Long id, ReasonActionDto dto);

    InvoiceRequestResponse processAndIssue(Long id, ProcessInvoiceRequestDto dto);

    InvoiceRequestResponse retryFailedIssue(Long id, ProcessInvoiceRequestDto dto);

    InvoiceRequestResponse resendInvoiceEmail(Long id);

    InvoiceStatisticsResponse getStatistics(
            Integer requestedBranchId,
            LocalDateTime fromDate,
            LocalDateTime toDate
    );

    List<InvoiceProviderConfigResponse> listProviderConfigs();

    InvoiceProviderConfigResponse updateProviderConfig(String providerCode, UpdateInvoiceProviderConfigRequest dto);
}
