-- ============================================================================
-- SMART CAFE AI - SEED DATA SCRIPT (50 SẢN PHẨM & DỮ LIỆU MẪU ĐẦY ĐỦ)
-- ============================================================================
-- Thực thi trên MySQL 8.0+:
--   docker exec -i smartcafe-mysql mysql -uroot -proot < database/seed_data.sql
-- ============================================================================

SET NAMES utf8mb4;
SET CHARACTER SET utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- Làm sạch dữ liệu các bảng trước khi nạp để tránh trùng lặp hoặc lỗi ký tự cũ
TRUNCATE TABLE smart_cafe_catalog_db.Product_Options;
TRUNCATE TABLE smart_cafe_catalog_db.Product_Option_Groups;
TRUNCATE TABLE smart_cafe_catalog_db.Product_Variants;
TRUNCATE TABLE smart_cafe_catalog_db.Products;
TRUNCATE TABLE smart_cafe_catalog_db.Categories;

TRUNCATE TABLE smart_cafe_store_db.Staff_Profiles;
TRUNCATE TABLE smart_cafe_store_db.Tables;
TRUNCATE TABLE smart_cafe_store_db.Branches;

TRUNCATE TABLE smart_cafe_identity_db.Users;
TRUNCATE TABLE smart_cafe_identity_db.Roles;

TRUNCATE TABLE smart_cafe_order_db.Order_Item_Options;
TRUNCATE TABLE smart_cafe_order_db.Order_Items;
TRUNCATE TABLE smart_cafe_order_db.Orders;

TRUNCATE TABLE smart_cafe_inventory_db.Inventories;
TRUNCATE TABLE smart_cafe_inventory_db.Ingredients;
TRUNCATE TABLE smart_cafe_inventory_db.Suppliers;
DELETE FROM smart_cafe_inventory_db.Recipes;

TRUNCATE TABLE smart_cafe_engagement_db.Loyalty_Cards;
TRUNCATE TABLE smart_cafe_engagement_db.Vouchers;

-- ----------------------------------------------------------------------------
-- 1. IDENTITY SERVICE (Roles & Users)
-- ----------------------------------------------------------------------------
USE smart_cafe_identity_db;

INSERT INTO Roles (id, name, description) VALUES
(1, 'ROLE_ADMIN', 'Quản trị viên toàn hệ thống'),
(2, 'ROLE_MANAGER', 'Quản lý chi nhánh cửa hàng'),
(3, 'ROLE_CASHIER', 'Thu ngân quầy thu tiền'),
(4, 'ROLE_BARISTA', 'Nhân viên pha chế quầy Bar'),
(5, 'ROLE_STAFF', 'Nhân viên phục vụ sàn/bàn'),
(6, 'ROLE_CUSTOMER', 'Khách hàng thành viên Smart Cafe')
ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description);

-- Mật khẩu mặc định: 123456 (BCrypt: $2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG)
INSERT INTO Users (id, email, phone, password_hash, full_name, role_id, branch_id, status) VALUES
('usr_admin_001', 'admin@smartcafe.vn', '0901000001', '$2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG', 'Nguyễn Quản Trị', 1, NULL, 'Active'),
('usr_manager_001', 'manager.q1@smartcafe.vn', '0901000002', '$2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG', 'Trần Quản Lý Q1', 2, 1, 'Active'),
('usr_manager_002', 'manager.bt@smartcafe.vn', '0901000006', '$2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG', 'Hoàng Quản Lý BT', 2, 2, 'Active'),
('usr_cashier_001', 'cashier.q1@smartcafe.vn', '0901000003', '$2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG', 'Lê Thu Ngân', 3, 1, 'Active'),
('usr_barista_001', 'barista.q1@smartcafe.vn', '0901000004', '$2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG', 'Phạm Pha Chế', 4, 1, 'Active'),
('usr_staff_001', 'staff_001@smartcafe.vn', '0901000005', '$2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG', 'Võ Phục Vụ', 5, 1, 'Active'),
('usr_cust_001', 'nguyenvanan@gmail.com', '0988111222', '$2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG', 'Nguyễn Văn An', 6, NULL, 'Active'),
('usr_cust_002', 'tranthibinh@gmail.com', '0988333444', '$2a$10$VpiMImOFIQYYzkBLz.AwzO1bkHjE/Lyb5F/XDLCoo964rLqJR06tG', 'Trần Thị Bình', 6, NULL, 'Active')
ON DUPLICATE KEY UPDATE full_name=VALUES(full_name), status=VALUES(status), password_hash=VALUES(password_hash), branch_id=VALUES(branch_id);

-- ----------------------------------------------------------------------------
-- 2. STORE SERVICE (Chi nhánh, Bàn ăn, Nhân sự)
-- ----------------------------------------------------------------------------
USE smart_cafe_store_db;

INSERT INTO Branches (id, code, name, address, phone, latitude, longitude, timezone, opening_time, closing_time, accepts_online_orders, delivery_radius_km, delivery_fee, status) VALUES
(1, 'BR_Q1', 'Smart Café - Flagship Nguyễn Huệ', '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. HCM', '02838221199', 10.7735000, 106.7038000, 'Asia/Ho_Chi_Minh', '07:00:00', '23:00:00', TRUE, 10.0, 15000, 'Active'),
(2, 'BR_BT', 'Smart Café - Landmark 81', 'Tầng trệt Landmark 81, 720A Điện Biên Phủ, P. 22, Bình Thạnh, TP. HCM', '02838992288', 10.7951000, 106.7218000, 'Asia/Ho_Chi_Minh', '07:30:00', '22:30:00', TRUE, 8.0, 18000, 'Active'),
(3, 'BR_HN', 'Smart Café - Phố Cổ Hà Nội', '12 Hàng Bạc, P. Hàng Bạc, Hoàn Kiếm, Hà Nội', '02439263388', 21.0345000, 105.8524000, 'Asia/Ho_Chi_Minh', '06:30:00', '23:00:00', TRUE, 7.0, 15000, 'Active')
ON DUPLICATE KEY UPDATE name=VALUES(name), address=VALUES(address), latitude=VALUES(latitude), longitude=VALUES(longitude), status=VALUES(status);

-- 10 bàn tại Chi nhánh 1 (Quận 1)
INSERT INTO Tables (id, branch_id, table_number, qr_code, is_active) VALUES
(1, 1, 'Bàn 01', 'SMARTCAFE_B01_T01', TRUE),
(2, 1, 'Bàn 02', 'SMARTCAFE_B01_T02', TRUE),
(3, 1, 'Bàn 03', 'SMARTCAFE_B01_T03', TRUE),
(4, 1, 'Bàn 04', 'SMARTCAFE_B01_T04', TRUE),
(5, 1, 'Bàn 05', 'SMARTCAFE_B01_T05', TRUE),
(6, 1, 'Bàn 06', 'SMARTCAFE_B01_T06', TRUE),
(7, 1, 'Bàn 07', 'SMARTCAFE_B01_T07', TRUE),
(8, 1, 'Bàn 08', 'SMARTCAFE_B01_T08', TRUE),
(9, 1, 'Bàn 09', 'SMARTCAFE_B01_T09', TRUE),
(10, 1, 'Bàn 10', 'SMARTCAFE_B01_T10', TRUE)
ON DUPLICATE KEY UPDATE table_number=VALUES(table_number), qr_code=VALUES(qr_code);

-- 10 bàn tại Chi nhánh 2 (Landmark 81)
INSERT INTO Tables (id, branch_id, table_number, qr_code, is_active) VALUES
(11, 2, 'Bàn 01', 'SMARTCAFE_B02_T01', TRUE),
(12, 2, 'Bàn 02', 'SMARTCAFE_B02_T02', TRUE),
(13, 2, 'Bàn 03', 'SMARTCAFE_B02_T03', TRUE),
(14, 2, 'Bàn 04', 'SMARTCAFE_B02_T04', TRUE),
(15, 2, 'Bàn 05', 'SMARTCAFE_B02_T05', TRUE),
(16, 2, 'Bàn 06', 'SMARTCAFE_B02_T06', TRUE),
(17, 2, 'Bàn 07', 'SMARTCAFE_B02_T07', TRUE),
(18, 2, 'Bàn 08', 'SMARTCAFE_B02_T08', TRUE),
(19, 2, 'Bàn 09', 'SMARTCAFE_B02_T09', TRUE),
(20, 2, 'Bàn 10', 'SMARTCAFE_B02_T10', TRUE)
ON DUPLICATE KEY UPDATE table_number=VALUES(table_number), qr_code=VALUES(qr_code);

