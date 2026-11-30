package com.smart_cafe_ai.payment_service.controller;

import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.PageMeta;
import com.smart_cafe_ai.payment_service.dto.invoice_request.InvoiceRequestDtos.*;
import com.smart_cafe_ai.payment_service.enums.InvoiceRequestStatus;
import com.smart_cafe_ai.payment_service.security.SecurityUtils;
import com.smart_cafe_ai.payment_service.service.InvoiceRequestService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping({
        "/invoice-requests",
        "/api/v1/invoice-requests",
        "/invoices/vat-requests",
        "/api/v1/invoices/vat-requests"
})
@RequiredArgsConstructor
public class InvoiceRequestController {

    private final InvoiceRequestService invoiceRequestService;

    @GetMapping("/preview")
    public ResponseEntity<ApiResponse<InvoiceRequestPreviewResponse>> preview(
            @RequestParam(value = "payment_id", required = false) Long paymentIdSnake,
            @RequestParam(value = "paymentId", required = false) Long paymentIdCamel,
            @RequestParam(value = "order_id", required = false) Long orderIdSnake,
            @RequestParam(value = "orderId", required = false) Long orderIdCamel,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        Long paymentId = paymentIdSnake != null ? paymentIdSnake : paymentIdCamel;
        Long orderId = orderIdSnake != null ? orderIdSnake : orderIdCamel;
        InvoiceRequestPreviewResponse res = invoiceRequestService.getPreview(
                paymentId,
                orderId,
                tableSessionCode,
                invoiceAccessToken
        );
        return ResponseEntity.ok(ApiResponse.success(res));
    }

