# Kiến trúc Bảo mật & Kiểm soát Truy cập (SECURITY)

## 1. Nguyên tắc Không Lộ Bí Mật
- Frontend chỉ sử dụng `VITE_SUPABASE_URL` và `VITE_SUPABASE_PUBLISHABLE_KEY` (khóa công khai được thiết kế để chạy trên trình duyệt kết hợp RLS).
- Tuyệt đối không đưa `service_role`, database password hoặc khóa AI trả phí vào mã nguồn client.

## 2. Row Level Security (RLS) & Chống Leo Thang Đặc Quyền
- Toàn bộ 14 bảng trong `supabase/migrations/202611300001_initial_schema.sql` đều bật `ENABLE ROW LEVEL SECURITY`.
- Tài khoản tự đăng ký qua `handle_new_user()` luôn được gán vai trò thấp nhất là `VIEWER`.
- Trigger `prevent_profile_privilege_escalation()` ngăn người dùng tự sửa `system_role` hoặc `is_active` của chính mình ngay cả khi gọi trực tiếp REST API.

## 3. Tính Toàn vẹn Dữ liệu Chấm điểm (Server-Side RPC)
- Việc gửi phiếu đi qua hàm PostgreSQL `submit_ballot_tx(...)` với `SECURITY DEFINER`:
  - Kiểm tra phiên đang ở trạng thái `OPEN`.
  - Kiểm tra người chấm là thành viên hợp lệ và `is_active = true`.
  - Kiểm tra quy tắc chống tự chấm nhóm mình (`group_id != target_group_id` khi `self_scoring_enabled = false`).
  - Xác thực điểm từng tiêu chí nằm trong `[0, max_score]` và đúng `scoring_increment`.
  - Tự tính lại `total_score` phía PostgreSQL (bỏ qua mọi tổng điểm do client gửi lên).
  - Chống gửi trùng lặp bằng khóa `idempotency_key` duy nhất và ràng buộc `(session_id, evaluator_id, target_group_id)`.
- Không thể chỉnh sửa tiêu chí Rubric khi phiên không ở trạng thái `DRAFT` (`guard_rubric_immutability()`).

## 4. Storage Bảo mật
- Bucket `project-assets` là **private** (`public = false`), giới hạn tệp tối đa `10MB`, chỉ nhận MIME hợp lệ (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`, `docx`, `pptx`, `txt`) và truy cập tải xuống qua Signed URL ngắn hạn (`120s`).
- Người dùng bị vô hiệu hóa (`is_active = false`) bị chặn tại cả RLS và tầng Auth client.
