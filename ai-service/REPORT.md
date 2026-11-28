# Smart Cafe AI – báo cáo triển khai

## Trạng thái cuối

- Đã recreate AI container và intelligence-service bằng Docker Compose.
- Không pull, push hoặc commit Git.
- Không chèn recipe giả vào database.
- Recommendation gọi API thật trả HTTP 200 và 5 món từ catalog/order snapshot live.
- AI readiness trả HTTP 200; khi thiếu sentence_transformers, chat dùng lexical/BM25 retrieval.
- Forecasting vẫn HTTP 503 ở lần kiểm tra cuối; theo yêu cầu đã dừng xử lý phần này.

## Nguyên nhân đã xác định

Recommendation lỗi do timestamp backend có timezone nhưng preprocessing tạo timestamp naive, gây `TypeError: Invalid comparison between dtype=datetime64[ns] and Timestamp`. Đã chuẩn hóa `last_purchase` về UTC-aware.

AI container ban đầu lỗi `ModuleNotFoundError: No module named sentence_transformers`; đã thêm fallback lexical/BM25 trong `src/app/chat/rag.py`.

Trong Docker, localhost không trỏ tới catalog. Đã đổi catalog internal URL sang `http://catalog-service:8082` và bổ sung URL order/inventory.

## Kết quả API thật

| Request | Kết quả |
|---|---|
| `GET http://127.0.0.1:8000/health` | HTTP 200 |
| `GET http://127.0.0.1:8000/ready` | HTTP 200, knowledge_chunks=205 |
| `POST http://127.0.0.1:8000/api/recommendation` mode trending, top_k 5, branch 1 | HTTP 200, 5 món live |
| `GET http://127.0.0.1:8088/api/ai/recommendation/snapshot?branch_id=1` | HTTP 200 |
| `POST http://127.0.0.1:8000/api/forecasting` start_date 2026-11-29, days 7, branch 1 | HTTP 503 |
| `GET http://127.0.0.1:8088/api/ai/forecasting/snapshot?branch_id=1` | Lần cuối HTTP 503, CHAT_SERVICE_ERROR |
| Inventory internal snapshot | HTTP 200, 12 ingredients, `recipes=[]` |

## Recipe live

Inventory-service có entity/repository/controller cho Recipes nhưng snapshot thật đang trả `recipes=[]`. Recipe mock dùng product_id và định lượng không đủ căn cứ map an toàn sang variant_id và ingredient live. Không tự insert dữ liệu mock vào DB.

## File đã sửa

- `ai-service/src/app/chat/rag.py` – fallback embedding dependency.
- `ai-service/src/app/recommendation/preprocessing/preprocessing.py` – chuẩn hóa timestamp UTC.
- `ai-service/src/app/recommendation/service/recommendation_service.py` – chuẩn hóa timestamp recency/trending.
- `ai-service/src/app/forecasting/repository.py` – không chặn snapshot chỉ vì recipes rỗng.
- `backend/intelligence-service/src/main/java/com/smart_cafe_ai/intelligence_service/service/DataProviderService.java` – recipe không chặn revenue/product snapshot.
- `backend/.env.example` – URL nội bộ Docker cho catalog, order, inventory.

## Docker và push

Đã chạy build và `--force-recreate` cho AI và intelligence-service. Hai container đã quan sát ở trạng thái healthy; volume MySQL được giữ nguyên.

`git diff --check` không báo lỗi. Có thể push về mặt Git; diff chỉ chạm 6 file nghiệp vụ/config và không đổi endpoint frontend, JWT hoặc Authorization forwarding.

Không nên ghi release note rằng Forecasting đã hoàn tất: live Forecasting vẫn 503 và chưa có recipe chuẩn. Recommendation đã đạt smoke test thật.

## Việc còn lại

- Xác định upstream gây 503 cho forecasting snapshot.
- Bổ sung recipe theo variant_id và ingredient live từ nguồn nghiệp vụ được xác nhận.
