package com.smart_cafe_ai.payment_service.provider.impl;

import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.FontFactory;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.BaseFont;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import com.smart_cafe_ai.payment_service.entity.InvoiceProviderConfig;
import com.smart_cafe_ai.payment_service.enums.MockProviderMode;
import com.smart_cafe_ai.payment_service.provider.InvoiceProvider;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderException;
import com.smart_cafe_ai.payment_service.provider.InvoiceProviderTimeoutException;
import com.smart_cafe_ai.payment_service.provider.ProviderModels.*;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.text.NumberFormat;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * MockInvoiceProvider phục vụ kiểm thử đầy đủ nghiệp vụ:
 * - Phát hành thành công / thất bại / timeout chưa phát hành / timeout nhưng đã phát hành bên NCC (đối soát chống trùng).
 * - Sinh PDF & XML minh họa có ghi rõ "HÓA ĐƠN MÔ PHỎNG – KHÔNG CÓ GIÁ TRỊ PHÁP LÝ".
 */
@Slf4j
@Component
public class MockInvoiceProvider implements InvoiceProvider {

    public static final String CODE = "MOCK";
    public static final String SIMULATED_DISCLAIMER_VI = "HÓA ĐƠN MÔ PHỎNG – KHÔNG CÓ GIÁ TRỊ PHÁP LÝ";
    public static final String SIMULATED_DISCLAIMER_ASCII = "HOA DON MO PHONG - KHONG CO GIA TRI PHAP LY";

    private static final String[] UNICODE_FONT_CANDIDATES = {
            "/usr/share/fonts/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/TTF/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/tahoma.ttf"
    };

    private final AtomicLong sequence = new AtomicLong(1000L);
    private final Map<String, ProviderInvoiceData> issuedByRef = new ConcurrentHashMap<>();
    private final Map<String, ProviderInvoiceData> issuedByNumber = new ConcurrentHashMap<>();

    @Override
    public String providerCode() {
        return CODE;
    }

    @Override
    public boolean areCredentialsConfigured() {
        return true;
    }

    @Override
    public ProviderIssueResult issueInvoice(ProviderIssueCommand command) {
        String ref = command.getProviderReference();
        if (ref != null && issuedByRef.containsKey(ref)) {
            ProviderInvoiceData existing = issuedByRef.get(ref);
            log.info("MockInvoiceProvider idempotent hit for reference {}", ref);
            return toIssueResult(existing);
        }

        MockProviderMode mode = resolveMode(command.getConfig(), command.getNote());
        return switch (mode) {
            case FAIL -> throw new InvoiceProviderException(
                    "PROVIDER_ISSUE_FAILED",
                    "Nhà cung cấp hóa đơn mô phỏng từ chối phát hành (chế độ kiểm thử FAIL)"
            );
            case TIMEOUT_WITHOUT_ISSUE -> throw new InvoiceProviderTimeoutException(
                    "Quá thời gian chờ phản hồi từ nhà cung cấp hóa đơn (TIMEOUT_WITHOUT_ISSUE)"
            );
            case TIMEOUT_ALREADY_ISSUED -> {
                // Giả lập trường hợp nhà cung cấp ĐÃ cấp số hóa đơn nhưng kết nối mạng bị đứt trước khi trả kết quả
                ProviderInvoiceData issued = createAndStoreRecord(
                        ref,
                        command.getInvoiceSymbol(),
                        command.getTemplateCode()
                );
                log.warn("MockInvoiceProvider simulated timeout AFTER issuing invoice {} for ref {}",
                        issued.getInvoiceNumber(), ref);
                throw new InvoiceProviderTimeoutException(
                        "Quá thời gian chờ phản hồi từ nhà cung cấp hóa đơn (TIMEOUT_ALREADY_ISSUED)"
                );
            }
            case SUCCESS -> {
                ProviderInvoiceData issued = createAndStoreRecord(
                        ref,
                        command.getInvoiceSymbol(),
                        command.getTemplateCode()
                );
                yield toIssueResult(issued);
            }
        };
    }