    @PostMapping
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> submit(
            @Valid @RequestBody SubmitInvoiceRequestDto request,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode
    ) {
        InvoiceRequestResponse res = invoiceRequestService.submitRequest(request, tableSessionCode);
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(res));
    }

    @PostMapping("/cashier")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> createByCashier(
            @Valid @RequestBody SubmitInvoiceRequestDto request
    ) {
        InvoiceRequestResponse res = invoiceRequestService.createByCashier(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(res));
    }

    @GetMapping("/me")
    public ResponseEntity<ApiResponse<List<InvoiceRequestResponse>>> getMyRequests(
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "size", defaultValue = "20") int size
    ) {
        String userId = SecurityUtils.getCurrentUserId();
        Page<InvoiceRequestResponse> result = invoiceRequestService.getMyRequests(
                userId,
                PageRequest.of(Math.max(0, page - 1), size)
        );
        return ResponseEntity.ok(ApiResponse.success(result.getContent(), buildMeta(page, size, result)));
    }

    @GetMapping("/by-payment/{paymentId:\\d+}")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> getByPayment(
            @PathVariable("paymentId") Long paymentId,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.getLatestByPayment(paymentId, tableSessionCode, invoiceAccessToken)
        ));
    }

    @GetMapping("/by-order/{orderId:\\d+}")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> getByOrder(
            @PathVariable("orderId") Long orderId,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.getLatestByOrder(orderId, tableSessionCode, invoiceAccessToken)
        ));
    }

    @GetMapping("/statistics")
    public ResponseEntity<ApiResponse<InvoiceStatisticsResponse>> getStatistics(
            @RequestParam(value = "branch_id", required = false) Integer branchIdSnake,
            @RequestParam(value = "branchId", required = false) Integer branchIdCamel,
            @RequestParam(value = "from_date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(value = "to_date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate
    ) {
        Integer branchId = branchIdSnake != null ? branchIdSnake : branchIdCamel;
        LocalDateTime from = fromDate != null ? fromDate.atStartOfDay() : null;
        LocalDateTime to = toDate != null ? toDate.atTime(LocalTime.MAX) : null;
        return ResponseEntity.ok(ApiResponse.success(invoiceRequestService.getStatistics(branchId, from, to)));
    }

    @GetMapping
    public ResponseEntity<ApiResponse<List<InvoiceRequestResponse>>> searchRequests(
            @RequestParam(value = "branch_id", required = false) Integer branchIdSnake,
            @RequestParam(value = "branchId", required = false) Integer branchIdCamel,
            @RequestParam(value = "status", required = false) InvoiceRequestStatus status,
            @RequestParam(value = "tax_code", required = false) String taxCodeSnake,
            @RequestParam(value = "taxCode", required = false) String taxCodeCamel,
            @RequestParam(value = "company_name", required = false) String companySnake,
            @RequestParam(value = "companyName", required = false) String companyCamel,
            @RequestParam(value = "transaction_code", required = false) String txnSnake,
            @RequestParam(value = "transactionCode", required = false) String txnCamel,
            @RequestParam(value = "q", required = false) String q,
            @RequestParam(value = "from_date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(value = "to_date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "size", defaultValue = "20") int size
    ) {
        Integer branchId = branchIdSnake != null ? branchIdSnake : branchIdCamel;
        String taxCode = taxCodeSnake != null ? taxCodeSnake : taxCodeCamel;
        String companyName = companySnake != null ? companySnake : companyCamel;
        String transactionCode = txnSnake != null ? txnSnake : txnCamel;
        LocalDateTime from = fromDate != null ? fromDate.atStartOfDay() : null;
        LocalDateTime to = toDate != null ? toDate.atTime(LocalTime.MAX) : null;

        Page<InvoiceRequestResponse> result = invoiceRequestService.searchRequests(
                branchId,
                status,
                taxCode,
                companyName,
                transactionCode,
                q,
                from,
                to,
                PageRequest.of(Math.max(0, page - 1), size, Sort.by(Sort.Direction.DESC, "requestedAt", "id"))
        );
        return ResponseEntity.ok(ApiResponse.success(result.getContent(), buildMeta(page, size, result)));
    }

    @GetMapping("/{id:\\d+}")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> getById(
            @PathVariable("id") Long id,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.getRequestById(id, tableSessionCode, invoiceAccessToken)
        ));
    }

    @PutMapping("/{id:\\d+}/supplement")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> supplement(
            @PathVariable("id") Long id,
            @Valid @RequestBody SupplementInvoiceRequestDto dto,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.supplementRequest(id, dto, tableSessionCode, invoiceAccessToken)
        ));
    }

    @PostMapping("/{id:\\d+}/cancel")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> cancel(
            @PathVariable("id") Long id,
            @RequestBody(required = false) Map<String, String> body,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        String reason = body != null ? body.get("reason") : null;
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.cancelRequest(id, reason, tableSessionCode, invoiceAccessToken)
        ));
    }

    @PostMapping("/{id:\\d+}/request-info")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> requestMoreInfo(
            @PathVariable("id") Long id,
            @Valid @RequestBody ReasonActionDto dto
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.requestAdditionalInformation(id, dto)
        ));
    }

    @PostMapping("/{id:\\d+}/reject")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> reject(
            @PathVariable("id") Long id,
            @Valid @RequestBody ReasonActionDto dto
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.rejectRequest(id, dto)
        ));
    }

    @PostMapping("/{id:\\d+}/process")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> processAndIssue(
            @PathVariable("id") Long id,
            @RequestBody(required = false) ProcessInvoiceRequestDto dto
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.processAndIssue(id, dto)
        ));
    }

    @PostMapping("/{id:\\d+}/retry")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> retry(
            @PathVariable("id") Long id,
            @RequestBody(required = false) ProcessInvoiceRequestDto dto
    ) {
        return ResponseEntity.ok(ApiResponse.success(
                invoiceRequestService.retryFailedIssue(id, dto)
        ));
    }

    @PostMapping("/{id:\\d+}/resend-email")
    public ResponseEntity<ApiResponse<InvoiceRequestResponse>> resendEmail(@PathVariable("id") Long id) {
        return ResponseEntity.ok(ApiResponse.success(invoiceRequestService.resendInvoiceEmail(id)));
    }

    private PageMeta buildMeta(int page, int size, Page<?> result) {
        return PageMeta.builder()
                .page(page)
                .size(size)
                .totalItems(result.getTotalElements())
                .totalPages(result.getTotalPages())
                .build();
    }
}
