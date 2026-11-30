package com.smart_cafe_ai.payment_service.provider;

import com.smart_cafe_ai.payment_service.entity.InvoiceProviderConfig;
import com.smart_cafe_ai.payment_service.enums.MockProviderMode;
import com.smart_cafe_ai.payment_service.exception.BusinessException;
import com.smart_cafe_ai.payment_service.provider.impl.MockInvoiceProvider;
import com.smart_cafe_ai.payment_service.repository.InvoiceProviderConfigRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@Slf4j
@Component
public class InvoiceProviderRegistry {

    private final Map<String, InvoiceProvider> providersByCode;
    private final InvoiceProviderConfigRepository configRepository;

    public InvoiceProviderRegistry(
            List<InvoiceProvider> providers,
            InvoiceProviderConfigRepository configRepository
    ) {
        this.providersByCode = providers.stream()
                .collect(Collectors.toMap(InvoiceProvider::providerCode, Function.identity()));
        this.configRepository = configRepository;
    }

    @Transactional
    public List<InvoiceProviderConfig> ensureDefaultConfigs() {
        List<InvoiceProviderConfig> existing = configRepository.findAllByOrderByIdAsc();
        if (!existing.isEmpty()) {
            return existing;
        }
        List<InvoiceProviderConfig> defaults = List.of(
                InvoiceProviderConfig.builder()
                        .providerCode(MockInvoiceProvider.CODE)
                        .providerName("Mock E-Invoice Provider (Mô phỏng kiểm thử)")
                        .enabled(true)
                        .isActiveDefault(true)
                        .apiBaseUrl("mock://smartcafe-einvoice")
                        .sellerName("CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM")
                        .sellerTaxCode("0318889999")
                        .sellerAddress("68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh")
                        .sellerPhone("02838221199")
                        .sellerEmail("einvoice@smartcafe.vn")
                        .invoiceSymbol("1C26TAA")
                        .templateCode("1/001")
                        .defaultFoodVatRate(new BigDecimal("8.00"))
                        .defaultServiceVatRate(new BigDecimal("8.00"))
                        .mockMode(MockProviderMode.SUCCESS)
                        .timeoutMs(10000)
                        .build(),
                InvoiceProviderConfig.builder()
                        .providerCode("MISA_MEINVOICE")
                        .providerName("MISA meInvoice")
                        .enabled(false)
                        .isActiveDefault(false)
                        .apiBaseUrl("https://testapi.meinvoice.vn")
                        .sellerName("CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM")
                        .sellerTaxCode("0318889999")
                        .sellerAddress("68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh")
                        .sellerPhone("02838221199")
                        .sellerEmail("einvoice@smartcafe.vn")
                        .invoiceSymbol("1C26TMM")
                        .templateCode("1/001")
                        .defaultFoodVatRate(new BigDecimal("8.00"))
                        .defaultServiceVatRate(new BigDecimal("8.00"))
                        .mockMode(MockProviderMode.SUCCESS)
                        .timeoutMs(15000)
                        .build(),
                InvoiceProviderConfig.builder()
                        .providerCode("VIETTEL_SINVOICE")
                        .providerName("Viettel S-Invoice")
                        .enabled(false)
                        .isActiveDefault(false)
                        .apiBaseUrl("https://api-vinvoice.viettel.vn")
                        .sellerName("CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM")
                        .sellerTaxCode("0318889999")
                        .sellerAddress("68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh")
                        .sellerPhone("02838221199")
                        .sellerEmail("einvoice@smartcafe.vn")
                        .invoiceSymbol("1C26TVT")
                        .templateCode("1/001")
                        .defaultFoodVatRate(new BigDecimal("8.00"))
                        .defaultServiceVatRate(new BigDecimal("8.00"))
                        .mockMode(MockProviderMode.SUCCESS)
                        .timeoutMs(15000)
                        .build(),
                InvoiceProviderConfig.builder()
                        .providerCode("VNPT_INVOICE")
                        .providerName("VNPT Invoice")
                        .enabled(false)
                        .isActiveDefault(false)
                        .apiBaseUrl("https://portaltool-miennam.vnpt-invoice.com.vn")
                        .sellerName("CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM")
                        .sellerTaxCode("0318889999")
                        .sellerAddress("68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh")
                        .sellerPhone("02838221199")
                        .sellerEmail("einvoice@smartcafe.vn")
                        .invoiceSymbol("1C26TVP")
                        .templateCode("1/001")
                        .defaultFoodVatRate(new BigDecimal("8.00"))
                        .defaultServiceVatRate(new BigDecimal("8.00"))
                        .mockMode(MockProviderMode.SUCCESS)
                        .timeoutMs(15000)
                        .build()
        );
        return configRepository.saveAll(defaults);
    }

    @Transactional
    public InvoiceProviderConfig getActiveConfig() {
        ensureDefaultConfigs();
        return configRepository.findFirstByIsActiveDefaultTrueAndEnabledTrue()
                .or(() -> configRepository.findByProviderCode(MockInvoiceProvider.CODE))
                .orElseThrow(() -> new BusinessException(
                        "PROVIDER_CONFIG_MISSING",
                        "Chưa có nhà cung cấp hóa đơn điện tử nào được kích hoạt",
                        HttpStatus.SERVICE_UNAVAILABLE
                ));
    }

    public InvoiceProvider getProvider(String providerCode) {
        String code = providerCode != null ? providerCode.toUpperCase() : MockInvoiceProvider.CODE;
        InvoiceProvider provider = providersByCode.get(code);
        if (provider == null) {
            throw new BusinessException(
                    "UNKNOWN_PROVIDER",
                    "Không hỗ trợ nhà cung cấp hóa đơn điện tử: " + providerCode,
                    HttpStatus.BAD_REQUEST
            );
        }
        return provider;
    }
}