-- Hồ sơ nhân sự liên kết chi nhánh
INSERT INTO Staff_Profiles (id, user_id, branch_id, employee_code, job_title, employment_type, hire_date, status) VALUES
(1, 'usr_manager_001', 1, 'EMP001', 'Store Manager', 'Full_Time', '2025-01-01', 'Active'),
(2, 'usr_cashier_001', 1, 'EMP002', 'Head Cashier', 'Full_Time', '2025-02-01', 'Active'),
(3, 'usr_barista_001', 1, 'EMP003', 'Lead Barista', 'Full_Time', '2025-02-15', 'Active'),
(4, 'usr_staff_001', 1, 'EMP004', 'Server Staff', 'Part_Time', '2025-03-01', 'Active'),
(5, 'usr_manager_002', 2, 'EMP005', 'Store Manager', 'Full_Time', '2025-01-15', 'Active')
ON DUPLICATE KEY UPDATE job_title=VALUES(job_title), status=VALUES(status);

-- ----------------------------------------------------------------------------
-- 3. CATALOG SERVICE (Categories, 50 Sản Phẩm, Variants, Option Groups & Items)
-- ----------------------------------------------------------------------------
USE smart_cafe_catalog_db;

-- 6 Danh mục sản phẩm lớn
INSERT INTO Categories (id, name, image, sort_order, status) VALUES
(1, 'Cà Phê Truyền Thống', 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=600', 1, 'Active'),
(2, 'Cà Phê Pha Máy', 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=600', 2, 'Active'),
(3, 'Trà Trái Cây & Trà Sữa', 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?w=600', 3, 'Active'),
(4, 'Đá Xay & Sinh Tố', 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?w=600', 4, 'Active'),
(5, 'Nước Ép & Detox Tươi', 'https://images.unsplash.com/photo-1613478223719-2ab802602423?w=600', 5, 'Active'),
(6, 'Bánh Ngọt & Đồ Ăn Kèm', 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=600', 6, 'Active')
ON DUPLICATE KEY UPDATE name=VALUES(name), sort_order=VALUES(sort_order);

-- 50 Sản phẩm chi tiết
INSERT INTO Products (id, category_id, name, image, description, temperature, caffeine_level, flavor_tags, sort_order, status) VALUES
-- --- Nhóm 1: Cà Phê Truyền Thống (1 - 8) ---
(1, 1, 'Cà Phê Đen Đá', 'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?w=500', 'Cà phê Robusta Đắk Lắk nguyên chất pha phin truyền thống, đậm đà sánh quyện.', 'Iced', 'High', '["đậm đà", "đắng thanh", "truyền thống"]', 1, 'Active'),
(2, 1, 'Cà Phê Sữa Đá', 'https://images.unsplash.com/photo-1541167760496-1628856ab772?w=500', 'Sự kết hợp hoàn hảo giữa cà phê phin đậm vị và sữa đặc béo ngọt thơm lừng.', 'Iced', 'High', '["ngọt ngào", "béo ngậy", "đậm đà"]', 2, 'Active'),
(3, 1, 'Bạc Xỉu Sài Gòn', 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?w=500', 'Nhiều sữa ít cà phê, béo ngậy sữa tươi kết hợp sữa đặc và lớp bọt cà phê bồng bềnh.', 'Hot_Or_Iced', 'Medium', '["ngọt dịu", "béo ngậy", "dễ uống"]', 3, 'Active'),
(4, 1, 'Cà Phê Muối Xứ Huế', 'https://images.unsplash.com/photo-1534778101976-62847782c213?w=500', 'Vị đắng cà phê hòa quyện cùng lớp kem muối béo mặn đặc trưng khó quên.', 'Iced', 'Medium', '["mặn mà", "béo ngậy", "độc đáo"]', 4, 'Active'),
(5, 1, 'Cà Phê Trứng Hà Nội', 'https://images.unsplash.com/photo-1509785307050-d4066910ec1e?w=500', 'Lớp kem trứng đánh bông mịn vàng óng bên trên cà phê phin nóng hổi, thơm phức không tanh.', 'Hot', 'Medium', '["thơm béo", "ấm áp", "truyền thống"]', 5, 'Active'),
(6, 1, 'Cà Phê Cốt Dừa Đá Xay', 'https://images.unsplash.com/photo-1577968897966-3d4325b36b61?w=500', 'Nước cốt dừa thơm béo xay đá tuyết mịn, rưới lên dòng cà phê đen sánh đặc.', 'Blended', 'Medium', '["thơm dừa", "mát lạnh", "béo ngậy"]', 6, 'Active'),
(7, 1, 'Cà Phê Đen Nóng', 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=500', 'Từng giọt cà phê phin nhỏ chậm, thơm nồng ấm áp xua tan cái lạnh.', 'Hot', 'High', '["đậm đà", "thơm nồng", "ấm áp"]', 7, 'Active'),
(8, 1, 'Cà Phê Sữa Nóng', 'https://images.unsplash.com/photo-1534040385115-33dcb3acba5b?w=500', 'Cà phê phin nóng hổi hòa tan cùng sữa đặc nguyên kem thơm ngọt ngào.', 'Hot', 'High', '["ấm áp", "ngọt dịu", "đậm đà"]', 8, 'Active'),

-- --- Nhóm 2: Cà Phê Pha Máy & Cold Brew (9 - 17) ---
(9, 2, 'Espresso Đậm Vị', 'https://images.unsplash.com/photo-1510591509098-f4fdc6d0ff04?w=500', 'Chiết xuất từ hạt Arabica Cầu Đất nguyên chất, lớp crema hạt dẻ sánh vàng.', 'Hot', 'High', '["nguyên bản", "đậm đặc", "chua nhẹ"]', 9, 'Active'),
(10, 2, 'Americano Cổ Điển', 'https://images.unsplash.com/photo-1551030173-122aabc4489c?w=500', 'Espresso pha loãng với nước tinh khiết, thanh nhẹ, giữ trọn hương hoa quả mộc.', 'Hot_Or_Iced', 'Medium', '["thanh nhẹ", "ít đắng", "tỉnh táo"]', 10, 'Active'),
(11, 2, 'Caffe Latte Mịn Màng', 'https://images.unsplash.com/photo-1570968915860-54d5c301fa9f?w=500', 'Espresso hòa cùng sữa tươi đánh nóng với lớp micro-foam mỏng mịn như nhung.', 'Hot_Or_Iced', 'Medium', '["mềm mại", "béo sữa", "hương hoa"]', 11, 'Active'),
(12, 2, 'Cappuccino Nghệ Thuật', 'https://images.unsplash.com/photo-1534778101976-62847782c213?w=500', 'Tỷ lệ vàng 1/3 Espresso, 1/3 sữa nóng và 1/3 bọt sữa bồng bềnh phủ bột cacao.', 'Hot', 'Medium', '["bọt sữa dày", "thơm béo", "cân bằng"]', 12, 'Active'),
(13, 2, 'Caramel Macchiato', 'https://images.unsplash.com/photo-1485808191679-5f86510681a2?w=500', 'Vani ngọt ngào, sữa tươi béo ngậy, espresso đậm đà và vệt sốt caramel óng ả.', 'Hot_Or_Iced', 'Medium', '["ngọt caramel", "thơm vani", "nhiều tầng"]', 13, 'Active'),
(14, 2, 'Mocha Socola Đen', 'https://images.unsplash.com/photo-1578314675249-a6910f80cc4e?w=500', 'Sự kết hợp quyến rũ giữa Espresso đậm vị và sốt socola đen nguyên chất thượng hạng.', 'Hot_Or_Iced', 'Medium', '["socola đen", "đậm đà", "hấp dẫn"]', 14, 'Active'),
(15, 2, 'Cold Brew Cam Vàng Sả', 'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?w=500', 'Cà phê ủ lạnh 16 tiếng kết hợp nước cam tươi và sả đập dập sảng khoái.', 'Iced', 'Medium', '["chua thanh", "sảng khoái", "ít đắng"]', 15, 'Active'),
(16, 2, 'Cold Brew Vải Hoa Hồng', 'https://images.unsplash.com/photo-1525610553991-2bede1a236e2?w=500', 'Cà phê ủ lạnh hòa hương hoa hồng dịu nhẹ và trái vải ngâm mọng nước.', 'Iced', 'Medium', '["thơm hoa", "ngọt dịu", "tươi mới"]', 16, 'Active'),
(17, 2, 'Flat White Chuẩn Úc', 'https://images.unsplash.com/photo-1577968897966-3d4325b36b61?w=500', 'Gấp đôi lượng espresso (Double Ristretto) hòa cùng sữa đánh mịn, đậm đà vị cà phê.', 'Hot', 'High', '["sữa mịn", "đậm cà phê", "mịn màng"]', 17, 'Active'),

-- --- Nhóm 3: Trà Trái Cây & Trà Sữa (18 - 27) ---
(18, 3, 'Trà Đào Cam Sả', 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?w=500', 'Trà đen hảo hạng pha cùng cam vàng tươi, sả thơm và những lát đào giòn ngọt.', 'Hot_Or_Iced', 'Low', '["chua ngọt", "thơm đào", "giải nhiệt"]', 18, 'Active'),
(19, 3, 'Trà Vải Hoa Lài', 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?w=500', 'Trà xanh ướp hoa lài thanh tao kết hợp cùng vị ngọt lịm mọng nước của vải thiều.', 'Iced', 'Low', '["thơm lài", "vải mọng nước", "thanh mát"]', 19, 'Active'),
(20, 3, 'Trà Mãng Cầu Tươi Tây Ninh', 'https://images.unsplash.com/photo-1595981267035-7b04ca84a82d?w=500', 'Trà lài kết hợp thịt mãng cầu xiêm tươi dầm chua ngọt giòn bùi cực cuốn.', 'Iced', 'None', '["chua ngọt", "mãng cầu tươi", "bắt vị"]', 20, 'Active'),
(21, 3, 'Trà Ô Long Sen Vàng', 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?w=500', 'Trà Ô Long thượng hạng kết hợp hạt sen Huế bùi bùi và củ năng giòn sần sật.', 'Hot_Or_Iced', 'Low', '["bùi béo", "thanh tao", "giòn sần sật"]', 21, 'Active'),
(22, 3, 'Trà Bưởi Hồng Mật Ong', 'https://images.unsplash.com/photo-1558160074-4d7d8bdf4256?w=500', 'Tép bưởi hồng tươi mọng nước quyện mật ong hoa nhãn và trà lài thơm thanh.', 'Hot_Or_Iced', 'None', '["vitamin c", "ngọt mật ong", "thanh lọc"]', 22, 'Active'),
(23, 3, 'Trà Sữa Ô Long Nướng', 'https://images.unsplash.com/photo-1558857563-b37cfbcf93f9?w=500', 'Trà ô long sấy nướng kỹ mang hương khói đặc trưng hòa quyện sữa tươi béo ngậy.', 'Hot_Or_Iced', 'Medium', '["hương khói", "đậm vị trà", "béo ngậy"]', 23, 'Active'),
(24, 3, 'Trà Sữa Trân Châu Hoàng Gia', 'https://images.unsplash.com/photo-1527661591475-527312dd65f5?w=500', 'Hồng trà cổ điển nấu cùng sữa bột béo thơm, kèm trân châu đen dai dẻo ngâm đường đen.', 'Hot_Or_Iced', 'Medium', '["truyền thống", "béo ngậy", "trân châu dẻo"]', 24, 'Active'),
(25, 3, 'Trà Lài Kem Cheese Macchiato', 'https://images.unsplash.com/photo-1517256064527-09c73fc73e38?w=500', 'Trà lài thanh mát bên dưới, phủ lớp kem phô mai béo mặn sánh mịn bên trên.', 'Iced', 'Low', '["kem béo", "thơm hoa lài", "dịu êm"]', 25, 'Active'),
(26, 3, 'Matcha Latte Uji Nhật Bản', 'https://images.unsplash.com/photo-1536256263959-770b48d82b0a?w=500', 'Bột trà xanh Uji Kyoto nhập khẩu đánh nhuyễn cùng sữa tươi tiệt trùng thơm ngon.', 'Hot_Or_Iced', 'Medium', '["matcha uji", "chát nhẹ", "thơm sữa"]', 26, 'Active'),
(27, 3, 'Trà Hojicha Gạo Rang Sữa Tươi', 'https://images.unsplash.com/photo-1579738897414-a38b7d4041b6?w=500', 'Trà xanh rang nhiệt độ cao thơm mùi gạo nướng, hàm lượng caffeine thấp dễ chịu.', 'Hot_Or_Iced', 'Low', '["hương gạo rang", "thơm khói", "êm dịu"]', 27, 'Active'),

-- --- Nhóm 4: Đá Xay & Sinh Tố (28 - 35) ---
(28, 4, 'Caramel Coffee Freeze Đá Xay', 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?w=500', 'Cà phê espresso xay cùng sốt caramel béo ngọt, phủ lớp kem bông tuyết whipping cream.', 'Blended', 'Medium', '["ngọt mát", "caramel béo", "kem tươi"]', 28, 'Active'),
(29, 4, 'Matcha Freeze Đậu Đỏ', 'https://images.unsplash.com/photo-1517256064527-09c73fc73e38?w=500', 'Matcha đá xay mát lạnh, kèm sốt đậu đỏ ngọt bùi và thạch matcha dai ngon.', 'Blended', 'Medium', '["matcha thơm", "đậu đỏ bùi", "mát lạnh"]', 29, 'Active'),
(30, 4, 'Socola Oreo Cookie Đá Xay', 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?w=500', 'Socola đen nguyên chất xay nhuyễn cùng bánh Oreo giòn rụm và kem sữa béo.', 'Blended', 'Low', '["socola đen", "bánh oreo giòn", "ngọt ngào"]', 30, 'Active'),
(31, 4, 'Sinh Tố Bơ Dừa Sáp Cầu Kè', 'https://images.unsplash.com/photo-1546173159-315724a31696?w=500', 'Bơ sáp dẻo thơm xay cùng cốt dừa tươi ngọt béo ngậy, giàu dưỡng chất tốt cho sức khỏe.', 'Blended', 'None', '["béo ngậy", "bơ dẻo", "ngon ngậy"]', 31, 'Active'),
(32, 4, 'Sinh Tố Xoài Chanh Dây', 'https://images.unsplash.com/photo-1553530666-ba11a7da3888?w=500', 'Xoài cát Hòa Lộc chín vàng kết hợp chanh dây tươi chua ngọt đánh thức vị giác.', 'Blended', 'None', '["chua ngọt", "thơm xoài", "giàu vitamin"]', 32, 'Active'),
(33, 4, 'Sinh Tố Việt Quất Sữa Chua', 'https://images.unsplash.com/photo-1589733955941-5eeaf752f6dd?w=500', 'Quả việt quất tự nhiên xay cùng sữa chua Hy Lạp thơm ngậy, đẹp da giữ dáng.', 'Blended', 'None', '["chua thanh", "sữa chua", "chống oxy hóa"]', 33, 'Active'),
(34, 4, 'Trà Xanh Freeze Thạch Matcha', 'https://images.unsplash.com/photo-1536256263959-770b48d82b0a?w=500', 'Trà xanh đá xay đậm vị Nhật Bản, topping thạch giòn mát và kem tươi bồng bềnh.', 'Blended', 'Medium', '["thạch dai", "matcha đậm", "kem whipping"]', 34, 'Active'),
(35, 4, 'Chanh Tuyết Bạc Hà', 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?w=500', 'Đá xay chanh tươi mọng nước hòa quyện tinh chất lá bạc hà the mát bừng tỉnh.', 'Blended', 'None', '["the mát", "chua sảng khoái", "giải nhiệt"]', 35, 'Active'),

-- --- Nhóm 5: Nước Ép Tươi & Detox (36 - 42) ---
(36, 5, 'Nước Ép Cam Tươi Sành Mọng', 'https://images.unsplash.com/photo-1613478223719-2ab802602423?w=500', '100% cam sành vắt tươi nguyên chất, không thêm đường hóa học, dồi dào Vitamin C.', 'Iced', 'None', '["vitamin c", "ngọt tự nhiên", "tươi mới"]', 36, 'Active'),
(37, 5, 'Nước Ép Dưa Hấu Bạc Hà', 'https://images.unsplash.com/photo-1589733955941-5eeaf752f6dd?w=500', 'Dưa hấu đỏ ngọt mát tự nhiên ép lạnh cùng vài lá bạc hà tươi thanh lọc cơ thể.', 'Iced', 'None', '["ngọt mát", "thanh nhiệt", "màu đỏ đẹp"]', 37, 'Active'),
(38, 5, 'Nước Ép Táo Cà Rốt Củ Dền', 'https://images.unsplash.com/photo-1622597467836-f3285f2131b8?w=500', 'Hỗn hợp nước ép củ quả giàu vitamin A và chất chống oxy hóa, hỗ trợ tuần hoàn máu.', 'Iced', 'None', '["thanh lọc", "đẹp da", "tốt cho sức khỏe"]', 38, 'Active'),
(39, 5, 'Nước Ép Cần Tây Táo Xanh Detox', 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?w=500', 'Cần Tây tươi ép cùng táo xanh thơm giòn, thức uống thanh lọc mỡ thừa hiệu quả.', 'Iced', 'None', '["detox", "ít calo", "tươi xanh"]', 39, 'Active'),
(40, 5, 'Nước Ép Thơm Ổi Hồng', 'https://images.unsplash.com/photo-1536935338788-846bb9981813?w=500', 'Sự hòa quyện tuyệt vời giữa ổi ruột hồng thơm ngát và vị chua dịu của dứa tươi.', 'Iced', 'None', '["chua thanh", "thơm lừng", "giàu chất xơ"]', 40, 'Active'),
(41, 5, 'Nước Dừa Tươi Hạt Sen', 'https://images.unsplash.com/photo-1525385133512-2f3bdd039054?w=500', 'Nước dừa xiêm Bến Tre ngọt lành kết hợp hạt sen tươi hấp chín mềm bùi ngọt.', 'Iced', 'None', '["ngọt lành", "hạt sen bùi", "tự nhiên"]', 41, 'Active'),
(42, 5, 'Trà Trái Cây Nhiệt Đới Tươi', 'https://images.unsplash.com/photo-1497534446932-c925b458314e?w=500', 'Trà hoa quả kết hợp dưa hấu, táo, dứa, cam vàng cắt hạt lựu thơm ngon vui miệng.', 'Iced', 'Low', '["nhiều loại quả", "chua ngọt", "thanh mát"]', 42, 'Active'),

-- --- Nhóm 6: Bánh Ngọt & Đồ Ăn Kèm (43 - 50) ---
(43, 6, 'Bánh Croissant Bơ Pháp Nướng', 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=500', 'Bánh sừng bò ngàn lớp xốp mềm, dậy mùi bơ Isigny Pháp thơm nức khi hâm nóng.', NULL, 'None', '["bơ thơm", "ngàn lớp", "giòn xốp"]', 43, 'Active'),
(44, 6, 'Bánh Tiramisu Ca Cao Ý', 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=500', 'Lớp bánh ladyfinger đẫm cà phê rượu rum xen kẽ kem Mascarpone béo ngậy phủ bột cacao.', NULL, 'Low', '["mềm mịn", "cà phê mascarpone", "ngọt ngào"]', 44, 'Active'),
(45, 6, 'Bánh Mì Hoa Cúc Phô Mai', 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=500', 'Bánh mì bơ hoa cúc mềm mịn thơm lừng với nhân phô mai béo ngậy tan chảy.', NULL, 'None', '["bánh mềm", "phô mai béo", "hương hoa cúc"]', 45, 'Active'),
(46, 6, 'Bánh Mousse Chanh Dây', 'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=500', 'Bánh mousse phô mai mềm tan trong miệng kết hợp lớp thạch chanh dây chua thanh ngọt dịu.', NULL, 'None', '["chua ngọt", "mousse mịn", "không ngấy"]', 46, 'Active'),
(47, 6, 'Bánh Phô Mai Nướng Basque Burnt', 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?w=500', 'Bánh cheesecake nướng xém cạnh thơm mùi caramen, bên trong mềm mướt béo ngậy.', NULL, 'None', '["cháy xém thơm", "béo ngậy", "mềm tan"]', 47, 'Active'),
(48, 6, 'Bánh Tart Trứng Bồ Đào Nha', 'https://images.unsplash.com/photo-1587241321921-91a834d6d191?w=500', 'Vỏ bánh ngàn lớp giòn rụm ôm trọn lớp nhân trứng sữa nướng mềm mịn béo ngậy.', NULL, 'None', '["vỏ giòn", "nhân trứng sữa", "ấm nóng"]', 48, 'Active'),
(49, 6, 'Bánh Mì Que Pate Hải Phòng', 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?w=500', 'Bánh mì que nướng giòn rụm với nhân pate gan béo ngậy và tương ớt chí chương thơm nồng.', NULL, 'None', '["pate thơm", "chí chương cay", "giòn rụm"]', 49, 'Active'),
(50, 6, 'Hạt Điều Rang Muối Bình Phước', 'https://images.unsplash.com/photo-1536599018102-9f803c140fc1?w=500', 'Hạt điều cùi dừa loại 1 nguyên vỏ lụa rang củi, bùi béo giòn thơm nhâm nhi bên tách cà phê.', NULL, 'None', '["giòn rụm", "bùi béo", "nhâm nhi"]', 50, 'Active')
ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description), temperature=VALUES(temperature), flavor_tags=VALUES(flavor_tags);

-- ----------------------------------------------------------------------------
-- 4. PRODUCT VARIANTS (Giá bán cho từng kích cỡ Size S, M, L hoặc Tiêu chuẩn)
-- ----------------------------------------------------------------------------

-- Tạo biến thể (Size M và Size L cho 42 món đồ uống 1 -> 42)
INSERT INTO Product_Variants (product_id, variant_name, price, sort_order, status) VALUES
-- 1. Cà phê đen đá
(1, 'Size M', 29000, 1, 'Active'), (1, 'Size L', 39000, 2, 'Active'),
-- 2. Cà phê sữa đá
(2, 'Size M', 35000, 1, 'Active'), (2, 'Size L', 45000, 2, 'Active'),
-- 3. Bạc xỉu Sài Gòn
(3, 'Size M', 39000, 1, 'Active'), (3, 'Size L', 49000, 2, 'Active'),
-- 4. Cà phê muối
(4, 'Size M', 42000, 1, 'Active'), (4, 'Size L', 52000, 2, 'Active'),
-- 5. Cà phê trứng
(5, 'Size M', 49000, 1, 'Active'),
-- 6. Cà phê cốt dừa
(6, 'Size M', 49000, 1, 'Active'), (6, 'Size L', 59000, 2, 'Active'),
-- 7. Đen nóng
(7, 'Size M', 29000, 1, 'Active'),
-- 8. Sữa nóng
(8, 'Size M', 35000, 1, 'Active'),
-- 9. Espresso
(9, 'Single', 35000, 1, 'Active'), (9, 'Double', 45000, 2, 'Active'),
-- 10. Americano
(10, 'Size M', 39000, 1, 'Active'), (10, 'Size L', 49000, 2, 'Active'),
-- 11. Caffe Latte
(11, 'Size M', 52000, 1, 'Active'), (11, 'Size L', 62000, 2, 'Active'),
-- 12. Cappuccino
(12, 'Size M', 52000, 1, 'Active'), (12, 'Size L', 62000, 2, 'Active'),
-- 13. Caramel Macchiato
(13, 'Size M', 59000, 1, 'Active'), (13, 'Size L', 69000, 2, 'Active'),
-- 14. Mocha Socola
(14, 'Size M', 59000, 1, 'Active'), (14, 'Size L', 69000, 2, 'Active'),
-- 15. Cold Brew Cam Sả
(15, 'Size M', 55000, 1, 'Active'), (15, 'Size L', 65000, 2, 'Active'),
-- 16. Cold Brew Vải
(16, 'Size M', 55000, 1, 'Active'), (16, 'Size L', 65000, 2, 'Active'),
-- 17. Flat White
(17, 'Size M', 55000, 1, 'Active'),
-- 18. Trà Đào Cam Sả
(18, 'Size M', 45000, 1, 'Active'), (18, 'Size L', 55000, 2, 'Active'),
-- 19. Trà Vải Hoa Lài
(19, 'Size M', 45000, 1, 'Active'), (19, 'Size L', 55000, 2, 'Active'),
-- 20. Trà Mãng Cầu
(20, 'Size M', 49000, 1, 'Active'), (20, 'Size L', 59000, 2, 'Active'),
-- 21. Trà Ô Long Sen Vàng
(21, 'Size M', 49000, 1, 'Active'), (21, 'Size L', 59000, 2, 'Active'),
-- 22. Trà Bưởi Hồng Mật Ong
(22, 'Size M', 49000, 1, 'Active'), (22, 'Size L', 59000, 2, 'Active'),
-- 23. Trà Sữa Ô Long Nướng
(23, 'Size M', 45000, 1, 'Active'), (23, 'Size L', 55000, 2, 'Active'),
-- 24. Trà Sữa Trân Châu Hoàng Gia
(24, 'Size M', 45000, 1, 'Active'), (24, 'Size L', 55000, 2, 'Active'),
-- 25. Trà Lài Kem Cheese
(25, 'Size M', 49000, 1, 'Active'), (25, 'Size L', 59000, 2, 'Active'),
-- 26. Matcha Latte Uji
(26, 'Size M', 55000, 1, 'Active'), (26, 'Size L', 65000, 2, 'Active'),
-- 27. Trà Hojicha Gạo Rang
(27, 'Size M', 52000, 1, 'Active'), (27, 'Size L', 62000, 2, 'Active'),
-- 28. Caramel Coffee Freeze
(28, 'Size M', 59000, 1, 'Active'), (28, 'Size L', 69000, 2, 'Active'),
-- 29. Matcha Freeze Đậu Đỏ
(29, 'Size M', 62000, 1, 'Active'), (29, 'Size L', 72000, 2, 'Active'),
-- 30. Socola Oreo Đá Xay
(30, 'Size M', 59000, 1, 'Active'), (30, 'Size L', 69000, 2, 'Active'),
-- 31. Sinh Tố Bơ Dừa Sáp
(31, 'Size M', 65000, 1, 'Active'), (31, 'Size L', 75000, 2, 'Active'),
-- 32. Sinh Tố Xoài Chanh Dây
(32, 'Size M', 55000, 1, 'Active'), (32, 'Size L', 65000, 2, 'Active'),
-- 33. Sinh Tố Việt Quất
(33, 'Size M', 62000, 1, 'Active'), (33, 'Size L', 72000, 2, 'Active'),
-- 34. Trà Xanh Freeze Thạch
(34, 'Size M', 59000, 1, 'Active'), (34, 'Size L', 69000, 2, 'Active'),
-- 35. Chanh Tuyết Bạc Hà
(35, 'Size M', 45000, 1, 'Active'), (35, 'Size L', 55000, 2, 'Active'),
-- 36. Nước Ép Cam Tươi
(36, 'Size M', 45000, 1, 'Active'), (36, 'Size L', 55000, 2, 'Active'),
-- 37. Nước Ép Dưa Hấu
(37, 'Size M', 42000, 1, 'Active'), (37, 'Size L', 52000, 2, 'Active'),
-- 38. Nước Ép Táo Cà Rốt Củ Dền
(38, 'Size M', 52000, 1, 'Active'), (38, 'Size L', 62000, 2, 'Active'),
-- 39. Nước Ép Cần Tây Táo Xanh
(39, 'Size M', 52000, 1, 'Active'), (39, 'Size L', 62000, 2, 'Active'),
-- 40. Nước Ép Thơm Ổi Hồng
(40, 'Size M', 49000, 1, 'Active'), (40, 'Size L', 59000, 2, 'Active'),
-- 41. Nước Dừa Tươi Hạt Sen
(41, 'Size M', 49000, 1, 'Active'), (41, 'Size L', 59000, 2, 'Active'),
-- 42. Trà Trái Cây Nhiệt Đới
(42, 'Size M', 49000, 1, 'Active'), (42, 'Size L', 59000, 2, 'Active'),

-- Các món bánh ngọt và ăn kèm (43 - 50: biến thể Standard)
(43, 'Tiêu Chuẩn', 38000, 1, 'Active'),
(44, 'Hũ Thủy Tinh', 49000, 1, 'Active'),
(45, 'Phần Tiêu Chuẩn', 42000, 1, 'Active'),
(46, 'Miếng Tam Giác', 45000, 1, 'Active'),
(47, 'Miếng Tam Giác', 55000, 1, 'Active'),
(48, 'Set 2 Bánh', 39000, 1, 'Active'),
(49, 'Phần 3 Chiếc', 35000, 1, 'Active'),
(50, 'Gói 100g', 45000, 1, 'Active')
ON DUPLICATE KEY UPDATE price=VALUES(price), status=VALUES(status);

-- ----------------------------------------------------------------------------
-- 5. OPTION GROUPS & OPTIONS (Tùy chọn Đường, Đá, Topping, Sữa)
-- ----------------------------------------------------------------------------

-- Thêm Nhóm Option cho các món Đồ Uống tiêu biểu (ví dụ món 1, 2, 3, 18, 23, 24)
INSERT INTO Product_Option_Groups (id, product_id, name, selection_type, is_required, min_select, max_select, sort_order) VALUES
-- Món 2: Cà Phê Sữa Đá
(1, 2, 'Chọn Mức Đường', 'Single', TRUE, 1, 1, 1),
(2, 2, 'Chọn Mức Đá', 'Single', TRUE, 1, 1, 2),
(3, 2, 'Thêm Topping', 'Multiple', FALSE, 0, 3, 3),

-- Món 18: Trà Đào Cam Sả
(4, 18, 'Chọn Mức Đường', 'Single', TRUE, 1, 1, 1),
(5, 18, 'Chọn Mức Đá', 'Single', TRUE, 1, 1, 2),
(6, 18, 'Topping Yêu Thích', 'Multiple', FALSE, 0, 4, 3),

-- Món 24: Trà Sữa Trân Châu Hoàng Gia
(7, 24, 'Mức Ngọt (Đường)', 'Single', TRUE, 1, 1, 1),
(8, 24, 'Lượng Đá', 'Single', TRUE, 1, 1, 2),
(9, 24, 'Topping Thêm', 'Multiple', FALSE, 0, 5, 3),
(10, 24, 'Tùy Chọn Sữa', 'Single', FALSE, 0, 1, 4)
ON DUPLICATE KEY UPDATE name=VALUES(name), selection_type=VALUES(selection_type);

-- Chi tiết từng Option
INSERT INTO Product_Options (id, group_id, option_name, extra_price, is_default, sort_order, status) VALUES
-- Nhóm 1: Mức đường món 2
(1, 1, '100% Đường (Chuẩn)', 0, TRUE, 1, 'Active'),
(2, 1, '70% Đường', 0, FALSE, 2, 'Active'),
(3, 1, '50% Đường', 0, FALSE, 3, 'Active'),
(4, 1, 'Không Đường', 0, FALSE, 4, 'Active'),

-- Nhóm 2: Mức đá món 2
(5, 2, '100% Đá (Chuẩn)', 0, TRUE, 1, 'Active'),
(6, 2, '70% Đá', 0, FALSE, 2, 'Active'),
(7, 2, '50% Đá', 0, FALSE, 3, 'Active'),
(8, 2, 'Không Đá', 0, FALSE, 4, 'Active'),

-- Nhóm 3: Topping món 2
(9, 3, 'Thạch Cà Phê', 8000, FALSE, 1, 'Active'),
(10, 3, 'Kem Cheese Mặn', 12000, FALSE, 2, 'Active'),

-- Nhóm 4 & 5: Đường & Đá món 18
(11, 4, '100% Đường (Chuẩn)', 0, TRUE, 1, 'Active'),
(12, 4, '70% Đường', 0, FALSE, 2, 'Active'),
(13, 4, '50% Đường', 0, FALSE, 3, 'Active'),
(14, 5, '100% Đá (Chuẩn)', 0, TRUE, 1, 'Active'),
(15, 5, '70% Đá', 0, FALSE, 2, 'Active'),
(16, 5, 'Không Đá', 0, FALSE, 3, 'Active'),

-- Nhóm 6: Topping món 18
(17, 6, 'Đào Ngâm Giòn Thêm (3 Miếng)', 10000, FALSE, 1, 'Active'),
(18, 6, 'Hạt Sen Huế Thơm Bùi', 10000, FALSE, 2, 'Active'),
(19, 6, 'Trân Châu Trắng 3Q', 8000, FALSE, 3, 'Active'),

-- Nhóm 7 & 8: Đường & Đá món 24
(20, 7, '100% Đường (Chuẩn)', 0, TRUE, 1, 'Active'),
(21, 7, '70% Đường', 0, FALSE, 2, 'Active'),
(22, 7, '50% Đường', 0, FALSE, 3, 'Active'),
(23, 7, '30% Đường', 0, FALSE, 4, 'Active'),
(24, 8, '100% Đá (Chuẩn)', 0, TRUE, 1, 'Active'),
(25, 8, '70% Đá', 0, FALSE, 2, 'Active'),
(26, 8, '50% Đá', 0, FALSE, 3, 'Active'),
(27, 8, 'Đá Riêng', 0, FALSE, 4, 'Active'),

-- Nhóm 9: Topping món 24
(28, 9, 'Trân Châu Hoàng Gia Thêm', 8000, FALSE, 1, 'Active'),
(29, 9, 'Trân Châu Trắng Giòn', 8000, FALSE, 2, 'Active'),
(30, 9, 'Pudding Trứng Béo Mịn', 10000, FALSE, 3, 'Active'),
(31, 9, 'Kem Macchiato Phô Mai', 12000, FALSE, 4, 'Active'),

-- Nhóm 10: Sữa món 24
(32, 10, 'Sữa Tươi Tiệt Trùng', 0, TRUE, 1, 'Active'),
(33, 10, 'Đổi Sữa Yến Mạch Oatly (Thuần Chay)', 12000, FALSE, 2, 'Active')
ON DUPLICATE KEY UPDATE option_name=VALUES(option_name), extra_price=VALUES(extra_price), is_default=VALUES(is_default);

-- ----------------------------------------------------------------------------
-- 6. INVENTORY SERVICE (Nguyên vật liệu & Nhà cung cấp)
-- ----------------------------------------------------------------------------
USE smart_cafe_inventory_db;

INSERT INTO Suppliers (id, name, phone, email, tax_code, address, status) VALUES
(1, 'Công ty TNHH Cà Phê Tây Nguyên', '0903112233', 'sales@taynguyencoffee.vn', '0312998877', 'Thành phố Buôn Ma Thuột, Đắk Lắk', 'Active'),
(2, 'Công ty Cổ phần Sữa Việt Nam (Vinamilk)', '02854155555', 'vinamilk@vinamilk.com.vn', '0300588569', 'Số 10 Tân Trào, P. Tân Phú, Quận 7, TP. HCM', 'Active'),
(3, 'Trang trại Nông sản Đà Lạt Gap', '02633822999', 'contact@dalatgap.com', '5800456789', 'Thành phố Đà Lạt, Lâm Đồng', 'Active')
ON DUPLICATE KEY UPDATE name=VALUES(name);

INSERT INTO Ingredients (id, name, unit, is_active) VALUES
(1, 'Hạt Cà Phê Robusta Buôn Ma Thuột', 'g', TRUE),
(2, 'Hạt Cà Phê Arabica Cầu Đất', 'g', TRUE),
(3, 'Sữa Đặc Có Đường Ông Thọ', 'ml', TRUE),
(4, 'Sữa Tươi Tiệt Trùng Nguyên Kem', 'ml', TRUE),
(5, 'Trà Đen Thượng Hạng', 'g', TRUE),
(6, 'Trà Ô Long Cao Cấp', 'g', TRUE),
(7, 'Trà Xanh Ướp Hoa Lài', 'g', TRUE),
(8, 'Bột Trà Xanh Matcha Uji', 'g', TRUE),
(9, 'Đường Mía Tinh Luyện', 'g', TRUE),
(10, 'Bột Sữa Béo Pha Chế', 'g', TRUE),
(11, 'Trân Châu Đen Hoàng Gia', 'g', TRUE),
(12, 'Đào Ngâm Miếng Đóng Hộp', 'g', TRUE),
(13, 'Hạt Sen Tươi', 'g', TRUE),
(14, 'Nước Cốt Dừa Tươi Bến Tre', 'ml', TRUE),
(15, 'Sốt Caramel Davinci', 'ml', TRUE),
(16, 'Sốt Socola Đen Hershey', 'ml', TRUE)
ON DUPLICATE KEY UPDATE name=VALUES(name);

-- Tồn kho ban đầu tại Chi nhánh 1 (Quận 1)
INSERT INTO Inventories (branch_id, ingredient_id, quantity_in_stock, reserved_quantity, reorder_level, average_cost) VALUES
(1, 1, 50000.000, 0, 10000.000, 0.2500),
(1, 2, 30000.000, 0, 5000.000, 0.4500),
(1, 3, 40000.000, 0, 8000.000, 0.0800),
(1, 4, 100000.000, 0, 20000.000, 0.0350),
(1, 5, 20000.000, 0, 4000.000, 0.3000),
(1, 6, 20000.000, 0, 4000.000, 0.4000),
(1, 7, 20000.000, 0, 4000.000, 0.3500),
(1, 8, 5000.000, 0, 1000.000, 1.2000),
(1, 9, 80000.000, 0, 15000.000, 0.0250),
(1, 10, 50000.000, 0, 10000.000, 0.1200),
(1, 11, 30000.000, 0, 5000.000, 0.0600),
(1, 12, 25000.000, 0, 5000.000, 0.0900),
(1, 13, 20000.000, 0, 1000.000, 0.1500),
(1, 14, 30000.000, 0, 1000.000, 0.0800),
(1, 15, 20000.000, 0, 500.000, 0.2000),
(1, 16, 20000.000, 0, 500.000, 0.2200)
ON DUPLICATE KEY UPDATE quantity_in_stock=VALUES(quantity_in_stock);

-- Recipes consumed by the live order history above. Keeping these rows in the
-- main seed makes the inventory forecasting snapshot usable without requiring
-- a second manual seed step.
INSERT INTO Recipes (variant_id, ingredient_id, quantity_required) VALUES
(1, 1, 20.000), (1, 9, 15.000),
(4, 1, 28.000), (4, 3, 45.000),
(5, 1, 15.000), (5, 3, 40.000), (5, 4, 60.000),
(7, 1, 20.000), (7, 3, 30.000), (7, 4, 40.000),
(9, 1, 20.000), (9, 3, 30.000), (9, 9, 10.000),
(10, 1, 20.000), (10, 3, 30.000), (10, 14, 50.000),
(11, 1, 25.000), (11, 3, 40.000), (11, 14, 70.000)
ON DUPLICATE KEY UPDATE quantity_required=VALUES(quantity_required);

-- ----------------------------------------------------------------------------
-- 7. ENGAGEMENT SERVICE (Hạng thẻ thành viên & Voucher khuyến mãi)
-- ----------------------------------------------------------------------------
USE smart_cafe_engagement_db;

INSERT INTO Loyalty_Cards (user_id, current_stamps, lifetime_stamps_earned, total_redeemed_cups) VALUES
('usr_cust_001', 5, 15, 1),
('usr_cust_002', 2, 8, 0)
ON DUPLICATE KEY UPDATE current_stamps=VALUES(current_stamps);

INSERT INTO Vouchers (code, name, discount_type, discount_value, min_order_amount, max_discount_amount, usage_limit_total, usage_limit_per_user, starts_at, ends_at, status) VALUES
('CHAOBANMOI', 'Giảm 20.000đ cho đơn đầu tiên', 'Fixed', 20000, 50000, 20000, 10000, 1, '2025-01-01 00:00:00', '2027-12-31 23:59:59', 'Active'),
('SMARTCAFE10', 'Giảm 10% tổng hóa đơn', 'Percent', 10, 80000, 30000, 5000, 3, '2025-01-01 00:00:00', '2027-12-31 23:59:59', 'Active'),
('FREESHIP', 'Miễn phí giao hàng tận nơi', 'Fixed', 20000, 100000, 20000, 5000, 2, '2025-01-01 00:00:00', '2027-12-31 23:59:59', 'Active'),
('COFFEELOVER', 'Giảm 30K cho tín đồ mê cà phê', 'Fixed', 30000, 120000, 30000, 2000, 1, '2025-01-01 00:00:00', '2027-12-31 23:59:59', 'Active')
ON DUPLICATE KEY UPDATE name=VALUES(name), status=VALUES(status);

-- ----------------------------------------------------------------------------
-- 8. ORDER SERVICE (Đơn hàng mẫu & Báo cáo doanh thu chi nhánh)
-- ----------------------------------------------------------------------------
USE smart_cafe_order_db;

INSERT INTO Orders (
    id, order_code, user_id, created_by, branch_id, table_session_id, order_source, fulfillment_type,
    delivery_name, delivery_phone, delivery_address, delivery_latitude, delivery_longitude,
    sub_total, item_discount_amount, voucher_code, voucher_discount_amount, delivery_fee, vat_amount, final_amount,
    status, payment_status, completed_at, created_at
) VALUES
(1, 'ORD-20261125-0001', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 74000, 0, NULL, 0, 0, 6727, 74000,
 'Completed', 'Paid', '2026-11-25 10:20:00', '2026-11-25 10:05:00'),
(2, 'ORD-20261127-0002', 'usr_cust_002', NULL, 1, NULL, 'Online', 'Delivery',
 'Trần Thị Bình', '0988333444', '68 Nguyễn Huệ, Q1', 10.7735, 106.7038,
 110000, 0, 'FREESHIP', 20000, 20000, 10000, 110000,
 'Completed', 'Paid', '2026-11-27 11:25:00', '2026-11-27 11:10:00'),
(3, 'ORD-20261128-0003', 'usr_cust_001', 'usr_manager_002', 2, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 84000, 0, NULL, 0, 0, 7636, 84000,
 'Completed', 'Paid', '2026-11-28 09:35:00', '2026-11-28 09:20:00'),
(4, 'ORD-20261129-0004', 'usr_cust_002', NULL, 2, NULL, 'Online', 'Delivery',
 'Trần Thị Bình', '0988333444', 'Landmark 81, Bình Thạnh', 10.7951, 106.7218,
 138000, 0, NULL, 0, 18000, 12545, 156000,
 'Completed', 'Paid', '2026-11-29 14:20:00', '2026-11-29 14:05:00'),
(5, 'ORD-20261130-0005', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 98000, 0, NULL, 0, 0, 8909, 98000,
 'Completed', 'Paid', '2026-11-30 08:50:00', '2026-11-30 08:35:00'),

-- DEMO ONLY: branch 1 revenue-history fixture for forecasting; not real sales data.
-- Branch 1 now has one completed order on every day from 2026-11-06 through
-- 2026-11-30 (25 consecutive calendar days before the 2026-12-01 forecast date).
(6, 'ORD-20261115-0006', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 58000, 0, NULL, 0, 0, 5272, 58000,
 'Completed', 'Paid', '2026-11-15 10:20:00', '2026-11-15 10:05:00'),
(7, 'ORD-20261116-0007', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 90000, 0, NULL, 0, 0, 8181, 90000,
 'Completed', 'Paid', '2026-11-16 11:25:00', '2026-11-16 11:10:00'),
(8, 'ORD-20261117-0008', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 39000, 0, NULL, 0, 0, 3545, 39000,
 'Completed', 'Paid', '2026-11-17 09:35:00', '2026-11-17 09:20:00'),
(9, 'ORD-20261118-0009', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 84000, 0, NULL, 0, 0, 7636, 84000,
 'Completed', 'Paid', '2026-11-18 14:20:00', '2026-11-18 14:05:00'),
(10, 'ORD-20261119-0010', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 49000, 0, NULL, 0, 0, 4454, 49000,
 'Completed', 'Paid', '2026-11-19 08:50:00', '2026-11-19 08:35:00'),
(11, 'ORD-20261120-0011', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 49000, 0, NULL, 0, 0, 4454, 49000,
 'Completed', 'Paid', '2026-11-20 16:20:00', '2026-11-20 16:05:00'),
(12, 'ORD-20261121-0012', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 29000, 0, NULL, 0, 0, 2636, 29000,
 'Completed', 'Paid', '2026-11-21 10:20:00', '2026-11-21 10:05:00'),
(13, 'ORD-20261122-0013', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 45000, 0, NULL, 0, 0, 4090, 45000,
 'Completed', 'Paid', '2026-11-22 12:25:00', '2026-11-22 12:10:00'),
(14, 'ORD-20261123-0014', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 78000, 0, NULL, 0, 0, 7090, 78000,
 'Completed', 'Paid', '2026-11-23 13:20:00', '2026-11-23 13:05:00'),
(15, 'ORD-20261124-0015', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 42000, 0, NULL, 0, 0, 3818, 42000,
 'Completed', 'Paid', '2026-11-24 15:20:00', '2026-11-24 15:05:00'),
(16, 'ORD-20261126-0016', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 98000, 0, NULL, 0, 0, 8909, 98000,
 'Completed', 'Paid', '2026-11-26 09:20:00', '2026-11-26 09:05:00'),
(17, 'ORD-20261128-0017', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 98000, 0, NULL, 0, 0, 8909, 98000,
 'Completed', 'Paid', '2026-11-28 17:20:00', '2026-11-28 17:05:00'),
(18, 'ORD-20261129-0018', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 29000, 0, NULL, 0, 0, 2636, 29000,
 'Completed', 'Paid', '2026-11-29 11:20:00', '2026-11-29 11:05:00'),

-- 2026-11-06..14: complete the 25-day branch-1 history and add clear
-- repeat signals for the two seeded customer profiles.
(19, 'ORD-20261106-0019', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 29000, 0, NULL, 0, 0, 2636, 29000,
 'Completed', 'Paid', '2026-11-06 08:20:00', '2026-11-06 08:05:00'),
(20, 'ORD-20261107-0020', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 45000, 0, NULL, 0, 0, 4090, 45000,
 'Completed', 'Paid', '2026-11-07 09:15:00', '2026-11-07 09:00:00'),
(21, 'ORD-20261108-0021', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 49000, 0, NULL, 0, 0, 4454, 49000,
 'Completed', 'Paid', '2026-11-08 10:30:00', '2026-11-08 10:15:00'),
(22, 'ORD-20261109-0022', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 42000, 0, NULL, 0, 0, 3818, 42000,
 'Completed', 'Paid', '2026-11-09 11:10:00', '2026-11-09 10:55:00'),
(23, 'ORD-20261110-0023', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 48000, 0, NULL, 0, 0, 4363, 48000,
 'Completed', 'Paid', '2026-11-10 13:20:00', '2026-11-10 13:05:00'),
(24, 'ORD-20261111-0024', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 39000, 0, NULL, 0, 0, 3545, 39000,
 'Completed', 'Paid', '2026-11-11 14:25:00', '2026-11-11 14:10:00'),
(25, 'ORD-20261112-0025', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 58000, 0, NULL, 0, 0, 5272, 58000,
 'Completed', 'Paid', '2026-11-12 15:35:00', '2026-11-12 15:20:00'),
(26, 'ORD-20261113-0026', 'usr_cust_002', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 90000, 0, NULL, 0, 0, 8181, 90000,
 'Completed', 'Paid', '2026-11-13 16:40:00', '2026-11-13 16:25:00'),
(27, 'ORD-20261114-0027', 'usr_cust_001', 'usr_cashier_001', 1, NULL, 'POS', 'Pickup',
 NULL, NULL, NULL, NULL, NULL,
 48000, 0, NULL, 0, 0, 4363, 48000,
 'Completed', 'Paid', '2026-11-14 17:20:00', '2026-11-14 17:05:00')
ON DUPLICATE KEY UPDATE status=VALUES(status);

INSERT INTO Order_Items (id, order_id, product_id, variant_id, product_name, variant_name, quantity, unit_price, options_unit_total, discount_amount, note) VALUES
(1, 1, 1, 1, 'Cà phê đen đá', 'Size M', 1, 29000, 0, 0, NULL),
(2, 1, 2, 4, 'Cà phê sữa đá', 'Size L', 1, 45000, 0, 0, NULL),
(3, 2, 3, 5, 'Bạc xỉu Sài Gòn', 'Size M', 2, 39000, 0, 0, NULL),
(4, 2, 4, 7, 'Cà phê muối', 'Size M', 1, 42000, 0, 0, NULL),
(5, 3, 4, 7, 'Cà phê muối', 'Size M', 2, 42000, 0, 0, NULL),
(6, 4, 2, 4, 'Cà phê sữa đá', 'Size L', 2, 45000, 0, 0, NULL),
(7, 4, 6, 11, 'Cà phê cốt dừa', 'Size M', 1, 48000, 0, 0, NULL),
(8, 5, 5, 9, 'Cà phê trứng', 'Size M', 2, 49000, 0, 0, NULL),

-- DEMO ONLY: one or more real catalog variants per supplemental order above.
(9, 6, 1, 1, 'Cà phê đen đá', 'Size M', 2, 29000, 0, 0, NULL),
(10, 7, 2, 4, 'Cà phê sữa đá', 'Size L', 2, 45000, 0, 0, NULL),
(11, 8, 3, 5, 'Bạc xỉu Sài Gòn', 'Size M', 1, 39000, 0, 0, NULL),
(12, 9, 4, 7, 'Cà phê muối', 'Size M', 2, 42000, 0, 0, NULL),
(13, 10, 5, 9, 'Cà phê trứng', 'Size M', 1, 49000, 0, 0, NULL),
(14, 11, 6, 10, 'Cà phê cốt dừa', 'Size M', 1, 49000, 0, 0, NULL),
(15, 12, 1, 1, 'Cà phê đen đá', 'Size M', 1, 29000, 0, 0, NULL),
(16, 13, 2, 4, 'Cà phê sữa đá', 'Size L', 1, 45000, 0, 0, NULL),
(17, 14, 3, 5, 'Bạc xỉu Sài Gòn', 'Size M', 2, 39000, 0, 0, NULL),
(18, 15, 4, 7, 'Cà phê muối', 'Size M', 1, 42000, 0, 0, NULL),
(19, 16, 5, 9, 'Cà phê trứng', 'Size M', 2, 49000, 0, 0, NULL),
(20, 17, 6, 10, 'Cà phê cốt dừa', 'Size M', 2, 49000, 0, 0, NULL),
(21, 18, 1, 1, 'Cà phê đen đá', 'Size M', 1, 29000, 0, 0, NULL)
ON DUPLICATE KEY UPDATE quantity=VALUES(quantity);

INSERT INTO Order_Items (id, order_id, product_id, variant_id, product_name, variant_name, quantity, unit_price, options_unit_total, discount_amount, note) VALUES
-- Items for the added 2026-11-06..14 orders. Product and variant IDs match
-- the catalog and the recipes seeded below.
(22, 19, 1, 1, 'Coffee Den Da', 'Size M', 1, 29000, 0, 0, NULL),
(23, 20, 2, 4, 'Coffee Sua Da', 'Size L', 1, 45000, 0, 0, NULL),
(24, 21, 5, 9, 'Coffee Trung', 'Size M', 1, 49000, 0, 0, NULL),
(25, 22, 4, 7, 'Coffee Muoi', 'Size M', 1, 42000, 0, 0, NULL),
(26, 23, 6, 10, 'Coffee Cot Dua', 'Size M', 1, 48000, 0, 0, NULL),
(27, 24, 3, 5, 'Bac Xiu Sai Gon', 'Size M', 1, 39000, 0, 0, NULL),
(28, 25, 1, 1, 'Coffee Den Da', 'Size M', 2, 29000, 0, 0, NULL),
(29, 26, 2, 4, 'Coffee Sua Da', 'Size L', 2, 45000, 0, 0, NULL),
(30, 27, 6, 10, 'Coffee Cot Dua', 'Size M', 1, 48000, 0, 0, NULL)
ON DUPLICATE KEY UPDATE quantity=VALUES(quantity);

-- ----------------------------------------------------------------------------
-- 9. ĐƠN HÀNG DEMO (giả lập) 30/11/2026 - 02/01/2027, tất cả Completed
--    Mỗi chi nhánh > 2.000.000đ/ngày. Giá lấy từ Product_Variants.
-- ----------------------------------------------------------------------------
SET @start_date = DATE '2026-11-30';
SET @end_date   = DATE '2027-01-02';
SET SESSION cte_max_recursion_depth = 2000;
USE smart_cafe_order_db;

-- 9.1 Doanh thu mục tiêu: theo thứ x chi nhánh x ngày lễ x dao động nhỏ
DROP TEMPORARY TABLE IF EXISTS tmp_days;
CREATE TEMPORARY TABLE tmp_days AS
WITH RECURSIVE d(day) AS (
  SELECT @start_date UNION ALL SELECT day + INTERVAL 1 DAY FROM d WHERE day < @end_date
), b(branch_id, factor) AS (
  SELECT 1, 1.15 UNION ALL SELECT 2, 1.08 UNION ALL SELECT 3, 1.00
)
SELECT d.day, b.branch_id,
  -- thứ:        CN       T2       T3       T4       T5       T6       T7
  ELT(DAYOFWEEK(d.day), 3800000, 2300000, 2400000, 2500000, 2600000, 3200000, 4300000)
    * b.factor
    * CASE WHEN d.day IN ('2026-12-24','2026-12-31') THEN 1.30
           WHEN d.day IN ('2026-12-25','2027-01-01') THEN 1.20 ELSE 1 END
    * (0.97 + (CRC32(MD5(CONCAT(d.day,'-',b.branch_id))) % 7) / 100) AS target
FROM d CROSS JOIN b;

-- 9.2 Bảng chọn món (món có công thức nguyên liệu được chọn nhiều hơn)
DROP TEMPORARY TABLE IF EXISTS tmp_pick;
CREATE TEMPORARY TABLE tmp_pick AS
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM s WHERE n < 6),
v AS (
  SELECT v.id AS variant_id, v.product_id, p.name AS product_name, v.variant_name, v.price,
    CASE WHEN v.id IN (1,4,5,7,9,10) THEN 6 ELSE 1 END AS w
  FROM smart_cafe_catalog_db.Product_Variants v
  JOIN smart_cafe_catalog_db.Products p ON p.id = v.product_id
)
SELECT ROW_NUMBER() OVER (ORDER BY variant_id, n) - 1 AS slot,
  variant_id, product_id, product_name, variant_name, price
FROM v JOIN s ON s.n <= v.w;
ALTER TABLE tmp_pick ADD PRIMARY KEY (slot);
SET @slots = (SELECT COUNT(*) FROM tmp_pick);

-- 9.3 Đơn ứng viên và món trong đơn (1-3 dòng, số lượng 1-2)
DROP TEMPORARY TABLE IF EXISTS tmp_lines;
CREATE TEMPORARY TABLE tmp_lines AS
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM s WHERE n < 150),
o AS (
  SELECT day, branch_id, n, CONCAT(day,'-',branch_id,'-',n) AS k FROM tmp_days JOIN s
), l(line) AS (SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3)
SELECT o.day, o.branch_id, o.n, l.line,
  CRC32(MD5(CONCAT('p',o.k,'-',l.line))) % @slots AS slot,
  IF(CRC32(MD5(CONCAT('q',o.k,'-',l.line))) % 100 < 20, 2, 1) AS quantity
FROM o JOIN l ON l.line <= 1 + (CRC32(MD5(CONCAT('c',o.k))) % 100 >= 50)
                             + (CRC32(MD5(CONCAT('c',o.k))) % 100 >= 85);

-- 9.4 Giữ vừa đủ số đơn để đạt mục tiêu trong ngày
DROP TEMPORARY TABLE IF EXISTS tmp_orders;
CREATE TEMPORARY TABLE tmp_orders AS
WITH t AS (
  SELECT l.day, l.branch_id, l.n, SUM(l.quantity * k.price) AS sub
  FROM tmp_lines l JOIN tmp_pick k ON k.slot = l.slot
  GROUP BY l.day, l.branch_id, l.n
), c AS (
  SELECT t.*, SUM(sub) OVER (PARTITION BY day, branch_id ORDER BY n) AS running FROM t
)
SELECT 1000 + ROW_NUMBER() OVER (ORDER BY c.day, c.branch_id, c.n) AS id,
  c.day, c.branch_id, c.n, c.sub,
  TIMESTAMP(c.day)
    + INTERVAL ELT(1 + CRC32(MD5(CONCAT('h',c.day,c.branch_id,c.n))) % 20,
        7,7,8,8,8,9,9,10,11,12,12,13,14,15,16,18,19,19,20,21) HOUR
    + INTERVAL (CRC32(MD5(CONCAT('m',c.day,c.branch_id,c.n))) % 3600) SECOND AS created_at
FROM c JOIN tmp_days d ON d.day = c.day AND d.branch_id = c.branch_id
WHERE c.running - c.sub < d.target;

-- 9.5 Ghi dữ liệu (chạy lại không bị trùng)
START TRANSACTION;
DELETE FROM Order_Items WHERE order_id BETWEEN 1001 AND 99999;
DELETE FROM Orders WHERE id BETWEEN 1001 AND 99999;

INSERT INTO Orders (id, order_code, user_id, created_by, branch_id, table_session_id, order_source, fulfillment_type,
  delivery_name, delivery_phone, delivery_address, delivery_latitude, delivery_longitude,
  sub_total, item_discount_amount, voucher_code, voucher_discount_amount, delivery_fee, vat_amount, final_amount,
  status, payment_status, completed_at, created_at)
SELECT id, CONCAT('ORD-', DATE_FORMAT(day,'%Y%m%d'), '-', id),
  IF(id % 2 = 0, 'usr_cust_001', 'usr_cust_002'),
  ELT(branch_id, 'usr_cashier_001', 'usr_manager_002', 'usr_admin_001'),
  branch_id, NULL, 'POS', 'Pickup', NULL, NULL, NULL, NULL, NULL,
  sub, 0, NULL, 0, 0, FLOOR(sub / 11), sub,
  'Completed', 'Paid', created_at + INTERVAL 10 MINUTE, created_at
FROM tmp_orders;

INSERT INTO Order_Items (id, order_id, product_id, variant_id, product_name, variant_name,
  quantity, unit_price, options_unit_total, discount_amount, note)
SELECT 1000 + ROW_NUMBER() OVER (ORDER BY o.id, l.line), o.id,
  k.product_id, k.variant_id, k.product_name, k.variant_name, l.quantity, k.price, 0, 0, NULL
FROM tmp_orders o
JOIN tmp_lines l ON l.day = o.day AND l.branch_id = o.branch_id AND l.n = o.n
JOIN tmp_pick k ON k.slot = l.slot;
COMMIT;

SET FOREIGN_KEY_CHECKS = 1;

-- ============================================================================
-- HOÀN TẤT NẠP DỮ LIỆU SEED MẪU!
-- ============================================================================