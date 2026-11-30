package com.smart_cafe_ai.payment_service.provider.impl;

import com.smart_cafe_ai.payment_service.entity.InvoiceProviderConfig;
import com.smart_cafe_ai.payment_service.provider.InvoiceProvider;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderException;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Optional;

/**
 * Các adapter mở rộng theo Provider Pattern cho MISA meInvoice, Viettel S-Invoice, VNPT Invoice.
 * API Credentials được quản lý hoàn toàn qua Environment Variables; không tự suy diễn giao thức nhà cung cấp
 * hoặc giả lập hóa đơn có giá trị pháp lý khi chưa cấu hình tài khoản & tài liệu chính thức.
 */
public final class ExternalInvoiceProviders {

    private ExternalInvoiceProviders() {
    }

    private abstract static class BaseUnconfiguredExternalProvider implements InvoiceProvider {
        private final String code;
        private final String displayName;
        private final String envHint;
        private final MockInvoiceProvider fallbackRenderer;

        protected BaseUnconfiguredExternalProvider(
                String code,
                String displayName,
                String envHint,
                MockInvoiceProvider fallbackRenderer
        ) {
            this.code = code;
            this.displayName = displayName;
            this.envHint = envHint;
            this.fallbackRenderer = fallbackRenderer;
        }

        @Override
        public String providerCode() {
            return code;
        }

        protected void failNotConfigured() {
            throw new InvoiceProviderException(
                    "PROVIDER_NOT_CONFIGURED",
                    "Nhà cung cấp " + displayName + " chưa được cấu hình thông tin xác thực qua biến môi trường (" + envHint
                            + ") hoặc chưa kích hoạt kết nối API chính thức. Vui lòng sử dụng MOCK provider trong môi trường kiểm thử."
            );
        }

        @Override
        public ProviderIssueResult issueInvoice(ProviderIssueCommand command) {
            failNotConfigured();
            return null;
        }

        @Override
        public ProviderStatusResult checkInvoiceStatus(String providerReference, InvoiceProviderConfig config) {
            return ProviderStatusResult.builder()
                    .providerReference(providerReference)
                    .exists(false)
                    .status("UNCONFIGURED")
                    .build();
        }

        @Override
        public Optional<ProviderInvoiceData> getInvoiceByReference(String providerReference, InvoiceProviderConfig config) {
            return Optional.empty();
        }

        @Override
        public Optional<ProviderInvoiceData> getInvoiceInfo(String invoiceNumber, String invoiceSymbol, InvoiceProviderConfig config) {
            return Optional.empty();
        }

        @Override
        public byte[] renderPdf(InvoicePdfModel model) {
            return fallbackRenderer.renderPdf(model);
        }

        @Override
        public byte[] renderXml(InvoicePdfModel model) {
            return fallbackRenderer.renderXml(model);
        }

        @Override
        public ProviderIssueResult adjustInvoice(ProviderAdjustCommand command) {
            failNotConfigured();
            return null;
        }

        @Override
        public ProviderIssueResult replaceInvoice(ProviderReplaceCommand command) {
            failNotConfigured();
            return null;
        }
    }

    @Component
    public static class MisaMeInvoiceProvider extends BaseUnconfiguredExternalProvider {
        @Value("${EINVOICE_MISA_APP_ID:}")
        private String appId;
        @Value("${EINVOICE_MISA_TOKEN:}")
        private String token;

        public MisaMeInvoiceProvider(MockInvoiceProvider fallbackRenderer) {
            super("MISA_MEINVOICE", "MISA meInvoice", "EINVOICE_MISA_APP_ID, EINVOICE_MISA_TOKEN", fallbackRenderer);
        }

        @Override
        public boolean areCredentialsConfigured() {
            return appId != null && !appId.isBlank() && token != null && !token.isBlank();
        }
    }

    @Component
    public static class ViettelSInvoiceProvider extends BaseUnconfiguredExternalProvider {
        @Value("${EINVOICE_VIETTEL_USERNAME:}")
        private String username;
        @Value("${EINVOICE_VIETTEL_PASSWORD:}")
        private String password;

        public ViettelSInvoiceProvider(MockInvoiceProvider fallbackRenderer) {
            super("VIETTEL_SINVOICE", "Viettel S-Invoice", "EINVOICE_VIETTEL_USERNAME, EINVOICE_VIETTEL_PASSWORD", fallbackRenderer);
        }

        @Override
        public boolean areCredentialsConfigured() {
            return username != null && !username.isBlank() && password != null && !password.isBlank();
        }
    }

    @Component
    public static class VnptInvoiceProvider extends BaseUnconfiguredExternalProvider {
        @Value("${EINVOICE_VNPT_ACCOUNT:}")
        private String account;
        @Value("${EINVOICE_VNPT_ACPASS:}")
        private String acpass;

        public VnptInvoiceProvider(MockInvoiceProvider fallbackRenderer) {
            super("VNPT_INVOICE", "VNPT Invoice", "EINVOICE_VNPT_ACCOUNT, EINVOICE_VNPT_ACPASS", fallbackRenderer);
        }

        @Override
        public boolean areCredentialsConfigured() {
            return account != null && !account.isBlank() && acpass != null && !acpass.isBlank();
        }
    }
}
