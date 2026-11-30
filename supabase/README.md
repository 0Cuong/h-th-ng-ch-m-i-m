# Supabase Database Migrations & Verification

## Thứ tự áp dụng (Migrations)

Chạy tuần tự các file trong `supabase/migrations/` qua Supabase CLI (`supabase db push`) hoặc dán lần lượt vào **Supabase Dashboard → SQL Editor**:

1. `202611300001_initial_schema.sql` — Tạo enum, 14 bảng dữ liệu, ràng buộc khóa ngoại/unique/check, index và trigger tự động tạo `profiles`.
2. `202611300002_rpc_and_triggers.sql` — Tạo trigger chống leo thang đặc quyền, khóa rubric sau khi phiên mở, validate điểm và RPC an toàn (`submit_ballot_tx`, `transition_session_status`, `delete_ballot_tx`, `import_legacy_ballots_tx`).
3. `202611300003_rls_policies.sql` — Bật RLS cho tất cả bảng, tạo policy phân tách theo `SELECT/INSERT/UPDATE/DELETE` và bật Realtime publication.
4. `202611300004_storage.sql` — Tạo bucket private `project-assets` (tối đa 10MB, giới hạn MIME type) và policy truy cập theo lớp.

## Khởi tạo Super Admin & Seed Data

1. Đăng ký tài khoản đầu tiên qua màn hình Register hoặc tạo user trong **Authentication → Users**.
2. Chạy `supabase/bootstrap_super_admin.sql` (thay email của bạn) để nâng quyền `SUPER_ADMIN`.
3. Chạy `supabase/seed.sql` để tạo Lớp 12A17, 05 nhóm STEAM, phiên chấm đầu tiên, Rubric 100 điểm và bộ mẫu nhận xét chuẩn.
4. Chạy `supabase/tests/rls_verification.sql` để kiểm tra RLS và tính bất biến của `audit_logs`.
