package com.smart_cafe_ai.payment_service.provider;

import com.smart_cafe_ai.payment_service.entity.InvoiceProviderConfig;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.*;

import java.util.Optional;

/**
 * Provider Pattern cho dịch vụ Hóa đơn điện tử VAT (MISA meInvoice, Viettel S-Invoice, VNPT Invoice, Mock).
 */
public interface InvoiceProvider {

    String providerCode();

    boolean areCredentialsConfigured();

    ProviderIssueResult issueInvoice(ProviderIssueCommand command);

    ProviderStatusResult checkInvoiceStatus(String providerReference, InvoiceProviderConfig config);

    Optional<ProviderInvoiceData> getInvoiceByReference(String providerReference, InvoiceProviderConfig config);

    Optional<ProviderInvoiceData> getInvoiceInfo(String invoiceNumber, String invoiceSymbol, InvoiceProviderConfig config);

    byte[] renderPdf(InvoicePdfModel model);

    byte[] renderXml(InvoicePdfModel model);

    ProviderIssueResult adjustInvoice(ProviderAdjustCommand command);

    ProviderIssueResult replaceInvoice(ProviderReplaceCommand command);
}