    @Override
    public ProviderStatusResult checkInvoiceStatus(String providerReference, InvoiceProviderConfig config) {
        ProviderInvoiceData found = providerReference != null ? issuedByRef.get(providerReference) : null;
        return ProviderStatusResult.builder()
                .providerReference(providerReference)
                .exists(found != null)
                .status(found != null ? found.getStatus() : "NOT_FOUND")
                .invoiceData(found)
                .build();
    }

    @Override
    public Optional<ProviderInvoiceData> getInvoiceByReference(String providerReference, InvoiceProviderConfig config) {
        if (providerReference == null || providerReference.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(issuedByRef.get(providerReference));
    }

    @Override
    public Optional<ProviderInvoiceData> getInvoiceInfo(String invoiceNumber, String invoiceSymbol, InvoiceProviderConfig config) {
        if (invoiceNumber == null || invoiceNumber.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(issuedByNumber.get(invoiceNumber));
    }

    @Override
    public ProviderIssueResult adjustInvoice(ProviderAdjustCommand command) {
        String ref = command.getProviderReference() != null
                ? command.getProviderReference()
                : "ADJ-" + UUID.randomUUID();
        if (issuedByRef.containsKey(ref)) {
            return toIssueResult(issuedByRef.get(ref));
        }
        String symbol = command.getOriginalSymbol() != null ? command.getOriginalSymbol() : "1C26TAA";
        String template = command.getConfig() != null && command.getConfig().getTemplateCode() != null
                ? command.getConfig().getTemplateCode()
                : "1/001";
        ProviderInvoiceData data = createAndStoreRecord(ref, symbol, template);
        return toIssueResult(data);
    }

    @Override
    public ProviderIssueResult replaceInvoice(ProviderReplaceCommand command) {
        return issueInvoice(command.getReplacement());
    }

    @Override
    public byte[] renderPdf(InvoicePdfModel model) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document document = new Document(PageSize.A4, 36, 36, 36, 36);
        try {
            PdfWriter.getInstance(document, out);
            document.open();

            BaseFont unicodeBase = loadUnicodeBaseFont();
            boolean hasUnicode = unicodeBase != null;

            Font warningFont = hasUnicode
                    ? new Font(unicodeBase, 11, Font.BOLD, new Color(180, 35, 24))
                    : FontFactory.getFont(FontFactory.HELVETICA_BOLD, 11, new Color(180, 35, 24));
            Font titleFont = hasUnicode
                    ? new Font(unicodeBase, 16, Font.BOLD)
                    : FontFactory.getFont(FontFactory.HELVETICA_BOLD, 16);
            Font boldFont = hasUnicode
                    ? new Font(unicodeBase, 10, Font.BOLD)
                    : FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10);
            Font normalFont = hasUnicode
                    ? new Font(unicodeBase, 10, Font.NORMAL)
                    : FontFactory.getFont(FontFactory.HELVETICA, 10);
            Font smallFont = hasUnicode
                    ? new Font(unicodeBase, 9, Font.ITALIC, Color.DARK_GRAY)
                    : FontFactory.getFont(FontFactory.HELVETICA_OBLIQUE, 9, Color.DARK_GRAY);

            // Banner bắt buộc: HÓA ĐƠN MÔ PHỎNG – KHÔNG CÓ GIÁ TRỊ PHÁP LÝ
            PdfPTable banner = new PdfPTable(1);
            banner.setWidthPercentage(100);
            PdfPCell bannerCell = new PdfPCell(new Phrase(
                    txt(SIMULATED_DISCLAIMER_VI + " (SIMULATED VAT INVOICE - NO LEGAL VALIDITY)", hasUnicode),
                    warningFont
            ));
            bannerCell.setHorizontalAlignment(Element.ALIGN_CENTER);
            bannerCell.setBackgroundColor(new Color(254, 242, 242));
            bannerCell.setBorderColor(new Color(220, 38, 38));
            bannerCell.setPadding(8f);
            banner.addCell(bannerCell);
            banner.setSpacingAfter(12f);
            document.add(banner);

            Paragraph title = new Paragraph(txt("HÓA ĐƠN GIÁ TRỊ GIA TĂNG (MÔ PHỎNG)", hasUnicode), titleFont);
            title.setAlignment(Element.ALIGN_CENTER);
            document.add(title);

            String issuedStr = model.getIssuedAt() != null
                    ? DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss").format(model.getIssuedAt())
                    : "Chưa phát hành";
            Paragraph meta = new Paragraph(txt(
                    "Mẫu số: " + safe(model.getTemplateCode(), "1/001")
                            + "  |  Ký hiệu: " + safe(model.getInvoiceSymbol(), "1C26TAA")
                            + "  |  Số: " + safe(model.getInvoiceNumber(), "DRAFT")
                            + "\nNgày lập: " + issuedStr
                            + "  |  Loại HĐ: " + safe(model.getInvoiceType(), "ORIGINAL")
                            + "  |  Mã tra cứu: " + safe(model.getLookupCode(), "N/A"),
                    hasUnicode
            ), normalFont);
            meta.setAlignment(Element.ALIGN_CENTER);
            meta.setSpacingAfter(14f);
            document.add(meta);

            // Thông tin đơn vị bán & người mua
            PdfPTable parties = new PdfPTable(1);
            parties.setWidthPercentage(100);
            addInfoRow(parties, txt("Đơn vị bán hàng: ", hasUnicode), txt(safe(model.getSellerName(), "CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM"), hasUnicode), boldFont, normalFont);
            addInfoRow(parties, txt("Mã số thuế đơn vị bán: ", hasUnicode), txt(safe(model.getSellerTaxCode(), "0318889999"), hasUnicode), boldFont, normalFont);
            addInfoRow(parties, txt("Địa chỉ đơn vị bán: ", hasUnicode), txt(safe(model.getSellerAddress(), "TP. Hồ Chí Minh"), hasUnicode), boldFont, normalFont);
            addInfoRow(parties, txt("Tên đơn vị mua: ", hasUnicode), txt(safe(model.getCompanyName(), safe(model.getBuyerName(), "Khách lẻ")), hasUnicode), boldFont, normalFont);
            addInfoRow(parties, txt("Mã số thuế người mua: ", hasUnicode), txt(safe(model.getBuyerTaxCode(), "Không có (Khách lẻ)"), hasUnicode), boldFont, normalFont);
            addInfoRow(parties, txt("Người mua hàng: ", hasUnicode), txt(safe(model.getBuyerName(), "-"), hasUnicode), boldFont, normalFont);
            addInfoRow(parties, txt("Địa chỉ đăng ký kinh doanh: ", hasUnicode), txt(safe(model.getBuyerAddress(), "-"), hasUnicode), boldFont, normalFont);
            addInfoRow(parties, txt("Email nhận hóa đơn: ", hasUnicode), txt(safe(model.getBuyerEmail(), "-"), hasUnicode), boldFont, normalFont);
            addInfoRow(parties, txt("Hình thức thanh toán: ", hasUnicode),
                    txt(safe(model.getPaymentMethod(), "Chuyển khoản/Tiền mặt")
                            + (model.getPaymentId() != null ? " (GD #" + model.getPaymentId() + ")" : ""), hasUnicode),
                    boldFont, normalFont);
            parties.setSpacingAfter(14f);
            document.add(parties);

            // Bảng hàng hóa dịch vụ kèm thuế suất từng dòng
            PdfPTable table = new PdfPTable(new float[]{0.8f, 3.6f, 1.0f, 1.0f, 1.6f, 1.2f, 1.6f, 1.8f});
            table.setWidthPercentage(100);
            String[] headers = {"STT", "Tên hàng hóa, dịch vụ", "ĐVT", "SL", "Thành tiền trước thuế", "Thuế suất", "Tiền thuế", "Tổng cộng"};
            for (String h : headers) {
                PdfPCell hc = new PdfPCell(new Phrase(txt(h, hasUnicode), boldFont));
                hc.setBackgroundColor(new Color(243, 244, 246));
                hc.setHorizontalAlignment(Element.ALIGN_CENTER);
                hc.setPadding(5f);
                table.addCell(hc);
            }

            List<InvoiceLineSnapshot> items = model.getItems() != null ? model.getItems() : List.of();
            int idx = 1;
            for (InvoiceLineSnapshot it : items) {
                addTableCell(table, String.valueOf(it.getLineNo() != null ? it.getLineNo() : idx++), normalFont, Element.ALIGN_CENTER);
                addTableCell(table, txt(safe(it.getDescription(), "Sản phẩm"), hasUnicode), normalFont, Element.ALIGN_LEFT);
                addTableCell(table, txt(safe(it.getUnit(), "Món"), hasUnicode), normalFont, Element.ALIGN_CENTER);
                addTableCell(table, it.getQuantity() != null ? it.getQuantity().stripTrailingZeros().toPlainString() : "1", normalFont, Element.ALIGN_RIGHT);
                addTableCell(table, formatVnd(it.getSubtotalAmount() != null ? it.getSubtotalAmount() : it.getTotalAmount()), normalFont, Element.ALIGN_RIGHT);
                addTableCell(table, (it.getVatRate() != null ? it.getVatRate().stripTrailingZeros().toPlainString() : "8") + "%", normalFont, Element.ALIGN_CENTER);
                addTableCell(table, formatVnd(it.getVatAmount() != null ? it.getVatAmount() : BigDecimal.ZERO), normalFont, Element.ALIGN_RIGHT);
                addTableCell(table, formatVnd(it.getTotalAmount() != null ? it.getTotalAmount() : BigDecimal.ZERO), normalFont, Element.ALIGN_RIGHT);
            }
            table.setSpacingAfter(12f);
            document.add(table);

            // Tổng hợp tiền
            PdfPTable totals = new PdfPTable(new float[]{3.5f, 1.5f});
            totals.setWidthPercentage(55);
            totals.setHorizontalAlignment(Element.ALIGN_RIGHT);
            addTotalRow(totals, txt("Cộng tiền hàng (trước thuế):", hasUnicode), formatVnd(model.getSubtotalAmount()) + " VND", normalFont);
            addTotalRow(totals, txt("Tổng tiền thuế GTGT:", hasUnicode), formatVnd(model.getTaxAmount()) + " VND", normalFont);
            addTotalRow(totals, txt("Tổng cộng tiền thanh toán:", hasUnicode), formatVnd(model.getTotalAmount()) + " VND", boldFont);
            totals.setSpacingAfter(18f);
            document.add(totals);

            Paragraph footer = new Paragraph(txt(
                    "Lưu ý quan trọng: " + SIMULATED_DISCLAIMER_VI
                            + ". Tài liệu này được tạo bởi MockInvoiceProvider của hệ thống Smart Café AI để phục vụ kiểm thử tích hợp.",
                    hasUnicode
            ), smallFont);
            footer.setAlignment(Element.ALIGN_CENTER);
            document.add(footer);

            document.close();
        } catch (Exception e) {
            log.error("Failed to generate simulated VAT PDF: {}", e.getMessage(), e);
            throw new InvoiceProviderException("PDF_RENDER_ERROR", "Không thể tạo file PDF hóa đơn mô phỏng: " + e.getMessage());
        }
        return out.toByteArray();
    }

