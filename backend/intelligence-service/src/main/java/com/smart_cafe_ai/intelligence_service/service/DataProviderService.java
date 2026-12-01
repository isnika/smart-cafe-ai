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

    private static final int RECOMMENDATION_CATALOG_PAGE_SIZE = 100;
    private static final String RECOMMENDATION_CATALOG_SORT = "sort_order,asc";
    private static final int CHAT_CATALOG_PAGE_SIZE = 20;
    private static final int CHAT_CATALOG_MAX_PAGES = 100;
    private static final int CHAT_CATALOG_MAX_RESULTS = 1_000;

    private record CatalogPage(List<Map<String, Object>> items, int totalPages) {}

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
            Map<Integer, LiveProduct> productsById = new LinkedHashMap<>();
            int page = 1;
            Integer totalPages = null;

            while (true) {
                final int requestedPage = page;
                Map<String, Object> response = restClient.get()
                        .uri(uriBuilder -> {
                            uriBuilder.path("/api/v1/catalog/products");
                            if (query != null && !query.isBlank()) {
                                uriBuilder.queryParam("q", query);
                            }
                            if (branchId != null) {
                                uriBuilder.queryParam("branch_id", branchId);
                            }
                            return uriBuilder
                                    .queryParam("page", requestedPage)
                                    .queryParam("size", CHAT_CATALOG_PAGE_SIZE)
                                    .queryParam("sort", RECOMMENDATION_CATALOG_SORT)
                                    .build();
                        })
                        .retrieve()
                        .body(Map.class);

                CatalogPage catalogPage = parseCatalogPage(response, requestedPage);
                if (totalPages == null) {
                    totalPages = catalogPage.totalPages();
                    if (totalPages < 0 || totalPages > CHAT_CATALOG_MAX_PAGES) {
                        throw new IllegalStateException("Catalog trả về total_pages ngoài giới hạn an toàn");
                    }
                } else if (catalogPage.totalPages() != totalPages) {
                    throw new IllegalStateException("Catalog thay đổi số trang trong lúc chatbot đọc menu");
                }

                for (Map<String, Object> item : catalogPage.items()) {
                    LiveProduct product = toLiveProduct(item);
                    if (product != null) {
                        productsById.putIfAbsent(product.getId(), product);
                    }
                }
                if (productsById.size() > CHAT_CATALOG_MAX_RESULTS) {
                    throw new IllegalStateException("Catalog vượt quá giới hạn kết quả chatbot");
                }

                if (page >= totalPages) {
                    break;
                }
                if (catalogPage.items().isEmpty() || page >= CHAT_CATALOG_MAX_PAGES) {
                    throw new IllegalStateException("Catalog thiếu trang khi chatbot đọc menu");
                }
                page++;
            }

            return CatalogSearchResponse.builder()
                    .products(new ArrayList<>(productsById.values()))
                    .build();
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Không thể đọc đầy đủ catalog realtime cho chatbot", e);
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "Catalog realtime hiện không khả dụng",
                    e
            );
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
            Map<Integer, SnapshotProduct> productsById = new LinkedHashMap<>();
            int page = 1;
            int totalPages = -1;
            do {
                final int requestedPage = page;
                Map<String, Object> catRes = restClient.get()
                        .uri(uriBuilder -> {
                            uriBuilder.path("/api/v1/catalog/products");
                            if (branchId != null) {
                                uriBuilder.queryParam("branch_id", branchId);
                            }
                            return uriBuilder
                                    .queryParam("page", requestedPage)
                                    .queryParam("size", RECOMMENDATION_CATALOG_PAGE_SIZE)
                                    .queryParam("sort", RECOMMENDATION_CATALOG_SORT)
                                    .build();
                        })
                        .retrieve()
                        .body(Map.class);

                if (catRes == null || !(catRes.get("data") instanceof List<?>)) {
                    throw new IllegalStateException("Catalog response thiếu data dạng danh sách");
                }

                List<Map<String, Object>> items = listOfMaps(catRes.get("data"));
                Map<String, Object> meta = catRes.get("meta") instanceof Map<?, ?>
                        ? (Map<String, Object>) catRes.get("meta")
                        : null;
                Integer reportedTotalPages = meta == null
                        ? null
                        : integerValue(meta.get("total_pages"));
                if (reportedTotalPages == null && meta != null) {
                    reportedTotalPages = integerValue(meta.get("totalPages"));
                }
                if (reportedTotalPages == null || reportedTotalPages < 1) {
                    throw new IllegalStateException("Catalog response thiếu meta.total_pages hợp lệ");
                }
                if (totalPages < 0) {
                    totalPages = reportedTotalPages;
                } else if (reportedTotalPages != totalPages) {
                    throw new IllegalStateException("Catalog thay đổi số trang trong lúc tạo snapshot");
                }

                for (Map<String, Object> p : items) {
                    String status = String.valueOf(p.getOrDefault("status", ""));
                    boolean active = status.isBlank() || "Active".equalsIgnoreCase(status);
                    boolean available = booleanValue(p.get("is_available"), false);
                    Number price = numberValue(p.get("price"));
                    Integer productId = integerValue(p.get("id"));
                    if (productId == null || price == null || price.longValue() <= 0 || !active) {
                        continue;
                    }
                    productsById.putIfAbsent(productId, SnapshotProduct.builder()
                            .productId(productId)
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

                if (page < totalPages) {
                    page++;
                } else {
                    break;
                }
            } while (page <= totalPages);
            products.addAll(productsById.values());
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

    private CatalogPage parseCatalogPage(Map<String, Object> response, int requestedPage) {
        if (response == null) {
            throw new IllegalStateException("Catalog trả về response rỗng");
        }

        Object rawData = response.get("data");
        Map<String, Object> payload = rawData instanceof Map<?, ?>
                ? mapValue(rawData)
                : response;
        Object rawItems = rawData instanceof List<?>
                ? rawData
                : firstPresent(payload, "products", "items", "data");
        if (!(rawItems instanceof List<?> itemList)) {
            throw new IllegalStateException("Catalog response thiếu danh sách món");
        }
        List<Map<String, Object>> items = listOfMaps(itemList);
        if (items.size() != itemList.size()) {
            throw new IllegalStateException("Catalog response chứa bản ghi món không hợp lệ");
        }

        Map<String, Object> meta = mapValue(payload.get("meta"));
        if (meta == null) {
            meta = mapValue(response.get("meta"));
        }
        if (meta == null) {
            throw new IllegalStateException("Catalog response thiếu metadata phân trang");
        }

        Integer responsePage = integerValue(meta.get("page"));
        if (responsePage != null && responsePage != requestedPage) {
            throw new IllegalStateException("Catalog trả sai trang được yêu cầu");
        }
        Integer pageSize = integerValue(meta.get("size"));
        if (pageSize == null || pageSize < 1) {
            pageSize = CHAT_CATALOG_PAGE_SIZE;
        }
        Integer totalPages = integerValue(meta.get("total_pages"));
        if (totalPages == null) {
            totalPages = integerValue(meta.get("totalPages"));
        }
        if (totalPages == null) {
            Long total = longValue(meta.get("total"));
            if (total != null && total >= 0) {
                totalPages = (int) ((total + pageSize - 1) / pageSize);
            }
        }
        if (totalPages == null || totalPages < 0) {
            throw new IllegalStateException("Catalog response thiếu total_pages/total hợp lệ");
        }
        if (totalPages == 0 && !items.isEmpty()) {
            throw new IllegalStateException("Catalog metadata không khớp với danh sách món");
        }
        return new CatalogPage(items, totalPages);
    }

    private LiveProduct toLiveProduct(Map<String, Object> item) {
        Integer productId = integerValue(item.get("id"));
        String name = text(item.get("name"));
        if (productId == null || name.isBlank()) {
            return null;
        }

        List<LiveVariant> variants = new ArrayList<>();
        for (Map<String, Object> variant : listOfMaps(item.get("variants"))) {
            Integer variantId = integerValue(variant.get("id"));
            Number price = numberValue(variant.get("price"));
            if (variantId == null) {
                variantId = productId;
            }
            variants.add(LiveVariant.builder()
                    .id(variantId)
                    .variantName(text(variant.get("variant_name")))
                    .price(price == null ? null : price.longValue())
                    .isAvailable(variant.containsKey("is_available")
                            ? booleanValue(variant.get("is_available"), false)
                            : null)
                    .unavailableReason(text(variant.get("unavailable_reason")))
                    .build());
        }

        // The public product-list contract exposes price/availability at the
        // product level; synthesize the adapter's standard variant so the
        // chatbot can answer menu and price questions without calling detail.
        if (variants.isEmpty()) {
            Number price = numberValue(item.get("price"));
            if (price != null) {
                variants.add(LiveVariant.builder()
                        .id(productId)
                        .variantName("Standard")
                        .price(price.longValue())
                        .isAvailable(item.containsKey("is_available")
                                ? booleanValue(item.get("is_available"), false)
                                : null)
                        .build());
            }
        }

        return LiveProduct.builder()
                .id(productId)
                .name(name)
                .description(text(item.get("description")))
                .temperature(text(item.get("temperature")))
                .caffeineLevel(text(item.get("caffeine_level")))
                .flavorTags(stringList(item.get("flavor_tags")))
                .branchName(text(item.get("branch_name")))
                .updatedAt(item.get("updated_at") == null
                        ? Instant.now().toString()
                        : text(item.get("updated_at")))
                .variants(variants)
                .build();
    }

    private Object firstPresent(Map<String, Object> map, String... keys) {
        for (String key : keys) {
            if (map.containsKey(key)) {
                return map.get(key);
            }
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> mapValue(Object value) {
        return value instanceof Map<?, ?> ? (Map<String, Object>) value : null;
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

    private Long longValue(Object value) {
        return value instanceof Number number ? number.longValue() : value == null ? null : Long.valueOf(value.toString());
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

    private List<String> stringList(Object value) {
        if (value instanceof List<?> list) {
            return list.stream().map(this::text).filter(item -> !item.isBlank()).toList();
        }
        String text = text(value);
        return text.isBlank()
                ? List.of()
                : Arrays.stream(text.split("[,|]"))
                        .map(String::trim)
                        .filter(item -> !item.isBlank())
                        .toList();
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
