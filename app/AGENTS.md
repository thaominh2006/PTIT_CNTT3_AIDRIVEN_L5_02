# Quy ước dự án

## Quy ước chung

- Giao diện đồng nhất, đẹp và dễ dùng.
- Dữ liệu phải an toàn, không làm mất thông tin quan trọng.
- API viết theo chuẩn REST, xử lý lỗi đầy đủ.
- Code sạch, dễ bảo trì.

## Quy tắc nghiệp vụ hủy lịch đặt phòng

Các quy tắc dưới đây là bắt buộc và có thể kiểm chứng cho cơ sở dữ liệu (`server/db.js`), API (`server/index.js`) và giao diện (`src/MyBookings.jsx`, `src/BookingForm.jsx`).

### 1. Lưu trữ dữ liệu (Data Persistence & Soft Delete)

- **Không xóa vật lý bản ghi**: Khi hủy một lịch đặt phòng, hệ thống **TUYỆT ĐỐI KHÔNG** chạy lệnh `DELETE FROM bookings` hoặc xóa hàng khỏi bảng `bookings`.
- **Cập nhật trường `cancelled_at`**:
  - Bảng `bookings` phải có cột `cancelled_at TEXT` (mặc định là `NULL` đối với lịch đang hiệu lực).
  - Nếu cơ sở dữ liệu hiện có (`server/data.db`) chưa có cột `cancelled_at`, quá trình khởi tạo ở `server/db.js` phải bổ sung cột này an toàn (migration) mà không làm mất dữ liệu đang tồn tại.
  - Khi hủy lịch thành công, cập nhật `cancelled_at` bằng dấu thời gian (timestamp) tại thời điểm hủy theo chuẩn ISO-8601 (ví dụ: `2026-12-11T08:45:00.000Z`, dùng `new Date().toISOString()`).
- **Bảo toàn dữ liệu gốc**:
  - Toàn bộ thông tin ban đầu của lịch bị hủy (`id`, `room_id`, `owner`, `title`, `date`, `start_time`, `end_time`) phải được giữ nguyên, không bị sửa đổi hoặc ghi đè.
  - Nếu gọi hủy lại một lịch đã có `cancelled_at IS NOT NULL`, giá trị `cancelled_at` ban đầu phải được giữ nguyên.

### 2. API hủy lịch đặt phòng (`PATCH /api/bookings/:id/cancel`)

- **Endpoint và method bắt buộc**:
  - Sử dụng chính xác endpoint `PATCH /api/bookings/:id/cancel` ở cả backend (`server/index.js`) và frontend (`src/MyBookings.jsx`).
  - Không dùng `DELETE /api/bookings/:id` để hủy hoặc xóa vật lý bản ghi; nếu có yêu cầu `DELETE /api/bookings/:id`, backend phải từ chối (trả về HTTP `404` hoặc `405` dạng JSON) và không được xóa hay sửa bản ghi trong CSDL.
- **Định dạng phản hồi**: Mọi phản hồi từ API sử dụng `Content-Type: application/json; charset=utf-8`.
- **Hành vi khi hủy thành công (`200 OK`)**:
  - Điều kiện: `:id` là số nguyên dương hợp lệ, tồn tại trong `bookings` và đang hiệu lực (`cancelled_at IS NULL`).
  - Hành động: Cập nhật `cancelled_at` thành timestamp ISO-8601 hiện tại; giữ nguyên các cột khác.
  - Phản hồi: HTTP `200` với JSON body:
    ```json
    {
      "ok": true,
      "id": 1,
      "cancelledAt": "2026-12-11T08:45:00.000Z"
    }
    ```
- **Hành vi xử lý lỗi**:
  - **`:id` không hợp lệ (`400 Bad Request`)**: Khi `:id` không phải số nguyên dương (ví dụ: `abc`, `0`, `-1`), trả về HTTP `400` với JSON `{"error": "Thông tin chưa hợp lệ"}` và không thay đổi dữ liệu.
  - **Không tìm thấy (`404 Not Found`)**: Khi `:id` là số nguyên dương hợp lệ nhưng không tồn tại trong `bookings`, trả về HTTP `404` với JSON `{"error": "Không tìm thấy"}`.
  - **Đã hủy trước đó (`409 Conflict`)**: Khi bản ghi tồn tại nhưng `cancelled_at IS NOT NULL`, trả về HTTP `409` với JSON `{"error": "Lịch đặt phòng đã được hủy trước đó"}` và giữ nguyên `cancelled_at` cũ.
  - **Lỗi hệ thống / CSDL (`500 Internal Server Error`)**: Khi xảy ra lỗi ngoại lệ ngoài ý muốn, trả về HTTP `500` với JSON `{"error": "Không thể hủy lịch đặt phòng"}` và không làm sập tiến trình server.

### 3. Danh sách lịch đặt phòng (Booking List)

