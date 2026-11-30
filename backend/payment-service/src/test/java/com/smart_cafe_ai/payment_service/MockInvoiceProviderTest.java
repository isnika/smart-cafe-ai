package com.smart_cafe_ai.payment_service;

import com.smart_cafe_ai.payment_service.entity.InvoiceProviderConfig;
import com.smart_cafe_ai.payment_service.enums.MockProviderMode;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderException;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderTimeoutException;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.*;
import com.smart_cafe_ai.payment_service.provider.impl.ExternalInvoiceProviders.MisaMeInvoiceProvider;
import com.smart_cafe_ai.payment_service.provider.impl.ExternalInvoiceProviders.ViettelSInvoiceProvider;
import com.smart_cafe_ai.payment_service.provider.impl.ExternalInvoiceProviders.VnptInvoiceProvider;
import com.smart_cafe_ai.payment_service.provider.impl.MockInvoiceProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class MockInvoiceProviderTest {

    private MockInvoiceProvider provider;

    @BeforeEach
    void setUp() {
        provider = new MockInvoiceProvider();
        provider.clearSimulatedLedger();
    }

    @Test
    void issueInvoice_successAndIdempotentByReference_andLookupMethodsWork() {
        InvoiceProviderConfig cfg = InvoiceProviderConfig.builder()
                .providerCode("MOCK")
                .mockMode(MockProviderMode.SUCCESS)
                .invoiceSymbol("1C26TAA")
                .templateCode("1/001")
                .build();

        ProviderIssueCommand cmd = ProviderIssueCommand.builder()
                .providerReference("ATTEMPT-REF-001")
                .invoiceRequestId(10L)
                .paymentId(100L)
                .branchId(1)
                .companyName("CÔNG TY TNHH SMART CAFE TEST")
                .taxCode("0312345678")
                .companyAddress("123 Nguyễn Huệ, Q1, TP.HCM")
                .email("ke-toan@smartcafe.vn")
                .invoiceSymbol("1C26TAA")
                .templateCode("1/001")
                .subtotalAmount(new BigDecimal("100000"))
                .taxAmount(new BigDecimal("8000"))
                .totalAmount(new BigDecimal("108000"))
                .config(cfg)
                .build();

        ProviderIssueResult first = provider.issueInvoice(cmd);
        assertNotNull(first.getInvoiceNumber());
        assertEquals("1C26TAA", first.getInvoiceSymbol());
        assertTrue(first.isSimulated());

        // Idempotent hit on same providerReference
        ProviderIssueResult second = provider.issueInvoice(cmd);
        assertEquals(first.getInvoiceNumber(), second.getInvoiceNumber());
        assertEquals(first.getLookupCode(), second.getLookupCode());

        // Status & reference lookup
        ProviderStatusResult status = provider.checkInvoiceStatus("ATTEMPT-REF-001", cfg);
        assertTrue(status.isExists());
        assertEquals("ISSUED", status.getStatus());

        assertTrue(provider.getInvoiceByReference("ATTEMPT-REF-001", cfg).isPresent());
        assertTrue(provider.getInvoiceInfo(first.getInvoiceNumber(), "1C26TAA", cfg).isPresent());
    }

    @Test
    void issueInvoice_failAndTimeoutModes_behaveDeterministicallyForReconciliation() {
        InvoiceProviderConfig failCfg = InvoiceProviderConfig.builder()
                .providerCode("MOCK")
                .mockMode(MockProviderMode.FAIL)
                .build();
        ProviderIssueCommand failCmd = ProviderIssueCommand.builder()
                .providerReference("REF-FAIL")
                .config(failCfg)
                .build();
        assertThrows(InvoiceProviderException.class, () -> provider.issueInvoice(failCmd));
        assertTrue(provider.getInvoiceByReference("REF-FAIL", failCfg).isEmpty());

        // Timeout WITHOUT issue -> reconciliation finds nothing
        InvoiceProviderConfig timeoutNoIssueCfg = InvoiceProviderConfig.builder()
                .providerCode("MOCK")
                .mockMode(MockProviderMode.TIMEOUT_WITHOUT_ISSUE)
                .build();
        ProviderIssueCommand timeoutNoIssueCmd = ProviderIssueCommand.builder()
                .providerReference("REF-TIMEOUT-EMPTY")
                .config(timeoutNoIssueCfg)
                .build();
        assertThrows(InvoiceProviderTimeoutException.class, () -> provider.issueInvoice(timeoutNoIssueCmd));
        assertTrue(provider.getInvoiceByReference("REF-TIMEOUT-EMPTY", timeoutNoIssueCfg).isEmpty());

        // Timeout AFTER issue -> reconciliation recovers issued invoice without duplicating!
        InvoiceProviderConfig timeoutIssuedCfg = InvoiceProviderConfig.builder()
                .providerCode("MOCK")
                .mockMode(MockProviderMode.TIMEOUT_ALREADY_ISSUED)
                .build();
        ProviderIssueCommand timeoutIssuedCmd = ProviderIssueCommand.builder()
                .providerReference("REF-TIMEOUT-ISSUED")
                .invoiceSymbol("1C26TAA")
                .templateCode("1/001")
                .config(timeoutIssuedCfg)
                .build();
        assertThrows(InvoiceProviderTimeoutException.class, () -> provider.issueInvoice(timeoutIssuedCmd));
        var reconciled = provider.getInvoiceByReference("REF-TIMEOUT-ISSUED", timeoutIssuedCfg);
        assertTrue(reconciled.isPresent());
        assertEquals("ISSUED", reconciled.get().getStatus());
        assertNotNull(reconciled.get().getInvoiceNumber());
    }

    @Test
    void renderPdfAndXml_includeSimulatedDisclaimerAndLineItems() {
        InvoicePdfModel model = InvoicePdfModel.builder()
                .invoiceId(99L)
                .invoiceNumber("0001005")
                .invoiceSymbol("1C26TAA")
                .templateCode("1/001")
                .invoiceType("ORIGINAL")
                .lookupCode("SIM-ABCD123456")
                .simulated(true)
                .issuedAt(LocalDateTime.of(2026, 11, 30, 12, 0))
                .sellerName("CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM")
                .sellerTaxCode("0318889999")
                .sellerAddress("TP. Hồ Chí Minh")
                .companyName("CÔNG TY CỔ PHẦN KHÁCH HÀNG")
                .buyerTaxCode("0101234567")
                .buyerAddress("Hà Nội")
                .buyerEmail("finance@client.vn")
                .paymentMethod("MoMo")
                .paymentId(55L)
                .subtotalAmount(new BigDecimal("100000"))
                .taxAmount(new BigDecimal("8000"))
                .totalAmount(new BigDecimal("108000"))
                .items(List.of(
                        InvoiceLineSnapshot.builder()
                                .lineNo(1)
                                .description("Cà phê sữa đá")
                                .unit("Ly")
                                .quantity(new BigDecimal("2"))
                                .unitPrice(new BigDecimal("50000"))
                                .subtotalAmount(new BigDecimal("100000"))
                                .vatRate(new BigDecimal("8"))
                                .vatAmount(new BigDecimal("8000"))
                                .totalAmount(new BigDecimal("108000"))
                                .build()
                ))
                .build();

        byte[] pdfBytes = provider.renderPdf(model);
        assertNotNull(pdfBytes);
        assertTrue(pdfBytes.length > 500);
        assertEquals("%PDF", new String(pdfBytes, 0, 4, StandardCharsets.US_ASCII));

        byte[] xmlBytes = provider.renderXml(model);
        String xml = new String(xmlBytes, StandardCharsets.UTF_8);
        assertTrue(xml.contains(MockInvoiceProvider.SIMULATED_DISCLAIMER_VI));
        assertTrue(xml.contains("khongCoGiaTriPhapLy=\"true\""));
        assertTrue(xml.contains("<MST>0101234567</MST>"));
        assertTrue(xml.contains("<TSuat>8%</TSuat>"));
    }

    @Test
    void adjustAndReplaceAndExternalUnconfiguredProviders_workCorrectly() {
        ProviderIssueResult adjusted = provider.adjustInvoice(ProviderAdjustCommand.builder()
                .providerReference("ADJ-REF-1")
                .originalInvoiceId(1L)
                .originalInvoiceNumber("0001001")
                .originalSymbol("1C26TAA")
                .reason("Hoàn tiền một phần")
                .adjustSubtotal(new BigDecimal("-20000"))
                .adjustTax(new BigDecimal("-1600"))
                .adjustTotal(new BigDecimal("-21600"))
                .build());
        assertNotNull(adjusted.getInvoiceNumber());

        ProviderIssueResult replaced = provider.replaceInvoice(ProviderReplaceCommand.builder()
                .originalInvoiceId(1L)
                .originalInvoiceNumber("0001001")
                .originalSymbol("1C26TAA")
                .reason("Thay thế hóa đơn bán lẻ sang hóa đơn VAT doanh nghiệp")
                .replacement(ProviderIssueCommand.builder()
                        .providerReference("REP-REF-1")
                        .invoiceSymbol("1C26TAA")
                        .templateCode("1/001")
                        .build())
                .build());
        assertNotNull(replaced.getInvoiceNumber());

        MisaMeInvoiceProvider misa = new MisaMeInvoiceProvider(provider);
        ViettelSInvoiceProvider viettel = new ViettelSInvoiceProvider(provider);
        VnptInvoiceProvider vnpt = new VnptInvoiceProvider(provider);

        assertFalse(misa.areCredentialsConfigured());
        assertFalse(viettel.areCredentialsConfigured());
        assertFalse(vnpt.areCredentialsConfigured());

        assertThrows(InvoiceProviderException.class, () -> misa.issueInvoice(ProviderIssueCommand.builder().build()));
        assertThrows(InvoiceProviderException.class, () -> viettel.issueInvoice(ProviderIssueCommand.builder().build()));
        assertThrows(InvoiceProviderException.class, () -> vnpt.issueInvoice(ProviderIssueCommand.builder().build()));
    }
}
