package com.smart_cafe_ai.inventory_service.controller;

import com.smart_cafe_ai.inventory_service.dto.ApiResponse;
import com.smart_cafe_ai.inventory_service.dto.internal.AvailabilityCheckRequest;
import com.smart_cafe_ai.inventory_service.dto.internal.AvailabilityCheckResponse;
import com.smart_cafe_ai.inventory_service.dto.inventory.StockResponse;
import com.smart_cafe_ai.inventory_service.entity.Ingredient;
import com.smart_cafe_ai.inventory_service.entity.Recipe;
import com.smart_cafe_ai.inventory_service.repository.IngredientRepository;
import com.smart_cafe_ai.inventory_service.repository.RecipeRepository;
import com.smart_cafe_ai.inventory_service.service.InventoryService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping({"/api/v1/inventory/internal/inventory", "/api/v1/internal/inventory", "/api/v1/inventory/internal", "/api/v1/internal", "/inventory/internal/inventory", "/inventory/internal", "/internal/inventory", "/internal"})
@RequiredArgsConstructor
public class InternalInventoryController {

    private final InventoryService inventoryService;
    private final RecipeRepository recipeRepository;
    private final IngredientRepository ingredientRepository;

    /**
     * Internal endpoint - No authentication required.
     * Used by order-service to check if ordered items can be made from current stock.
     */
    @PostMapping("/availability")
    public ResponseEntity<ApiResponse<AvailabilityCheckResponse>> checkAvailability(
            @Valid @RequestBody AvailabilityCheckRequest request) {
        return ResponseEntity.ok(ApiResponse.success(inventoryService.checkAvailability(request)));
    }

    @GetMapping("/snapshot")
    public ResponseEntity<ApiResponse<Map<String, Object>>> snapshot(
            @RequestParam(name = "branch_id") Integer branchId) {
        var ingredientMap = ingredientRepository.findAll().stream()
                .collect(java.util.stream.Collectors.toMap(Ingredient::getId, ingredient -> ingredient));
        var recipes = new ArrayList<Map<String, Object>>();
        for (Recipe recipe : recipeRepository.findAll()) {
            Ingredient ingredient = ingredientMap.get(recipe.getIngredientId());
            var row = new LinkedHashMap<String, Object>();
            row.put("branch_id", branchId);
            row.put("variant_id", recipe.getVariantId());
            row.put("ingredient_id", recipe.getIngredientId());
            row.put("ingredient_name", ingredient == null ? "" : ingredient.getName());
            row.put("quantity_required", recipe.getQuantityRequired());
            row.put("unit", ingredient == null ? "" : ingredient.getUnit());
            recipes.add(row);
        }

        var inventory = new ArrayList<Map<String, Object>>();
        for (StockResponse stock : inventoryService.getStocks(branchId, null)) {
            var row = new LinkedHashMap<String, Object>();
            row.put("branch_id", stock.getBranchId());
            row.put("ingredient_id", stock.getIngredientId());
            row.put("ingredient_name", stock.getIngredientName());
            row.put("unit", stock.getUnit());
            row.put("quantity_in_stock", stock.getQuantityInStock());
            row.put("reserved_quantity", stock.getReservedQuantity());
            row.put("reorder_level", stock.getReorderLevel());
            inventory.add(row);
        }
        return ResponseEntity.ok(ApiResponse.success(Map.of("recipes", recipes, "inventory", inventory)));
    }
}
