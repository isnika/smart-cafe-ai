package com.smart_cafe_ai.payment_service.controller;

import com.smart_cafe_ai.payment_service.dto.ApiResponse;
import com.smart_cafe_ai.payment_service.dto.PageMeta;
import com.smart_cafe_ai.payment_service.dto.invoice.CreateInvoiceRequest;
import com.smart_cafe_ai.payment_service.dto.invoice.InvoiceResponse;
import com.smart_cafe_ai.payment_service.dto.invoice_request.InvoiceRequestDtos.InvoiceStatisticsResponse;
import com.smart_cafe_ai.payment_service.enums.InvoiceStatus;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import com.smart_cafe_ai.payment_service.security.SecurityUtils;
import com.smart_cafe_ai.payment_service.service.InvoiceRequestService;
import com.smart_cafe_ai.payment_service.service.InvoiceService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;

@Slf4j
@RestController
@RequestMapping({"/invoices", "/api/v1/invoices"})
@RequiredArgsConstructor
public class InvoiceController {

    private final InvoiceService invoiceService;
    private final InvoiceRequestService invoiceRequestService;

    @PostMapping({"", "/requests"})
    public ResponseEntity<ApiResponse<InvoiceResponse>> createInvoice(@Valid @RequestBody CreateInvoiceRequest request) {
        String currentUserId = SecurityUtils.getCurrentUserId();
        if (currentUserId == null) currentUserId = "GUEST_CUSTOMER";
        InvoiceResponse response = invoiceService.createInvoice(request, currentUserId);
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(response));
    }

    @GetMapping("/me")
    public ResponseEntity<ApiResponse<List<InvoiceResponse>>> getMyInvoices(
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "size", defaultValue = "20") int size
    ) {
        String currentUserId = SecurityUtils.getCurrentUserId();
        if (currentUserId == null) {
            throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập để xem hóa đơn của bạn", HttpStatus.UNAUTHORIZED);
        }
        int pageIndex = Math.max(0, page - 1);
        Page<InvoiceResponse> pageResult = invoiceService.getMyInvoices(
                currentUserId,
                PageRequest.of(pageIndex, size, Sort.by(Sort.Direction.DESC, "createdAt"))
        );

        PageMeta meta = PageMeta.builder()
                .page(page)
                .size(size)
                .totalItems(pageResult.getTotalElements())
                .totalPages(pageResult.getTotalPages())
                .build();

        return ResponseEntity.ok(ApiResponse.success(pageResult.getContent(), meta));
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

    @GetMapping("/lookup/{lookupCode}")
    public ResponseEntity<ApiResponse<InvoiceResponse>> lookupByCode(@PathVariable("lookupCode") String lookupCode) {
        return ResponseEntity.ok(ApiResponse.success(invoiceService.getInvoiceByLookupCode(lookupCode)));
    }

    @GetMapping("/{id:\\d+}")
    public ResponseEntity<ApiResponse<InvoiceResponse>> getInvoiceById(
            @PathVariable("id") Long id,
            @RequestParam(value = "lookup_code", required = false) String lookupCode,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        InvoiceResponse response = invoiceService.getInvoiceByIdSecured(
                id,
                lookupCode,
                tableSessionCode,
                invoiceAccessToken
        );
        return ResponseEntity.ok(ApiResponse.success(response));
    }

    @PostMapping("/{id:\\d+}/issue")
    public ResponseEntity<ApiResponse<InvoiceResponse>> issueInvoice(@PathVariable("id") Long id) {
        boolean isCashier = SecurityUtils.isCashierOperator();
        String currentUserId = SecurityUtils.getCurrentUserId();
        if (currentUserId == null) {
            throw new BusinessException("UNAUTHORIZED", "Vui lòng đăng nhập để thực hiện thao tác này", HttpStatus.UNAUTHORIZED);
        }
        InvoiceResponse response = invoiceService.issueInvoice(id, currentUserId, isCashier);
        return ResponseEntity.ok(ApiResponse.success(response));
    }

    @GetMapping
    public ResponseEntity<ApiResponse<List<InvoiceResponse>>> getInvoices(
            @RequestParam(value = "branch_id", required = false) Integer branchIdSnake,
            @RequestParam(value = "branchId", required = false) Integer branchIdCamel,
            @RequestParam(value = "status", required = false) InvoiceStatus status,
            @RequestParam(value = "order_id", required = false) Long orderIdSnake,
            @RequestParam(value = "orderId", required = false) Long orderIdCamel,
            @RequestParam(value = "payment_id", required = false) Long paymentIdSnake,
            @RequestParam(value = "paymentId", required = false) Long paymentIdCamel,
            @RequestParam(value = "q", required = false) String q,
            @RequestParam(value = "from_date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(value = "to_date", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "size", defaultValue = "20") int size,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        Integer branchId = branchIdSnake != null ? branchIdSnake : branchIdCamel;
        Long orderId = orderIdSnake != null ? orderIdSnake : orderIdCamel;
        Long paymentId = paymentIdSnake != null ? paymentIdSnake : paymentIdCamel;
        LocalDateTime from = fromDate != null ? fromDate.atStartOfDay() : null;
        LocalDateTime to = toDate != null ? toDate.atTime(LocalTime.MAX) : null;

        int pageIndex = Math.max(0, page - 1);
        Page<InvoiceResponse> pageResult = invoiceService.searchInvoicesSecured(
                branchId,
                status,
                orderId,
                paymentId,
                q,
                from,
                to,
                tableSessionCode,
                invoiceAccessToken,
                PageRequest.of(pageIndex, size, Sort.by(Sort.Direction.DESC, "createdAt"))
        );

        PageMeta meta = PageMeta.builder()
                .page(page)
                .size(size)
                .totalItems(pageResult.getTotalElements())
                .totalPages(pageResult.getTotalPages())
                .build();

        return ResponseEntity.ok(ApiResponse.success(pageResult.getContent(), meta));
    }

    @GetMapping("/{id:\\d+}/pdf")
    public ResponseEntity<byte[]> downloadInvoicePdf(
            @PathVariable("id") Long id,
            @RequestParam(value = "lookup_code", required = false) String lookupCode,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        byte[] pdfBytes = invoiceService.generateInvoicePdfSecured(
                id,
                lookupCode,
                tableSessionCode,
                invoiceAccessToken
        );

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_PDF);
        headers.setContentDispositionFormData("attachment", "invoice_" + id + ".pdf");
        headers.setContentLength(pdfBytes.length);

        return new ResponseEntity<>(pdfBytes, headers, HttpStatus.OK);
    }

    @GetMapping("/{id:\\d+}/xml")
    public ResponseEntity<byte[]> downloadInvoiceXml(
            @PathVariable("id") Long id,
            @RequestParam(value = "lookup_code", required = false) String lookupCode,
            @RequestHeader(value = "X-Table-Session-Code", required = false) String tableSessionCode,
            @RequestHeader(value = "X-Invoice-Access-Token", required = false) String invoiceAccessToken
    ) {
        byte[] xmlBytes = invoiceService.generateInvoiceXmlSecured(
                id,
                lookupCode,
                tableSessionCode,
                invoiceAccessToken
        );

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_XML);
        headers.setContentDispositionFormData("attachment", "invoice_" + id + ".xml");
        headers.setContentLength(xmlBytes.length);

        return new ResponseEntity<>(xmlBytes, headers, HttpStatus.OK);
    }
}
