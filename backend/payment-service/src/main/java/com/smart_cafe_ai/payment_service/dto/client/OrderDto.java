package com.smart_cafe_ai.payment_service.dto.client;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonIgnoreProperties(ignoreUnknown = true)
public class OrderDto {
    private Long id;

    @JsonProperty("order_code")
    @JsonAlias({"orderCode", "order_code"})
    private String orderCode;

    @JsonProperty("user_id")
    @JsonAlias({"userId", "user_id"})
    private String userId;

    @JsonProperty("created_by")
    @JsonAlias({"createdBy", "created_by"})
    private String createdBy;

    @JsonProperty("branch_id")
    @JsonAlias({"branchId", "branch_id"})
    private Integer branchId;

    @JsonProperty("table_session_id")
    @JsonAlias({"tableSessionId", "table_session_id"})
    private Long tableSessionId;

    @JsonProperty("order_source")
    @JsonAlias({"orderSource", "order_source"})
    private String orderSource;

    @JsonProperty("fulfillment_type")
    @JsonAlias({"fulfillmentType", "fulfillment_type"})
    private String fulfillmentType;

    @JsonProperty("delivery_name")
    @JsonAlias({"deliveryName", "delivery_name"})
    private String deliveryName;

    @JsonProperty("delivery_phone")
    @JsonAlias({"deliveryPhone", "delivery_phone"})
    private String deliveryPhone;

    @JsonProperty("delivery_address")
    @JsonAlias({"deliveryAddress", "delivery_address"})
    private String deliveryAddress;

    /** Ghi chú được lưu cùng đơn tại checkout; dùng làm ghi chú giao hàng khi fulfillment là Delivery. */
    private String note;

    @JsonProperty("sub_total")
    @JsonAlias({"subTotal", "sub_total"})
    private BigDecimal subTotal;

    @JsonProperty("item_discount_amount")
    @JsonAlias({"itemDiscountAmount", "item_discount_amount"})
    private BigDecimal itemDiscountAmount;

    @JsonProperty("voucher_code")
    @JsonAlias({"voucherCode", "voucher_code"})
    private String voucherCode;

    @JsonProperty("voucher_discount_amount")
    @JsonAlias({"voucherDiscountAmount", "voucher_discount_amount"})
    private BigDecimal voucherDiscountAmount;

    @JsonProperty("delivery_fee")
    @JsonAlias({"deliveryFee", "delivery_fee"})
    private BigDecimal deliveryFee;

    @JsonProperty("vat_amount")
    @JsonAlias({"vatAmount", "vat_amount"})
    private BigDecimal vatAmount;

    @JsonProperty("final_amount")
    @JsonAlias({"total_amount", "totalAmount", "final_amount", "finalAmount"})
    private BigDecimal totalAmount;

    private String status;

    @JsonProperty("payment_status")
    @JsonAlias({"paymentStatus", "payment_status"})
    private String paymentStatus;

    private List<OrderItemDto> items;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class OrderItemDto {
        private Long id;

        @JsonProperty("product_id")
        @JsonAlias({"productId", "product_id"})
        private Integer productId;

        @JsonProperty("variant_id")
        @JsonAlias({"variantId", "variant_id"})
        private Long variantId;

        @JsonProperty("product_name")
        @JsonAlias({"itemName", "item_name", "productName", "product_name"})
        private String itemName;

        @JsonProperty("variant_name")
        @JsonAlias({"variantName", "variant_name"})
        private String variantName;

        private Integer quantity;

        @JsonProperty("unit_price")
        @JsonAlias({"unitPrice", "unit_price"})
        private BigDecimal unitPrice;

        @JsonProperty("options_unit_total")
        @JsonAlias({"optionsUnitTotal", "options_unit_total"})
        private BigDecimal optionsUnitTotal;

        @JsonProperty("discount_amount")
        @JsonAlias({"discountAmount", "discount_amount"})
        private BigDecimal discountAmount;

        @JsonProperty("is_reward_item")
        @JsonAlias({"isRewardItem", "is_reward_item"})
        private Boolean isRewardItem;

        @JsonProperty("vat_rate")
        @JsonAlias({"vatRate", "vat_rate"})
        private BigDecimal vatRate;

        @JsonProperty("line_total")
        @JsonAlias({"totalPrice", "total_price", "lineTotal", "line_total"})
        private BigDecimal totalPrice;

        private String note;

        private List<OrderOptionDto> options;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class OrderOptionDto {
        @JsonProperty("option_name")
        @JsonAlias({"optionName", "option_name"})
        private String optionName;

        private Integer quantity;

        @JsonProperty("unit_price")
        @JsonAlias({"unitPrice", "unit_price"})
        private BigDecimal unitPrice;
    }
}
