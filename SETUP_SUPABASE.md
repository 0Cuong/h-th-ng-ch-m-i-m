# Hướng dẫn Thiết lập Supabase Cloud

Tài liệu này hướng dẫn cấu hình backend Supabase Free Tier cho **CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12**.

## 1. Tạo dự án Supabase

1. Đăng nhập [Supabase Dashboard](https://supabase.com/dashboard) và tạo một Project mới.
2. Lưu lại **Project URL** (`https://xxxx.supabase.co`) và **Publishable / Anon Key** trong **Project Settings → API**.
3. **Không bao giờ** sử dụng `service_role` key trong mã frontend hoặc biến môi trường `VITE_*`.

## 2. Chạy SQL Migrations theo đúng thứ tự

Mở **SQL Editor** trên Supabase Dashboard (hoặc dùng Supabase CLI `supabase db push`) và chạy tuần tự 4 tệp trong `supabase/migrations/`:

1. `supabase/migrations/202611300001_initial_schema.sql` — Tạo 14 bảng, enum, constraint, unique `idempotency_key` và trigger tạo hồ sơ mặc định (`VIEWER`).
2. `supabase/migrations/202611300002_rpc_and_triggers.sql` — Tạo trigger chống leo thang đặc quyền, khóa sửa Rubric khi khác `DRAFT`, và 4 RPC nguyên tử (`submit_ballot_tx`, `transition_session_status`, `delete_ballot_tx`, `import_legacy_ballots_tx`).
3. `supabase/migrations/202611300003_rls_policies.sql` — Bật Row Level Security trên toàn bộ 14 bảng, thiết lập policy `SELECT/INSERT/UPDATE/DELETE` và kích hoạt `supabase_realtime`.
4. `supabase/migrations/202611300004_storage.sql` — Tạo private bucket `project-assets` (giới hạn 10MB, danh sách MIME an toàn) và policy theo lớp học.

## 3. Khởi tạo Super Admin đầu tiên

1. Đăng ký một tài khoản qua giao diện `/register` (hoặc tạo user trong **Authentication → Users**).
2. Mở `supabase/bootstrap_super_admin.sql`, thay email của bạn vào biến mục tiêu và chạy trong SQL Editor để nâng cấp tài khoản đầu tiên lên `SUPER_ADMIN`.

## 4. Nạp dữ liệu mẫu Lớp 12A17 (tùy chọn)

Sau khi có tài khoản Super Admin, chạy `supabase/seed.sql` để tạo sẵn Lớp 12A17 — THPT Lương Văn Can, 5 nhóm STEAM, phiên mẫu và bộ tiêu chí Rubric 100 điểm.

## 5. Cấu hình biến môi trường Frontend

Tạo `.env` (cục bộ) hoặc đặt Secrets trên GitHub/Cloudflare:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
VITE_BASE_PATH=/
```

Sau khi chạy xong, mở trang **Trạng thái hệ thống** (`#/status`) và nhấn **Kiểm tra kết nối Cloud** để xác minh độ trễ PostgreSQL và Realtime.
