# Trừ kho khi bắt đầu pha chế

Order phát `order.preparing` trong cùng transaction với chuyển trạng thái sang `Preparing`. Inventory nhận sự kiện qua `smart-cafe.order`, queue `inventory.order.preparing.v1`. Order và Inventory đều khai báo queue bền vững để tránh mất sự kiện khi Inventory đang dừng. Queue nhận `order.#` để các sự kiện cũ hơn không bị kẹt vì thiếu route; Inventory chỉ xử lý `order.preparing` và xác nhận các sự kiện khác.

Inventory cộng định lượng công thức và điều chỉnh của các option theo số lượng option, nhân số lượng ly và gộp theo nguyên liệu. Khóa tồn kho theo thứ tự ID, trừ và ghi `Auto_Deduct` trong transaction cùng với marker `order.preparing:<order_id>` duy nhất. Delivery lặp hoặc sự kiện mới cho cùng đơn không trừ lại. Đơn hủy không tự hoàn tồn. Hệ thống không truy hồi đơn cũ.

Nếu payload không hợp lệ, thiếu công thức/tồn hoặc không đủ tồn, toàn bộ transaction rollback và message được gửi vào `inventory.order.preparing.v1.dlq`. Theo dõi DLQ, kiểm tra nguyên nhân và đối soát thực tế trước khi phát lại đúng message và routing key `order.preparing` đến `smart-cafe.order`. Công thức được đọc khi xử lý, vì vậy phải kiểm tra công thức và tồn thực tế trước khi replay. Khi broker hoặc Inventory không sẵn sàng, Order và Inventory đồng bộ bất đồng bộ: Order có thể đã sang Preparing dù việc trừ thất bại. Đây chưa phải cơ chế giữ tồn hoặc xác nhận đồng bộ, không ngăn oversell khi đặt đồng thời.

Dữ liệu trong `database/inventory-*-sample.sql` là mẫu tham khảo, không phải định lượng đã xác nhận. Các file nguyên liệu và công thức dành cho catalog mẫu trong database Inventory trống; kiểm tra ID/tên/đơn vị và sao lưu trước khi chạy. Chúng không tạo số lượng tồn. Nhập tồn thực tế cho từng chi nhánh, kiểm tra lại định lượng và topping trước khi vận hành. Không chạy lại script nguyên liệu trên database đã có dữ liệu.

Đối với MySQL Docker đã kiểm tra ngày 29/11/2026: menu gồm 50 món và 88 biến thể đã được thêm 214 dòng công thức mẫu và 21 điều chỉnh tùy chọn theo `database/inventory-docker-sample.sql`. Đã bổ sung 41 nguyên liệu còn thiếu và không thay đổi 12 dòng tồn ban đầu. Các nguyên liệu chưa có tồn cần được nhập kho trước khi sử dụng; định lượng cần được quản lý xác nhận.

MySQL Docker được ánh xạ ra `localhost:3307`; các `.env` service chạy trực tiếp trên máy dùng cổng này để đọc cùng database, còn service bên trong Docker dùng hostname `mysql:3306`. Không chạy đồng thời bản local và Docker cùng cổng HTTP. Khởi động lại Order/Inventory sau khi build; cấu hình cùng RabbitMQ host và virtual host. Không tự phát lại đơn cũ khi chưa đối soát.

Trước khi xác định đúng Docker, database MySQL riêng trên `localhost:3306` đã được thêm 8 nguyên liệu, 14 dòng công thức và 4 điều chỉnh cho catalog khác gồm 7 biến thể. Đây là database riêng, không ảnh hưởng tồn kho Docker. Các script `inventory-ingredients-sample.sql`, `inventory-recipe-sample.sql` và `inventory-option-sample.sql` chỉ dành cho catalog đó.