- **Ẩn lịch đã hủy**:
  - Endpoint `GET /api/bookings` (cả có và không có tham số `?owner=...`) phải lọc điều kiện `b.cancelled_at IS NULL`.
  - Bản ghi có `cancelled_at IS NOT NULL` **không được xuất hiện** trong JSON phản hồi của `GET /api/bookings` và trên màn hình `Lịch của tôi` (`src/MyBookings.jsx`), kể cả sau khi tải lại trang.
- **Giữ hiển thị lịch đang hiệu lực**:
  - Tất cả bản ghi có `cancelled_at IS NULL` phải tiếp tục hiển thị đầy đủ trong API và trên giao diện, sắp xếp theo `date ASC, start_time ASC`.
  - Khi người dùng xác nhận hủy một lịch trên UI (`Hủy lịch` -> `Chắc chắn hủy`), chỉ lịch đó biến mất khỏi danh sách; các lịch đang hiệu lực khác vẫn hiển thị bình thường.

### 4. Khả dụng khung giờ và chống trùng lịch (Availability & Conflict Detection)

- **Giải phóng khung giờ của lịch đã hủy**:
  - Khung giờ thuộc lịch đã hủy (`cancelled_at IS NOT NULL`) phải trở nên khả dụng cho lượt đặt mới.
  - Khi gọi `POST /api/bookings` cho cùng `roomId`, `date` và khung giờ trùng hoàn toàn hoặc giao nhau với lịch đã hủy, yêu cầu phải thành công (`201 Created`, JSON `{"ok": true}`), tạo một bản ghi mới với `cancelled_at = NULL`, và giữ nguyên bản ghi đã hủy trước đó trong CSDL.
- **Chặn trùng lịch với đặt phòng đang hiệu lực**:
  - Truy vấn kiểm tra trùng lịch trong `POST /api/bookings` chỉ xét các bản ghi đang hiệu lực (`cancelled_at IS NULL`):
    `room_id = ? AND date = ? AND start_time < ? AND end_time > ? AND cancelled_at IS NULL`.
  - Nếu trùng/giao thời gian với ít nhất một lịch đang hiệu lực trên cùng `room_id` và `date`, `POST /api/bookings` phải từ chối với HTTP `409` và JSON `{"error": "Phòng đã có người đặt trong giờ này"}`.
  - Khung giờ liền kề không giao nhau (ví dụ: lịch hiệu lực `09:00`–`10:00`, đặt mới `10:00`–`11:00`) không bị tính là trùng và phải được phép đặt (`201 Created`).

## Tiêu chí nghiệm thu và kiểm thử (Verification)

### Tiêu chí nghiệm thu (Acceptance Criteria)

- **AC-1 (Lưu trữ dữ liệu)**: Hủy lịch không làm giảm số dòng trong bảng `bookings`; bản ghi bị hủy có `cancelled_at` là timestamp ISO-8601 khác `NULL` và giữ nguyên `id`, `room_id`, `owner`, `title`, `date`, `start_time`, `end_time`.
- **AC-2 (API hủy lịch)**: `PATCH /api/bookings/:id/cancel` trả về `200` khi hủy lịch đang hiệu lực; trả về `400` khi `:id` không hợp lệ; trả về `404` khi `:id` không tồn tại; trả về `409` khi hủy lại lịch đã hủy và không ghi đè `cancelled_at`. `DELETE /api/bookings/:id` không xóa dữ liệu.
- **AC-3 (Danh sách lịch)**: `GET /api/bookings` và `GET /api/bookings?owner=<owner>` chỉ trả về các lịch có `cancelled_at IS NULL`. Màn hình `Lịch của tôi` không hiển thị lịch đã hủy (kể cả sau reload) và vẫn hiển thị đầy đủ các lịch đang hiệu lực.
- **AC-4 (Khả dụng khung giờ)**: Sau khi hủy lịch, `POST /api/bookings` đặt lại đúng khung giờ đó hoặc khung giờ giao nhau thành công với `201` (UI `Đặt phòng` báo `"Đã đặt phòng"`). Đặt trùng khung giờ với lịch đang hiệu lực vẫn trả về `409` (`"Phòng đã có người đặt trong giờ này"`).

### Các ca kiểm thử (Test Cases)

Giả sử API chạy tại `http://localhost:5191` (`npm run server`) và frontend chạy tại `http://localhost:5190` (`npm run dev`).

- **TC-01 — Hủy lịch thành công và bảo toàn bản ghi**:
  1. Tạo lịch kiểm thử qua `POST /api/bookings` (`roomId: 1`, `owner: "Nam"`, `title: "Test Cancel"`, `date: "2026-12-20"`, `startTime: "09:00"`, `endTime: "10:00"`) -> kỳ vọng HTTP `201`.
  2. Lấy `<id>` vừa tạo từ `GET /api/bookings?owner=Nam`.
  3. Gọi `PATCH /api/bookings/<id>/cancel` -> kỳ vọng HTTP `200`, JSON chứa `"ok": true`, `"id": <id>`, `"cancelledAt"` khác rỗng.
  4. Kiểm tra trong CSDL: dòng `<id>` vẫn tồn tại, toàn bộ thông tin gốc giữ nguyên, `cancelled_at` khác `NULL`.

