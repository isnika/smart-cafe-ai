-- Định lượng tham khảo cho mỗi lựa chọn, áp dụng cho một ly Latte.
INSERT INTO smart_cafe_inventory_db.Option_Recipe_Adjustments (option_id, ingredient_id, quantity_delta)
SELECT o.id, x.ingredient_id, x.quantity_delta
FROM (
 SELECT 1 option_id, 'Đường bình thường' option_name, 9 ingredient_id, 10.000 quantity_delta UNION ALL
 SELECT 2, 'Ít đường', 9, 5.000 UNION ALL
 SELECT 3, 'Trân châu', 11, 30.000 UNION ALL
 SELECT 4, 'Thạch cà phê', 17, 30.000
) x
JOIN smart_cafe_catalog_db.Product_Options o ON o.id=x.option_id AND o.option_name=x.option_name
JOIN smart_cafe_inventory_db.Ingredients i ON i.id=x.ingredient_id
WHERE NOT EXISTS (SELECT 1 FROM smart_cafe_inventory_db.Option_Recipe_Adjustments a WHERE a.option_id=o.id);
