package com.smart_cafe_ai.intelligence_service.service;

import com.smart_cafe_ai.intelligence_service.dto.data.DataApiDto.*;
import com.smart_cafe_ai.intelligence_service.security.JwtService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class DataProviderService {

    private final JwtService jwtService;

    @Value("${services.internal.key:smart-cafe-internal-key}")
    private String internalApiKey;

    @Value("${services.internal.order-key:${ORDER_INTERNAL_API_KEY:smart-cafe-internal-order-key}}")
    private String orderInternalApiKey;

    @Value("${services.internal.catalog-url:http://localhost:8082}")
    private String catalogBaseUrl;

    @Value("${services.internal.order-url:http://localhost:8084}")
    private String orderBaseUrl;

    @Value("${services.internal.store-url:http://localhost:8083}")
    private String storeBaseUrl;

    @Value("${services.internal.inventory-url:http://localhost:8086}")
    private String inventoryBaseUrl;

    /**
     * 1. GET /api/ai/catalog/search
     * Tìm kiếm danh mục món theo query (q), intent và branch_id.
     */
    public CatalogSearchResponse searchCatalog(String query, String intent, Integer branchId) {
        try {
            RestClient restClient = RestClient.builder().baseUrl(catalogBaseUrl).build();
            // Lấy danh sách catalog công khai hoặc internal
            // Backend Catalog Service có endpoint /api/v1/catalog/products
            var response = restClient.get()
                    .uri(uriBuilder -> {
                        uriBuilder.path("/api/v1/catalog/products");
                        if (query != null && !query.isBlank()) uriBuilder.queryParam("q", query);
                        if (branchId != null) uriBuilder.queryParam("branch_id", branchId);
                        return uriBuilder.build();
                    })
                    .retrieve()
                    .body(Map.class);

            List<LiveProduct> products = new ArrayList<>();
            if (response != null && response.containsKey("data")) {
                List<Map<String, Object>> items = (List<Map<String, Object>>) response.get("data");
                if (items != null) {
                    for (Map<String, Object> item : items) {
                        List<LiveVariant> variants = new ArrayList<>();
                        List<Map<String, Object>> varList = (List<Map<String, Object>>) item.get("variants");
                        if (varList != null) {
                            for (Map<String, Object> v : varList) {
                                variants.add(LiveVariant.builder()
                                        .id((Integer) v.get("id"))
                                        .variantName((String) v.get("variant_name"))
                                        .price(v.get("price") != null ? ((Number) v.get("price")).longValue() : 0L)
                                        .isAvailable(v.get("is_available") != null ? (Boolean) v.get("is_available") : true)
                                        .unavailableReason((String) v.get("unavailable_reason"))
                                        .build());
                            }
                        }

                        products.add(LiveProduct.builder()
                                .id((Integer) item.get("id"))
                                .name((String) item.get("name"))
                                .description((String) item.get("description"))
                                .temperature((String) item.get("temperature"))
                                .caffeineLevel((String) item.get("caffeine_level"))
                                .branchName((String) item.get("branch_name"))
                                .updatedAt(Instant.now().toString())
                                .variants(variants)
                                .build());
                    }
                }
            }
            return CatalogSearchResponse.builder().products(products).build();
        } catch (Exception e) {
            log.warn("Không thể query catalog thật; trả về kết quả rỗng để AI không bịa món/giá: {}", e.getMessage());
            return CatalogSearchResponse.builder().products(List.of()).build();
        }
    }

    /**
     * 2. GET /api/ai/orders/{order_code}
     * Tra cứu thông tin đơn hàng của user, KIỂM TRA QUYỀN SỞ HỮU qua JWT token.
     */
    public OrderLookupResponse lookupOrder(String orderCode, String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Cần Bearer Token để tra cứu đơn hàng");
        }
        String token = authorization.substring(7);
        String userId = jwtService.extractUserId(token);
        if (userId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Token không hợp lệ");
        }

        try {
            RestClient restClient = RestClient.builder().baseUrl(orderBaseUrl).build();
            // Gọi endpoint tra cứu đơn của customer: /api/v1/orders/lookup/{orderCode} hoặc /internal/orders
            var orderData = restClient.get()
                    .uri("/api/v1/orders/lookup/{orderCode}", orderCode)
                    .header("Authorization", authorization)
                    .header("X-Service-Key", internalApiKey)
                    .retrieve()
                    .body(Map.class);

            if (orderData != null && orderData.containsKey("data")) {
                Map<String, Object> data = (Map<String, Object>) orderData.get("data");
                String ownerUserId = (String) data.get("user_id");

                // BẢO MẬT: Kiểm tra đơn hàng có đúng là của user này không!
                if (ownerUserId != null && !ownerUserId.equals(userId)) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Bạn không có quyền truy cập thông tin đơn hàng này");
                }

                return OrderLookupResponse.builder()
                        .orderCode((String) data.get("order_code"))
                        .status((String) data.get("status"))
                        .paymentStatus((String) data.get("payment_status"))
                        .fulfillmentType((String) data.get("fulfillment_type"))
                        .branchName((String) data.get("branch_name"))
                        .updatedAt((String) data.get("updated_at"))
                        .build();
            }
        } catch (ResponseStatusException rse) {
            throw rse;
        } catch (Exception e) {
            log.warn("Không tìm thấy order qua remote service: {}", e.getMessage());
        }

        throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy đơn hàng: " + orderCode);
    }

    /**
     * 3. GET /api/ai/recommendation/viewer
     * Giải mã JWT và trả về { "user_id": "uuid" } của người xem.
     */
    public ViewerResponse getViewer(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Thiếu Authorization header");
        }
        String token = authorization.substring(7);
        String userId = jwtService.extractUserId(token);
        if (userId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Token không hợp lệ hoặc đã hết hạn");
        }
        return ViewerResponse.builder().userId(userId).build();
    }

    /**
     * 4. GET /api/ai/recommendation/snapshot
     * Trả về danh mục Active và ma trận tương tác (tổng hợp mua/đánh giá), không chứa PII.
     */
    public RecommendationSnapshot getRecommendationSnapshot(Integer branchId) {
        if (branchId == null || branchId < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "branch_id phải là số dương");
        }
        String now = Instant.now().toString();
        List<SnapshotProduct> products = new ArrayList<>();
        List<SnapshotInteraction> interactions = new ArrayList<>();

        try {
            // Lấy catalog từ Catalog Service
            RestClient restClient = RestClient.builder().baseUrl(catalogBaseUrl).build();
            var catRes = restClient.get()
                    .uri(uriBuilder -> {
                        uriBuilder.path("/api/v1/catalog/products");
                        if (branchId != null) uriBuilder.queryParam("branch_id", branchId);
                        return uriBuilder.build();
                    })
                    .retrieve()
                    .body(Map.class);

            if (catRes != null && catRes.containsKey("data")) {
                List<Map<String, Object>> items = (List<Map<String, Object>>) catRes.get("data");
                if (items != null) {
                    for (Map<String, Object> p : items) {
                        String status = String.valueOf(p.getOrDefault("status", ""));
                        boolean active = status.isBlank() || "Active".equalsIgnoreCase(status);
                        boolean available = booleanValue(p.get("is_available"), false);
                        Number price = numberValue(p.get("price"));
                        if (price == null || price.longValue() <= 0 || !active) {
                            continue;
                        }
                        products.add(SnapshotProduct.builder()
                                .productId(integerValue(p.get("id")))
                                .name((String) p.get("name"))
                                .image((String) p.get("image"))
                                .category((String) p.get("category_name"))
                                .description((String) p.get("description"))
                                .temperature((String) p.get("temperature"))
                                .caffeineLevel((String) p.get("caffeine_level"))
                                .priceVnd(price.longValue())
                                .isActive(active)
                                .isAvailable(available)
                                .build());
                    }
                }
            }
        } catch (Exception e) {
            log.error("Không kết nối được catalog service để lấy recommendation snapshot", e);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Catalog service không sẵn sàng", e);
        }

        if (products.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Catalog không có sản phẩm đang bán cho branch");
        }

        try {
            RestClient orderClient = RestClient.builder().baseUrl(orderBaseUrl).build();
            Map<String, Object> orderRes = orderClient.get()
                    .uri(uriBuilder -> uriBuilder.path("/api/v1/internal/orders/snapshot")
                            .queryParam("branch_id", branchId).build())
                    .header("X-Service-Key", orderInternalApiKey)
                    .retrieve()
                    .body(Map.class);
            Map<String, Object> data = dataMap(orderRes);
            List<Map<String, Object>> itemRows = listOfMaps(data.get("order_items"));
            for (Map<String, Object> item : itemRows) {
                String userId = text(item.get("user_id"));
                Integer productId = integerValue(item.get("product_id"));
                String purchasedAt = text(item.get("order_time"));
                Number quantity = numberValue(item.get("quantity"));
                if (!userId.isBlank() && productId != null && quantity != null
                        && quantity.doubleValue() > 0 && !purchasedAt.isBlank()) {
                    interactions.add(SnapshotInteraction.builder()
                            .userId(userId)
                            .productId(productId)
                            .quantity(quantity.intValue())
                            .nOrders(1)
                            .lastPurchase(purchasedAt)
                            .build());
                }
            }
        } catch (Exception e) {
            // A live catalog is still useful for anonymous/trending recommendations;
            // never replace it with synthetic products when order history is down.
            log.warn("Không lấy được lịch sử mua hàng cho recommendation snapshot: {}", e.getMessage());
        }

        return RecommendationSnapshot.builder()
                .version("rec-snapshot-" + LocalDate.now())
                .generatedAt(now)
                .products(products)
                .interactions(interactions)
                .build();
    }

    /**
     * 5. GET /api/ai/forecasting/snapshot
     * Trả về orders, order_items, recipes, inventory của branch.
     */
    public ForecastingSnapshot getForecastingSnapshot(Integer branchId) {
        if (branchId == null || branchId < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "branch_id là bắt buộc và phải là số dương");
        }
        int targetBranch = branchId;
        String now = Instant.now().toString();
        List<SnapshotOrder> orders = new ArrayList<>();
        List<SnapshotOrderItem> orderItems = new ArrayList<>();
        List<SnapshotRecipe> recipes = new ArrayList<>();
        List<SnapshotInventory> inventory = new ArrayList<>();

        try {
            RestClient orderClient = RestClient.builder().baseUrl(orderBaseUrl).build();
            Map<String, Object> orderRes = orderClient.get()
                    .uri(uriBuilder -> uriBuilder.path("/api/v1/internal/orders/snapshot")
                            .queryParam("branch_id", targetBranch).build())
                    .header("X-Service-Key", orderInternalApiKey)
                    .retrieve()
                    .body(Map.class);
            Map<String, Object> data = dataMap(orderRes);
            for (Map<String, Object> row : listOfMaps(data.get("orders"))) {
                orders.add(SnapshotOrder.builder()
                        .orderId(text(row.get("order_id")))
                        .branchId(integerValue(row.get("branch_id")))
                        .orderTime(text(row.get("order_time")))
                        .orderTotalVnd(numberValue(row.get("order_total_vnd")) == null ? null : numberValue(row.get("order_total_vnd")).longValue())
                        .orderStatus(text(row.get("order_status")))
                        .paymentStatus(text(row.get("payment_status")))
                        .build());
            }
            for (Map<String, Object> row : listOfMaps(data.get("order_items"))) {
                orderItems.add(SnapshotOrderItem.builder()
                        .orderId(text(row.get("order_id")))
                        .branchId(integerValue(row.get("branch_id")))
                        .productId(integerValue(row.get("product_id")))
                        .variantId(integerValue(row.get("variant_id")))
                        .productName(text(row.get("product_name")))
                        .quantity(numberValue(row.get("quantity")) == null ? null : numberValue(row.get("quantity")).intValue())
                        .build());
            }

            RestClient inventoryClient = RestClient.builder().baseUrl(inventoryBaseUrl).build();
            Map<String, Object> inventoryRes = inventoryClient.get()
                    .uri(uriBuilder -> uriBuilder.path("/api/v1/internal/inventory/snapshot")
                            .queryParam("branch_id", targetBranch).build())
                    .header("X-Service-Key", internalApiKey)
                    .retrieve()
                    .body(Map.class);
            Map<String, Object> inventoryData = dataMap(inventoryRes);
            for (Map<String, Object> row : listOfMaps(inventoryData.get("recipes"))) {
                recipes.add(SnapshotRecipe.builder()
                        .branchId(targetBranch).variantId(integerValue(row.get("variant_id")))
                        .ingredientId(integerValue(row.get("ingredient_id")))
                        .ingredientName(text(row.get("ingredient_name")))
                        .quantityRequired(numberValue(row.get("quantity_required")) == null ? null : numberValue(row.get("quantity_required")).doubleValue())
                        .unit(text(row.get("unit"))).build());
            }
            for (Map<String, Object> row : listOfMaps(inventoryData.get("inventory"))) {
                inventory.add(SnapshotInventory.builder()
                        .branchId(targetBranch).ingredientId(integerValue(row.get("ingredient_id")))
                        .ingredientName(text(row.get("ingredient_name"))).unit(text(row.get("unit")))
                        .quantityInStock(numberValue(row.get("quantity_in_stock")) == null ? null : numberValue(row.get("quantity_in_stock")).doubleValue())
                        .reservedQuantity(numberValue(row.get("reserved_quantity")) == null ? null : numberValue(row.get("reserved_quantity")).doubleValue())
                        .reorderLevel(numberValue(row.get("reorder_level")) == null ? null : numberValue(row.get("reorder_level")).doubleValue())
                        .build());
            }
        } catch (Exception e) {
            log.error("Không lấy được forecasting snapshot từ backend nghiệp vụ", e);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Order/inventory service không sẵn sàng", e);
        }

        // Recipes are needed by the inventory-usage forecast, but not by the
        // revenue/product-demand models. Keep the live snapshot usable for
        // those models and let AI return explicit insufficient_data rows for
        // inventory until Recipes is configured in inventory-service.
        if (orders.isEmpty() || orderItems.isEmpty() || inventory.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Dữ liệu thật cho forecasting chưa đủ");
        }

        String completeThrough = orders.stream()
                .map(SnapshotOrder::getOrderTime)
                .filter(Objects::nonNull)
                .max(String::compareTo)
                .map(this::datePart)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                        "Forecasting snapshot thiếu order_time"));

        return ForecastingSnapshot.builder()
                .version("forecast-snap-v1")
                .generatedAt(now)
                .completeThrough(completeThrough)
                .coverageComplete(true)
                .timezone("Asia/Ho_Chi_Minh")
                .orders(orders)
                .orderItems(orderItems)
                .recipes(recipes)
                .inventory(inventory)
                .build();
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> dataMap(Map<String, Object> response) {
        if (response == null) return Collections.emptyMap();
        Object data = response.get("data");
        return data instanceof Map ? (Map<String, Object>) data : response;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> listOfMaps(Object value) {
        if (!(value instanceof List<?> list)) return List.of();
        return list.stream().filter(Map.class::isInstance)
                .map(item -> (Map<String, Object>) item).toList();
    }

    private Integer integerValue(Object value) {
        return value instanceof Number number ? number.intValue() : value == null ? null : Integer.valueOf(value.toString());
    }

    private Number numberValue(Object value) {
        return value instanceof Number number ? number : value == null ? null : new java.math.BigDecimal(value.toString());
    }

    private boolean booleanValue(Object value, boolean fallback) {
        if (value instanceof Boolean bool) return bool;
        if (value == null) return fallback;
        return Boolean.parseBoolean(value.toString());
    }

    private String text(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private String datePart(String timestamp) {
        try {
            return LocalDateTime.parse(timestamp).toLocalDate().toString();
        } catch (Exception ignored) {
            try {
                return Instant.parse(timestamp).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate().toString();
            } catch (Exception ignoredAgain) {
                return timestamp.length() >= 10 ? timestamp.substring(0, 10) : timestamp;
            }
        }
    }

}
