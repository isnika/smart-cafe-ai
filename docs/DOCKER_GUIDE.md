# Hướng Dẫn Build & Vận Hành Docker Toàn Diện (Smart Café AI)

Tài liệu hướng dẫn build Docker cho các microservice sử dụng TiDB Cloud, RabbitMQ, Eureka và API Gateway.

---

## 1. Kiến Trúc & Chiến Lược Tối Ưu Hóa Docker

Hệ thống bao gồm **10 Spring Boot Microservices**, **TiDB Cloud**, và **RabbitMQ 3.13**.

### 1.1 Tối ưu hóa kích thước Image (Base Image siêu nhẹ)
- **Base Image:** `eclipse-temurin:17-jre-alpine` (chỉ chứa JRE tối giản trên nền tAlpine Linux, dung lượng mỗi image chỉ ~**140MB**, thay vì > **550MB** nếu dùng JDK thông thường).
- **Security:** Chạy dưới quyền user phi đặc quyền (`spring:spring`), tuân thủ chuẩn bảo mật container production.

### 1.2 Tối ưu hóa Tốc độ Build (Spring Boot Layered JAR)
Áp dụng cơ chế **Layertools** trích xuất 4 tầng độc lập của Spring Boot JAR:
1. `dependencies/` (Thư viện bên thứ ba - rất ít khi thay đổi $\rightarrow$ Docker Cache tái sử dụng 100%).
2. `spring-boot-loader/` (Trình nạp khởi động $\rightarrow$ Tái sử dụng cache).
3. `snapshot-dependencies/` (Thư viện nội bộ).
4. `application/` (Chỉ chứa code nghiệp vụ `.class` $\rightarrow$ Chỉ vài trăm KB!).

> Khi sửa code ở một service, thời gian build lại Docker Image chỉ mất **1 - 2 giây** vì Docker không cần tải lại bất kỳ dependency nào!

### 1.3 Tối ưu hóa RAM / Bộ nhớ JVM (Tránh nghẽn tài nguyên)
Nếu 10 microservices chạy mặc định với JVM Heap tự do, hệ thống sẽ ngốn từ 8GB - 12GB RAM. Trong [`backend/docker-compose.yml`](../backend/docker-compose.yml), từng container đã được cấu hình chặt chẽ:
- **Eureka Server & API Gateway:** `-Xms64m -Xmx192m` / `-Xms128m -Xmx256m` (Netty & Discovery rất nhẹ).
- **Core Microservices:** `-Xms128m -Xmx384m` (Bộ nhớ heap tối đa 384MB).
- **Docker Memory Limit:** Giới hạn cgroup tối đa 512MB/service.
- **Tổng dung lượng RAM cần thiết:** Khoảng **3.5GB - 4.5GB** cho 10 microservice, RabbitMQ và Mailpit.

---

## 2. Bảng Danh Mục Services & Cổng Mạng (Ports)

| Tên Container | Vai trò | Cổng Host | Endpoint Kiểm Tra |
| :--- | :--- | :--- | :--- |
| `smartcafe-rabbitmq` | RabbitMQ + Management UI | `5672`, `15672` | `http://localhost:15672` |
| `smartcafe-mailpit` | Mock SMTP & Web UI | `1025`, `8025` | `http://localhost:8025` |
| `smartcafe-discovery-server` | Eureka Service Discovery | `8761` | `http://localhost:8761` |
| `smartcafe-api-gateway` | API Gateway (Reverse Proxy) | `8080` | `http://localhost:8080/actuator/health` |
| `smartcafe-identity-service` | Xác thực & Phân quyền JWT | `8081` | `http://localhost:8081/actuator/health` |
| `smartcafe-catalog-service` | Menu & Danh mục món | `8082` | `http://localhost:8082/actuator/health` |
| `smartcafe-store-service` | Chi nhánh, Bàn ăn, Nhân sự | `8083` | `http://localhost:8083/actuator/health` |
| `smartcafe-order-service` | Giỏ hàng, Đặt món | `8084` | `http://localhost:8084/actuator/health` |
| `smartcafe-payment-service` | Tiền mặt, VNPay, MoMo, VAT | `8085` | `http://localhost:8085/actuator/health` |
| `smartcafe-inventory-service` | Kho nguyên liệu, Xuất nhập | `8086` | `http://localhost:8086/actuator/health` |
| `smartcafe-engagement-service`| Điểm thưởng, Voucher, Đánh giá | `8087` | `http://localhost:8087/actuator/health` |
| `smartcafe-intelligence-service` | Trợ lý AI & Khuyến nghị | `8088` | `http://localhost:8088/actuator/health` |

---

## 3. Quy Trình Build & Khởi Chạy (Step-by-Step)

### Cách 1: Sử dụng Script tự động (Khuyên dùng - Nhanh nhất)

Chạy trong thư mục `smart-cafe-ai/backend`:

Tạo `backend/.env` từ `backend/.env.example` và điền `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD` của TiDB Cloud trước khi dùng script hoặc chạy Compose.

#### Trên Windows (PowerShell):
```powershell
cd backend
.\build-docker.ps1
```

#### Trên Linux / macOS / Git Bash:
```bash
cd backend
chmod +x build-docker.sh
./build-docker.sh
```

---

### Cách 2: Thực hiện thủ công qua lệnh

#### Bước 1: Đảm bảo Docker Desktop đang bật
Kiểm tra bằng lệnh:
```bash
docker info
```

#### Bước 2: Đóng gói toàn bộ 10 microservices qua Maven (Chỉ ~1 phút)
Thay vì để Docker tải hàng chục GB thư viện 10 lần riêng lẻ, ta build chung qua Maven Wrapper với Local Cache:
```bash
cd backend
./mvnw clean package -DskipTests
```

#### Bước 3: Build các Docker Image siêu nhẹ với Layer Caching (Chỉ ~10 - 20 giây)
Tiếp tục chạy trong thư mục `smart-cafe-ai/backend`:
```bash
docker compose build
```

#### Bước 4: Khởi chạy toàn bộ hệ thống
```bash
docker compose up -d
```

> [!TIP]
> Các dịch vụ kết nối trực tiếp đến TiDB Cloud khi khởi động.

---

## 4. Các Lệnh Quản Trị Hệ Thống Thường Dùng

Chạy các lệnh bên dưới trong thư mục `smart-cafe-ai/backend`.

### 1. Xem trạng thái các container:
```bash
docker compose ps
```

### 2. Xem log tập trung hoặc từng service:
```bash
# Xem log toàn bộ hệ thống
docker compose logs -f

# Xem log riêng một service (ví dụ: payment-service)
docker compose logs -f payment-service
```

### 3. Khởi động lại hoặc rebuild 1 service khi sửa code:
Ví dụ bạn vừa sửa code trong `payment-service`:
```bash
./mvnw package -pl payment-service -DskipTests
docker compose build payment-service
docker compose up -d --no-deps payment-service
```
*(Chỉ mất ~3 giây để service mới cập nhật mà không ảnh hưởng các service khác!)*

### 4. Dừng toàn bộ hệ thống:
```bash
# Dừng các container và giữ dữ liệu
docker compose down

# Dừng và xóa volume dữ liệu RabbitMQ
docker compose down -v
```

---

## 5. Dữ Liệu Khởi Tạo (Database Initialization)

Chuẩn bị tám schema trên cùng cụm TiDB Cloud. Chỉ nạp dữ liệu mẫu vào cơ sở dữ liệu demo mới. [Hướng dẫn cập nhật schema TiDB Cloud](../backend/README.md#tidb-cloud)