- **TC-02 — Hủy lại lịch đã hủy (`409 Conflict`)**:
  1. Gọi lại `PATCH /api/bookings/<id>/cancel` cho `<id>` vừa hủy ở TC-01.
  2. Kỳ vọng HTTP `409` với JSON `{"error": "Lịch đặt phòng đã được hủy trước đó"}`.
  3. Kiểm tra trong CSDL: `cancelled_at` của `<id>` giữ nguyên như lần hủy đầu tiên.

- **TC-03 — Hủy lịch không tồn tại (`404 Not Found`)**:
  1. Gọi `PATCH /api/bookings/999999/cancel`.
  2. Kỳ vọng HTTP `404` với JSON `{"error": "Không tìm thấy"}`.

- **TC-04 — ID không hợp lệ (`400 Bad Request`)**:
  1. Gọi `PATCH /api/bookings/abc/cancel` và `PATCH /api/bookings/0/cancel`.
  2. Kỳ vọng HTTP `400` với JSON `{"error": "Thông tin chưa hợp lệ"}`.

- **TC-05 — Danh sách lịch ẩn bản ghi đã hủy và giữ bản ghi hiệu lực**:
  1. Đảm bảo có ít nhất một lịch đang hiệu lực khác (ví dụ: tạo lịch `2026-12-20`, `11:00`–`12:00` cho `"Nam"`).
  2. Gọi `GET /api/bookings` và `GET /api/bookings?owner=Nam` -> lịch `<id>` đã hủy ở TC-01 không xuất hiện; lịch đang hiệu lực vẫn có mặt.
  3. Mở `Lịch của tôi` trên trình duyệt, hủy một lịch đang hiệu lực qua UI (`Hủy lịch` -> `Chắc chắn hủy`), sau đó tải lại trang -> request gửi đi phải là `PATCH /api/bookings/:id/cancel`, lịch đã hủy biến mất và không quay lại sau reload, các lịch hiệu lực khác vẫn hiển thị.

- **TC-06 — Đặt lại khung giờ của lịch đã hủy (`201 Created`)**:
  1. Gọi `POST /api/bookings` với `roomId: 1`, `owner: "Nam"`, `title: "Rebooked Slot"`, `date: "2026-12-20"`, `startTime: "09:00"`, `endTime: "10:00"`.
  2. Kỳ vọng HTTP `201` với `{"ok": true}`.
  3. Kiểm tra trong CSDL: tồn tại cả bản ghi mới (`cancelled_at = NULL`) lẫn bản ghi cũ đã hủy ở TC-01 (`cancelled_at IS NOT NULL`).

- **TC-07 — Chặn trùng lịch đang hiệu lực và cho phép giờ liền kề**:
  1. Gọi `POST /api/bookings` với `roomId: 1`, `date: "2026-12-20"`, `startTime: "09:30"`, `endTime: "10:30"` (giao với lịch hiệu lực mới tạo ở TC-06) -> kỳ vọng HTTP `409` với `{"error": "Phòng đã có người đặt trong giờ này"}`.
  2. Gọi `POST /api/bookings` với `roomId: 1`, `date: "2026-12-20"`, `startTime: "10:00"`, `endTime: "11:00"` (liền kề, không giao nhau) -> kỳ vọng HTTP `201`.

- **TC-08 — Không cho phép xóa vật lý qua `DELETE`**:
  1. Gọi `DELETE /api/bookings/<activeId>` với một lịch đang hiệu lực.
  2. Kỳ vọng trả về HTTP `404` hoặc `405` (dạng JSON lỗi) và bản ghi `<activeId>` vẫn tồn tại nguyên vẹn trong bảng `bookings` với `cancelled_at = NULL`.

### Bước xác minh cơ sở dữ liệu (Database Verification)

Sau khi thực hiện các ca kiểm thử hủy lịch, kiểm tra trực tiếp bảng `bookings` trong `server/data.db` để xác nhận các bản ghi đã hủy vẫn được lưu giữ:

1. Chạy lệnh kiểm tra có sẵn tại thư mục `app`:
   ```powershell
   npm run show:bookings
   ```
   *(Chạy `node server/show-bookings.js`, thực thi `SELECT * FROM bookings ORDER BY id`.)*
2. Hoặc truy vấn trực tiếp qua `server/db.js` để đối chiếu rõ cột `cancelled_at` và các cột gốc:
   ```powershell
   node --input-type=module -e "import {db} from './server/db.js'; console.table(db.prepare('SELECT id, room_id, owner, title, date, start_time, end_time, cancelled_at FROM bookings ORDER BY id').all());"
   ```
3. Điều kiện đạt:
   - Các bản ghi đã hủy vẫn xuất hiện trong kết quả truy vấn với đầy đủ `id`, `room_id`, `owner`, `title`, `date`, `start_time`, `end_time` như trước khi hủy.
   - Cột `cancelled_at` của bản ghi đã hủy là chuỗi timestamp ISO-8601 khác `null`; cột `cancelled_at` của các bản ghi đang hiệu lực là `null`.