    @Override
    public byte[] renderXml(InvoicePdfModel model) {
        StringBuilder sb = new StringBuilder();
        sb.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        sb.append("<HDonMoPhong khongCoGiaTriPhapLy=\"true\">\n");
        sb.append("  <CanhBao>").append(escapeXml(SIMULATED_DISCLAIMER_VI)).append("</CanhBao>\n");
        sb.append("  <DLHDon>\n");
        sb.append("    <TTChung>\n");
        sb.append("      <KHMSHDon>").append(escapeXml(safe(model.getTemplateCode(), "1/001"))).append("</KHMSHDon>\n");
        sb.append("      <KHHDon>").append(escapeXml(safe(model.getInvoiceSymbol(), "1C26TAA"))).append("</KHHDon>\n");
        sb.append("      <SHDon>").append(escapeXml(safe(model.getInvoiceNumber(), "DRAFT"))).append("</SHDon>\n");
        sb.append("      <LoaiHDon>").append(escapeXml(safe(model.getInvoiceType(), "ORIGINAL"))).append("</LoaiHDon>\n");
        sb.append("      <MaTraCuu>").append(escapeXml(safe(model.getLookupCode(), ""))).append("</MaTraCuu>\n");
        sb.append("      <NLap>").append(model.getIssuedAt() != null ? model.getIssuedAt() : "").append("</NLap>\n");
        sb.append("    </TTChung>\n");
        sb.append("    <NDHDon>\n");
        sb.append("      <NBan>\n");
        sb.append("        <Ten>").append(escapeXml(safe(model.getSellerName(), ""))).append("</Ten>\n");
        sb.append("        <MST>").append(escapeXml(safe(model.getSellerTaxCode(), ""))).append("</MST>\n");
        sb.append("        <DChi>").append(escapeXml(safe(model.getSellerAddress(), ""))).append("</DChi>\n");
        sb.append("      </NBan>\n");
        sb.append("      <NMua>\n");
        sb.append("        <Ten>").append(escapeXml(safe(model.getCompanyName(), safe(model.getBuyerName(), "")))).append("</Ten>\n");
        sb.append("        <MST>").append(escapeXml(safe(model.getBuyerTaxCode(), ""))).append("</MST>\n");
        sb.append("        <HVTNMHang>").append(escapeXml(safe(model.getBuyerName(), ""))).append("</HVTNMHang>\n");
        sb.append("        <DChi>").append(escapeXml(safe(model.getBuyerAddress(), ""))).append("</DChi>\n");
        sb.append("        <DCTDTu>").append(escapeXml(safe(model.getBuyerEmail(), ""))).append("</DCTDTu>\n");
        sb.append("      </NMua>\n");
        sb.append("      <DSHHDVu>\n");
        if (model.getItems() != null) {
            for (InvoiceLineSnapshot it : model.getItems()) {
                sb.append("        <HHDVu>\n");
                sb.append("          <STT>").append(it.getLineNo() != null ? it.getLineNo() : 1).append("</STT>\n");
                sb.append("          <THHDVu>").append(escapeXml(safe(it.getDescription(), ""))).append("</THHDVu>\n");
                sb.append("          <DVTinh>").append(escapeXml(safe(it.getUnit(), "Món"))).append("</DVTinh>\n");
                sb.append("          <SLuong>").append(it.getQuantity() != null ? it.getQuantity() : BigDecimal.ONE).append("</SLuong>\n");
                sb.append("          <ThTien>").append(it.getSubtotalAmount() != null ? it.getSubtotalAmount() : BigDecimal.ZERO).append("</ThTien>\n");
                sb.append("          <TSuat>").append(it.getVatRate() != null ? it.getVatRate() : BigDecimal.ZERO).append("%</TSuat>\n");
                sb.append("          <TThue>").append(it.getVatAmount() != null ? it.getVatAmount() : BigDecimal.ZERO).append("</TThue>\n");
                sb.append("          <TgTien>").append(it.getTotalAmount() != null ? it.getTotalAmount() : BigDecimal.ZERO).append("</TgTien>\n");
                sb.append("        </HHDVu>\n");
            }
        }
        sb.append("      </DSHHDVu>\n");
        sb.append("      <TToan>\n");
        sb.append("        <TgTCThue>").append(model.getSubtotalAmount() != null ? model.getSubtotalAmount() : BigDecimal.ZERO).append("</TgTCThue>\n");
        sb.append("        <TgTThue>").append(model.getTaxAmount() != null ? model.getTaxAmount() : BigDecimal.ZERO).append("</TgTThue>\n");
        sb.append("        <TgTTTBSo>").append(model.getTotalAmount() != null ? model.getTotalAmount() : BigDecimal.ZERO).append("</TgTTTBSo>\n");
        sb.append("      </TToan>\n");
        sb.append("    </NDHDon>\n");
        sb.append("  </DLHDon>\n");
        sb.append("</HDonMoPhong>\n");
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    /**
     * Phục vụ kiểm thử tích hợp: reset trạng thái bộ nhớ giả lập.
     */
    public void clearSimulatedLedger() {
        issuedByRef.clear();
        issuedByNumber.clear();
    }

    private MockProviderMode resolveMode(InvoiceProviderConfig config, String note) {
        if (note != null) {
            String upper = note.toUpperCase(Locale.ROOT);
            if (upper.contains("[SIM_FAIL]")) return MockProviderMode.FAIL;
            if (upper.contains("[SIM_TIMEOUT_ISSUED]")) return MockProviderMode.TIMEOUT_ALREADY_ISSUED;
            if (upper.contains("[SIM_TIMEOUT]")) return MockProviderMode.TIMEOUT_WITHOUT_ISSUE;
        }
        if (config != null && config.getMockMode() != null) {
            return config.getMockMode();
        }
        return MockProviderMode.SUCCESS;
    }

    private ProviderInvoiceData createAndStoreRecord(String providerRef, String symbol, String templateCode) {
        long seq = sequence.incrementAndGet();
        LocalDateTime now = LocalDateTime.now();
        String invNumber = String.format("%07d", seq);
        String lookupCode = "SIM-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10).toUpperCase(Locale.ROOT);
        String resolvedRef = providerRef != null && !providerRef.isBlank() ? providerRef : "REF-" + seq;
        String resolvedSymbol = symbol != null && !symbol.isBlank() ? symbol : "1C26TAA";
        String resolvedTemplate = templateCode != null && !templateCode.isBlank() ? templateCode : "1/001";

        ProviderInvoiceData data = ProviderInvoiceData.builder()
                .providerCode(CODE)
                .providerReference(resolvedRef)
                .invoiceNumber(invNumber)
                .invoiceSymbol(resolvedSymbol)
                .templateCode(resolvedTemplate)
                .lookupCode(lookupCode)
                .lookupUrl("/api/v1/invoices/lookup/" + lookupCode)
                .status("ISSUED")
                .simulated(true)
                .issuedAt(now)
                .build();

        issuedByRef.put(resolvedRef, data);
        issuedByNumber.put(invNumber, data);
        return data;
    }

    private ProviderIssueResult toIssueResult(ProviderInvoiceData data) {
        return ProviderIssueResult.builder()
                .providerCode(data.getProviderCode())
                .providerReference(data.getProviderReference())
                .invoiceNumber(data.getInvoiceNumber())
                .invoiceSymbol(data.getInvoiceSymbol())
                .templateCode(data.getTemplateCode())
                .lookupCode(data.getLookupCode())
                .lookupUrl(data.getLookupUrl())
                .simulated(true)
                .issuedAt(data.getIssuedAt())
                .build();
    }

    private BaseFont loadUnicodeBaseFont() {
        for (String path : UNICODE_FONT_CANDIDATES) {
            try {
                File f = new File(path);
                if (f.exists() && f.canRead()) {
                    return BaseFont.createFont(f.getAbsolutePath(), BaseFont.IDENTITY_H, BaseFont.EMBEDDED);
                }
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private String txt(String input, boolean hasUnicode) {
        if (input == null) return "";
        if (hasUnicode) return input;
        String normalized = Normalizer.normalize(input, Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .replace('–', '-');
        return normalized;
    }

    private String safe(String val, String fallback) {
        return val != null && !val.isBlank() ? val : fallback;
    }

    private String formatVnd(BigDecimal val) {
        NumberFormat nf = NumberFormat.getNumberInstance(Locale.US);
        return nf.format(val != null ? val : BigDecimal.ZERO);
    }

    private void addInfoRow(PdfPTable table, String label, String val, Font labelFont, Font valFont) {
        Phrase p = new Phrase();
        p.add(new Phrase(label, labelFont));
        p.add(new Phrase(val, valFont));
        PdfPCell cell = new PdfPCell(p);
        cell.setBorder(Rectangle.NO_BORDER);
        cell.setPaddingBottom(4f);
        table.addCell(cell);
    }

    private void addTableCell(PdfPTable table, String text, Font font, int align) {
        PdfPCell cell = new PdfPCell(new Phrase(text, font));
        cell.setHorizontalAlignment(align);
        cell.setPadding(5f);
        table.addCell(cell);
    }

    private void addTotalRow(PdfPTable table, String label, String val, Font font) {
        PdfPCell c1 = new PdfPCell(new Phrase(label, font));
        c1.setBorder(Rectangle.NO_BORDER);
        c1.setHorizontalAlignment(Element.ALIGN_RIGHT);
        c1.setPadding(3f);
        PdfPCell c2 = new PdfPCell(new Phrase(val, font));
        c2.setBorder(Rectangle.NO_BORDER);
        c2.setHorizontalAlignment(Element.ALIGN_RIGHT);
        c2.setPadding(3f);
        table.addCell(c1);
        table.addCell(c2);
    }

    private String escapeXml(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&apos;");
    }
}
