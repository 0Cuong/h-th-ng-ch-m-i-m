# Hướng dẫn thiết lập Supabase Cloud

Tài liệu này áp dụng cho nhánh hardening hiện tại của **0CUONG SCORING SYSTEM**.

## 1. Tạo dự án Supabase

1. Đăng nhập [Supabase Dashboard](https://supabase.com/dashboard) và tạo project.
2. Lưu Project URL và **Publishable key** tại Project Settings → API.
3. Tuyệt đối không đưa Secret key, `service_role` key hoặc database password vào frontend, Git, `VITE_*` hay file `.env.production`.

Repository có `.env.production` chứa URL và Publishable key dùng để build static frontend. Publishable key được thiết kế để công khai trong trình duyệt; nó **không thay thế RLS**. Mọi bảng và RPC vẫn phải giới hạn quyền ở PostgreSQL. Không đưa bất kỳ secret nào vào file này.

## 2. Migrations hiện tại

Nhánh hardening có **15 migrations**. Database mới phải áp dụng tuần tự từ 001 đến 015:

1. `202611300001_initial_schema.sql` — Schema nghiệp vụ, enum, constraints, indexes, profile provisioning và triggers.
2. `202611300002_rpc_and_triggers.sql` — RPC chấm điểm, chuyển trạng thái phiên, hủy phiếu, import legacy và trigger rubric.
3. `202611300003_rls_policies.sql` — RLS theo user/lớp/phiên và Realtime publication.
4. `202611300004_storage.sql` — Private bucket `project-assets` và Storage policies.
5. `202611300005_production_hardening_enum.sql` — Enum trạng thái `VOIDED`; cần commit riêng trước migration 006.
6. `202611300006_production_hardening.sql` — Hardening RPC, state machine, quyền profile, settings, import, Storage và EXECUTE grants.
7. `202611300007_production_integrity_guards.sql` — Phiên DRAFT-only, gate rubric 100 điểm, lịch sử idempotency/revision, concurrency locks và integrity guards.
8. `202611300008_rls_recursion_fix.sql` — Tách membership predicate khỏi quyền quản lý session để tránh gọi ngược RLS của `scoring_sessions`.
9. `202611300009_ballot_expected_evaluator.sql` — RPC submit yêu cầu expected evaluator ID phải khớp `auth.uid()`, ngăn queue của tài khoản này chạy bằng tài khoản khác.
10. `202611300010_rls_policy_recursion_guards.sql` — Helper đọc phạm vi session/publication có `SECURITY DEFINER`, search path cố định và `row_security = off`; thay các policy truy vấn chéo gây đệ quy.
11. `202611300011_qualify_pgcrypto_digest.sql` — Gọi `extensions.digest` tường minh trong submit RPC, giữ nguyên search path chặt.
12. `202611300012_authoritative_scoring_capability.sql` — Thêm RPC boolean phản ánh chính xác quyền gửi phiếu ở cấp session; UI không còn tự suy đoán quyền từ danh sách member một phần.
13. `202611300013_realtime_session_members.sql` — Đưa thay đổi phân công thành viên phiên vào Realtime publication để cập nhật lại quyền chấm khi membership thay đổi.
14. `202611300014_private_authorization_helpers.sql` — Chuyển các helper `SECURITY DEFINER` khỏi schema API `public` sang schema `private`, giữ tên wrapper `SECURITY INVOKER` cho policy và client compatibility; schema `private` không được expose qua PostgREST.
15. `202611300015_attachment_scope_guard.sql` — Trigger kiểm tra `class_id`, `session_id`, `group_id` của attachment thuộc cùng một lớp và Storage path bắt đầu bằng đúng class/group folder.

**Không sửa hoặc chạy lặp thủ công các migration đã được ghi nhận trong `supabase_migrations.schema_migrations`.** Khi project đã có migrations 001–007, đối chiếu migration history và chỉ áp dụng các migration 008–015 còn thiếu bằng Supabase CLI. Không chạy lại migrations đã ghi nhận.

### Luồng an toàn đề xuất

1. Tạo một Supabase test project riêng; không dùng production để thử migration.
2. Backup database trước mỗi đợt schema change.
3. Liên kết CLI với test project và chạy `supabase db push --remote --yes` sau khi đối chiếu migration history và xác nhận đúng Project Ref. CLI v3 mặc định thao tác database local nếu không có `--remote`.
4. Chạy kiểm thử RLS/integrity và kiểm tra các vai trò Super Admin, Admin, Teacher, Judge, Group Member, Viewer, Disabled.
5. Chỉ sau khi test project sạch và project có dữ liệu đều đạt mới lên kế hoạch áp dụng production.

CI hiện dựng Supabase local sạch, áp dụng migrations và chạy `supabase/tests/rls_verification.sql` bằng `psql` trong một transaction có `ON_ERROR_STOP=1`. Workflow cũng kiểm tra seed hai lần, số lượng dữ liệu mẫu và cross-class attachment integrity; luôn đối chiếu run mới nhất trên PR trước khi rollout. Điều này là bằng chứng cho database local dùng trong CI, không chứng minh migration đã được áp dụng vào Supabase project thật của bạn.

## 3. Khởi tạo Super Admin đầu tiên

1. Đăng ký một tài khoản qua giao diện `/register` (hoặc tạo user trong Authentication → Users).
2. Mở `supabase/bootstrap_super_admin.sql`, thay email mục tiêu và chạy một lần bằng tài khoản database có quyền quản trị.
3. Đăng nhập lại và kiểm tra hồ sơ Super Admin đang hoạt động.

Không cấp vai trò Super Admin bằng metadata gửi từ client.

## 4. Nạp dữ liệu mẫu (tùy chọn)

Sau khi đã có ít nhất một profile hoạt động, chạy `supabase/seed.sql`. Seed tạo lớp mẫu 12A17, 5 nhóm STEAM, phiên mẫu và rubric 100 điểm.

Seed đã được thiết kế theo hướng idempotent. Workflow CI đang bổ sung kiểm tra chạy seed hai lần và xác minh số lượng class/group/session/rubric/settings/member/template không tăng trùng; không coi việc seed chạy một lần là đủ.

Không chạy seed mẫu vào database production chứa lớp hoặc phiên có cùng ID nếu chưa kiểm tra dữ liệu hiện có.

## 5. Cấu hình frontend

Frontend dùng các biến:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_BASE_PATH=/
```

- Cloudflare Pages: base path `/`.
- GitHub Pages: base path `/h-th-ng-ch-m-i-m/` (workflow đặt khi build).
- Không dùng `service_role` hoặc database password trong frontend.
- Nếu Supabase chưa cấu hình, chỉ dùng Sandbox cục bộ; không coi Sandbox là dữ liệu Cloud.

Sau khi deploy, mở **Trạng thái hệ thống** (`#/status`) và kiểm tra kết nối Cloud, Auth, Realtime, IndexedDB và queue.

## 6. Triển khai

### GitHub Pages

Trong repository Settings → Pages, chọn **GitHub Actions** làm Build and deployment source. Workflow chỉ deploy khi push vào `main`; pull request chỉ chạy kiểm thử. Nếu gặp HTTP 404 ở bước deploy, hãy bật Pages và kiểm tra quyền Pages của repository.

### Cloudflare Pages

Kết nối repository trong Cloudflare Pages, đặt build command `npm run build`, output directory `dist`, Node.js 22 và base path `/`. Thiết lập URL và Publishable key bằng environment variables của Pages nếu không dùng cấu hình production env đã được kiểm duyệt trong repository. Xác minh URL deployment thật, không chỉ dựa trên build CI.

## 7. Backup, rollback và vận hành

- Backup Supabase trước migration có thay đổi schema hoặc dữ liệu.
- Thử restore backup vào project thử nghiệm; không chỉ xác nhận có file backup.
- Giữ migration history, audit logs và ballot revision history.
- Không xóa audit/revision history để giải phóng dung lượng nếu chưa có retention policy được phê duyệt.
- Khi có lỗi migration, dừng rollout và khôi phục từ backup/forward-fix có kiểm soát; không tự sửa schema production bằng SQL ad-hoc.
