-- Công thức tham khảo cho dữ liệu mẫu hiện có, định lượng cho 1 ly.
-- Cần quản lý quán kiểm tra lại; script chỉ thêm dòng còn thiếu và không thay thế công thức hiện có.
-- Không suy đoán điều chỉnh nguyên liệu cho topping/tùy chọn.
INSERT INTO smart_cafe_inventory_db.Recipes (variant_id, ingredient_id, quantity_required)
SELECT v.id, i.id, x.quantity_required
FROM (
    SELECT 1 variant_id, 'Latte' product_name, 'M' variant_name, 1 ingredient_id, 18.000 quantity_required UNION ALL
    SELECT 1, 'Latte', 'M', 4, 180.000 UNION ALL
    SELECT 2, 'Latte', 'L', 1, 22.000 UNION ALL
    SELECT 2, 'Latte', 'L', 4, 240.000 UNION ALL
    SELECT 10, 'Latte', 'XL', 1, 26.000 UNION ALL
    SELECT 10, 'Latte', 'XL', 4, 300.000 UNION ALL
    SELECT 4, 'Americano', 'Standard', 1, 18.000 UNION ALL
    SELECT 5, 'Matcha Latte', 'M', 8, 5.000 UNION ALL
    SELECT 5, 'Matcha Latte', 'M', 4, 180.000 UNION ALL
    SELECT 6, 'Matcha Latte', 'L', 8, 7.000 UNION ALL
    SELECT 6, 'Matcha Latte', 'L', 4, 240.000 UNION ALL
    SELECT 7, 'Trà đào', 'Standard', 5, 8.000 UNION ALL
    SELECT 7, 'Trà đào', 'Standard', 12, 40.000 UNION ALL
    SELECT 7, 'Trà đào', 'Standard', 9, 15.000
) x
JOIN smart_cafe_catalog_db.Product_Variants v ON v.id=x.variant_id AND v.variant_name=x.variant_name
JOIN smart_cafe_catalog_db.Products p ON p.id=v.product_id AND p.name=x.product_name
JOIN smart_cafe_inventory_db.Ingredients i ON i.id=x.ingredient_id
WHERE NOT EXISTS (SELECT 1 FROM smart_cafe_inventory_db.Recipes r WHERE r.variant_id=v.id);
