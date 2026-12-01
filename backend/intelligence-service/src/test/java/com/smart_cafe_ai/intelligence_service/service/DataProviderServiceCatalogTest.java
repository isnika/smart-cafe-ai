package com.smart_cafe_ai.intelligence_service.service;

import com.smart_cafe_ai.intelligence_service.dto.data.DataApiDto.CatalogSearchResponse;
import com.smart_cafe_ai.intelligence_service.security.JwtService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class DataProviderServiceCatalogTest {

    private HttpServer server;
    private DataProviderService service;
    private final List<Map<String, String>> requests = new CopyOnWriteArrayList<>();
    private boolean failPageTwo;

    @BeforeEach
    void setUp() throws IOException {
        server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        server.createContext("/api/v1/catalog/products", this::catalogResponse);
        server.start();

        service = new DataProviderService(new JwtService("a".repeat(64)));
        ReflectionTestUtils.setField(
                service,
                "catalogBaseUrl",
                "http://localhost:" + server.getAddress().getPort()
        );
    }

    @AfterEach
    void tearDown() {
        server.stop(0);
    }

    @Test
    void readsEveryCatalogPageAndPreservesSearchScope() {
        CatalogSearchResponse result = service.searchCatalog("matcha", "menu", 1);

        assertEquals(3, result.getProducts().size());
        assertEquals(List.of(1, 2, 3), result.getProducts().stream()
                .map(product -> product.getId())
                .toList());
        assertEquals(3, requests.size());
        assertEquals("matcha", requests.get(0).get("q"));
        assertEquals("1", requests.get(0).get("branch_id"));
        assertEquals("20", requests.get(0).get("size"));
        assertEquals("sort_order,asc", requests.get(0).get("sort"));
        assertEquals(List.of("1", "2", "3"), requests.stream()
                .map(request -> request.get("page"))
                .toList());
    }

    @Test
    void doesNotReturnPartialCatalogWhenLaterPageFails() {
        failPageTwo = true;

        ResponseStatusException exception = assertThrows(
                ResponseStatusException.class,
                () -> service.searchCatalog("matcha", "menu", 1)
        );

        assertEquals(503, exception.getStatusCode().value());
        assertEquals("1", requests.get(0).get("page"));
        assertEquals("2", requests.get(requests.size() - 1).get("page"));
        org.junit.jupiter.api.Assertions.assertFalse(
                requests.stream().anyMatch(request -> "3".equals(request.get("page")))
        );
    }

    private void catalogResponse(HttpExchange exchange) throws IOException {
        Map<String, String> query = parseQuery(exchange.getRequestURI());
        requests.add(query);
        int page = Integer.parseInt(query.getOrDefault("page", "1"));
        if (failPageTwo && page == 2) {
            write(exchange, 503, "{\"success\":false}");
            return;
        }

        String body = "{\"success\":true,\"data\":["
                + product(page)
                + "],\"meta\":{\"page\":" + page
                + ",\"size\":20,\"total\":3,\"total_pages\":3}}";
        write(exchange, 200, body);
    }

    private String product(int page) {
        return "{\"id\":" + page
                + ",\"name\":\"Matcha " + page
                + "\",\"price\":45000,\"is_available\":true}";
    }

    private static void write(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (var output = exchange.getResponseBody()) {
            output.write(bytes);
        }
    }

    private static Map<String, String> parseQuery(URI uri) {
        var result = new java.util.LinkedHashMap<String, String>();
        String rawQuery = uri.getRawQuery();
        if (rawQuery == null || rawQuery.isBlank()) {
            return result;
        }
        Arrays.stream(rawQuery.split("&"))
                .map(part -> part.split("=", 2))
                .filter(parts -> parts.length == 2)
                .forEach(parts -> result.put(
                        URLDecoder.decode(parts[0], StandardCharsets.UTF_8),
                        URLDecoder.decode(parts[1], StandardCharsets.UTF_8)
                ));
        return result;
    }
}
