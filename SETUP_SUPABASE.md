# Hướng dẫn Thiết lập Supabase Cloud

Tài liệu này hướng dẫn cấu hình backend Supabase Free Tier cho **CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12**.

## 1. Tạo dự án Supabase

1. Đăng nhập [Supabase Dashboard](https://supabase.com/dashboard) và tạo một Project mới.
2. Lưu lại **Project URL** (`https://xxxx.supabase.co`) và **Publishable / Anon Key** trong **Project Settings → API**.
3. **Không bao giờ** sử dụng `service_role` key trong mã frontend hoặc biến môi trường `VITE_*`.

## 2. Đồng bộ SQL Migrations theo đúng thứ tự

Repository hiện có **7 migrations**. Nếu tạo database mới, chạy lần lượt từ 001 đến 007. Nếu project đã ghi nhận 001–006, chỉ áp dụng migration mới còn thiếu; không chạy lại SQL của các migration đã áp dụng.

1. `202611300001_initial_schema.sql` — Tạo schema nghiệp vụ, enum, constraint, indexes và trigger tạo hồ sơ mặc định (`VIEWER`).
2. `202611300002_rpc_and_triggers.sql` — Tạo RPC chấm điểm, đổi trạng thái phiên, hủy phiếu và import dữ liệu cũ; thêm trigger bảo vệ Rubric.
3. `202611300003_rls_policies.sql` — Bật Row Level Security và thiết lập quyền truy cập theo user/lớp/phiên; cấu hình Realtime.
4. `202611300004_storage.sql` — Tạo private bucket `project-assets` và policy Storage theo lớp.
5. `202611300005_production_hardening_enum.sql` — Bổ sung enum trạng thái `VOIDED`; phải chạy riêng trước migration 006 để PostgreSQL commit enum mới.
6. `202611300006_production_hardening.sql` — Hardening RPC, lifecycle phiên, profile, session settings, import legacy, Storage và quyền EXECUTE.
7. `202611300007_production_integrity_guards.sql` — Bảo vệ tạo phiên DRAFT, rubric đủ 100 điểm, lưu lịch sử idempotency/revision, khóa đồng thời, phạm vi profile và tạo lớp nguyên tử.

**Khuyến nghị:** dùng Supabase CLI để quản lý migration history. CI của repository dựng Supabase local sạch, áp dụng cả 7 migrations và chạy `supabase/tests/rls_verification.sql`. Không dùng SQL Editor để chạy lặp lại một migration đã được ghi nhận.

## 3. Khởi tạo Super Admin đầu tiên

1. Đăng ký một tài khoản qua giao diện `/register` (hoặc tạo user trong **Authentication → Users**).
2. Mở `supabase/bootstrap_super_admin.sql`, thay email của bạn vào biến mục tiêu và chạy trong SQL Editor để nâng cấp tài khoản đầu tiên lên `SUPER_ADMIN`.

## 4. Nạp dữ liệu mẫu Lớp 12A17 (tùy chọn)

Sau khi có tài khoản Super Admin, chạy `supabase/seed.sql` để tạo sẵn Lớp 12A17 — THPT Lương Văn Can, 5 nhóm STEAM, phiên mẫu và bộ tiêu chí Rubric 100 điểm.

## 5. Cấu hình biến môi trường Frontend

Tạo `.env` cục bộ bằng cách sao chép `.env.example`, sau đó đặt:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_BASE_PATH=/
```

Repo đã có `.env.production` chứa Project URL và Publishable Key công khai dùng để build bản static production. Publishable Key được thiết kế để xuất hiện trong frontend; **không bao giờ** đưa Secret key hoặc `service_role` key vào biến `VITE_*`, source code hay bundle. Quyền truy cập dữ liệu phải được bảo vệ bằng RLS.

- Cloudflare Pages dùng base path `/`.
- GitHub Pages dùng base path `/h-th-ng-ch-m-i-m/` (workflow đã tự đặt khi build).

Sau khi deploy, mở trang **Trạng thái hệ thống** (`#/status`) và nhấn **Kiểm tra kết nối Cloud** để xác minh PostgreSQL và Realtime.
