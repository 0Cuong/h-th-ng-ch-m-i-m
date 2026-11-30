# Hướng dẫn thiết lập Supabase Cloud

Tài liệu này áp dụng cho **0CUONG SCORING SYSTEM** và project Supabase Cloud đã liên kết cho trường THPT Lương Văn Cang.

## 1. Project Supabase đang liên kết

| Thuộc tính | Giá trị |
|---|---|
| Project name | `he thong cham diem luong van can` |
| Project Ref | `uiygresfbjlrytrhkcgi` |
| Region | Singapore (`ap-southeast-1`) |
| Project URL | `https://uiygresfbjlrytrhkcgi.supabase.co` |
| Trạng thái lúc xác minh | `ACTIVE_HEALTHY` |
| Migration đã áp dụng | 001–016 |

Project Ref và URL được dùng để cấu hình frontend và CLI. **Không commit access token, database password, Secret key hoặc `service_role` key.**

## 2. Frontend đã được cấu hình

Nhánh `hardening/production-readiness` có file `.env.production` với:

- `VITE_SUPABASE_URL`: URL project bên trên.
- `VITE_SUPABASE_PUBLISHABLE_KEY`: Publishable key của đúng project.
- Base path được đặt theo target build trong GitHub Actions.

Publishable key được thiết kế để xuất hiện trong trình duyệt. Nó không phải quyền quản trị và không thay thế Row Level Security (RLS). Không đưa Secret key, `service_role` key, database password hoặc Supabase access token vào `VITE_*`, `.env.production`, Git hay bundle frontend.

**Trạng thái:** cấu hình frontend trên nhánh hardening đã trỏ đến project này. `main` chưa nhận thay đổi vì PR #1 vẫn là draft; website production chưa được xác nhận deploy.

## 3. Migration history hiện tại

Tất cả 16 migration dưới đây đã được áp dụng vào project Supabase thật và được đối chiếu bằng `supabase_migrations.schema_migrations`. Tên file trong Git đã được đồng bộ theo version cloud để tránh CLI hiểu nhầm migration đã chạy là pending.

| # | File migration | Nội dung |
|---:|---|---|
| 001 | `202611300001_initial_schema.sql` | Schema nghiệp vụ, enum, constraints, indexes, profile provisioning và triggers |
| 002 | `202611300002_rpc_and_triggers.sql` | RPC chấm điểm, chuyển trạng thái phiên, hủy phiếu, import legacy và trigger rubric |
| 003 | `202611300003_rls_policies.sql` | RLS theo user/lớp/phiên và Realtime publication |
| 004 | `202611300004_storage.sql` | Private bucket `project-assets` và Storage policies |
| 005 | `202611300005_production_hardening_enum.sql` | Enum trạng thái `VOIDED` |
| 006 | `202611300006_production_hardening.sql` | Hardening RPC, state machine, profile, settings, import, Storage và EXECUTE grants |
| 007 | `20261130163429_production_integrity_guards.sql` | Phiên DRAFT-only, rubric 100 điểm, idempotency/revision history, khóa đồng thời và integrity guards |
| 008 | `20261130163839_rls_recursion_fix.sql` | Tách membership predicate khỏi quyền quản lý session để tránh RLS recursion |
| 009 | `20261130164007_ballot_expected_evaluator.sql` | Submit RPC bắt buộc expected evaluator phải khớp `auth.uid()` |
| 010 | `20261130164012_rls_policy_recursion_guards.sql` | Helper kiểm tra visibility/publication với search path và row-security cố định |
| 011 | `20261130164019_qualify_pgcrypto_digest.sql` | Gọi `extensions.digest` tường minh trong submit RPC |
| 012 | `20261130164026_authoritative_scoring_capability.sql` | RPC server-side quyết định quyền gửi phiếu |
| 013 | `20261130164032_realtime_session_members.sql` | Realtime theo dõi thay đổi phân công thành viên phiên |
| 014 | `20261130164038_private_authorization_helpers.sql` | Chuyển helper SECURITY DEFINER sang schema `private`; wrapper public là SECURITY INVOKER |
| 015 | `20261130164045_attachment_scope_guard.sql` | Kiểm tra class/session/group và Storage path của attachment |
| 016 | `20261130164052_disabled_account_destructive_guards.sql` | Chặn xóa lớp/tệp và thao tác Storage phá hủy từ tài khoản disabled |

### Quy tắc quan trọng khi triển khai tiếp

- **Không chạy lại thủ công** migrations 001–016 trên project này.
- Không đổi tên hoặc chỉnh nội dung một migration đã ghi nhận ở cloud.
- Mỗi thay đổi schema mới phải là migration số tiếp theo, được test trên Supabase local và project thử nghiệm trước khi lên production.
- Trước khi push, luôn đối chiếu `supabase migration list` với migration history của project và xác nhận đúng Project Ref `uiygresfbjlrytrhkcgi`.
- Không reset production database để “sửa migration”. Dùng migration forward-only có kiểm tra và backup.

## 4. Bằng chứng xác minh hiện tại

Cloud database đã được truy vấn sau khi áp dụng migration 016:

- Có đủ hai bảng nội bộ `ballot_idempotency_keys` và `ballot_revision_history`.
- RLS đang bật trên tất cả 16 bảng public.
- `submit_ballot_tx` public 5 tham số không còn được authenticated gọi trực tiếp; wrapper 6 tham số có expected evaluator được cấp quyền.
- Hai bảng lịch sử không thể SELECT trực tiếp bởi role authenticated.
- Helper authorization tồn tại trong schema `private`, wrapper tương ứng ở schema `public`.
- Chưa có user hoặc dữ liệu nghiệp vụ: `auth.users = 0`, `profiles = 0`, `classes = 0`, `scoring_sessions = 0`, `ballots = 0`.

CI GitHub Actions cũng đã dựng Supabase local sạch, áp dụng 001–016, chạy seed hai lượt, RLS/integrity regression và concurrency regression. CI local là bằng chứng kiểm thử migration; nó không thay thế việc thử signup/login trên website thật.

## 5. Khởi tạo Super Admin đầu tiên

Project cloud hiện chưa có tài khoản. Quy trình an toàn:

1. Deploy frontend đã cấu hình Supabase.
2. Đăng ký tài khoản đầu tiên tại `/register`.
3. Xác minh user xuất hiện trong **Supabase Dashboard → Authentication → Users** và profile được tạo với trạng thái active, vai trò mặc định.
4. Mở `supabase/bootstrap_super_admin.sql`, thay email bằng email chính xác của tài khoản vừa đăng ký và chạy một lần bằng tài khoản database có quyền quản trị.
5. Đăng xuất/đăng nhập lại và xác minh tài khoản có `SUPER_ADMIN`.

Không cấp Super Admin bằng user metadata gửi từ client. Không tự chọn một email bất kỳ làm Super Admin.

## 6. Nạp dữ liệu mẫu (tùy chọn)

Sau khi đã có ít nhất một profile active và Super Admin:

- `supabase/seed.sql` tạo lớp mẫu 12A17, 5 nhóm STEAM, phiên mẫu và rubric 100 điểm.
- Seed idempotent và CI kiểm tra chạy hai lượt trên database local.
- Project Cloud hiện chưa chạy seed; không chạy tự động để tránh tạo dữ liệu demo ngoài ý muốn.
- Không seed nếu người dùng muốn tạo lớp thật từ giao diện hoặc đã có lớp trùng ID.

## 7. Cấu hình hosting và Auth redirect

### GitHub Pages

- Repository Settings → Pages → chọn **GitHub Actions**.
- Workflow build base path `/h-th-ng-ch-m-i-m/`.
- Workflow chỉ deploy khi push lên `main`; pull request chỉ chạy kiểm thử.
- Baseline từng trả HTTP 404 do Pages chưa bật/cấu hình. Cần xác minh một deployment URL thành công trước khi dùng chính thức.

### Cloudflare Pages

- Build command: `npm run build`
- Output directory: `dist`
- Node.js: 22
- Base path: `/`
- URL và Publishable key có thể lấy từ cấu hình production đã được kiểm tra; không thêm secret vào frontend.

Sau khi có domain cuối cùng, cấu hình **Supabase Authentication → URL Configuration**:
- Site URL là domain production thực tế.
- Redirect URLs bao gồm domain production và các callback path cần thiết của ứng dụng.
- Không đặt wildcard quá rộng nếu không cần.

### Kiểm thử kết nối

Sau khi deploy, mở **Trạng thái hệ thống** (`#/status`) và kiểm tra Cloud/PostgreSQL, Auth, Realtime, IndexedDB và queue. Thử đăng ký/đăng nhập bằng tài khoản test trước khi mời người dùng thật.

## 8. Backup và vận hành

- Backup Supabase trước migration có thay đổi schema hoặc dữ liệu.
- Diễn tập restore trên project thử nghiệm, đối chiếu cả data lẫn migration history.
- Giữ audit logs, idempotency history và ballot revision history theo retention policy đã duyệt.
- Không xóa lịch sử chấm để giải phóng dung lượng một cách thủ công.
- Khi migration lỗi, dừng rollout, lưu log và dùng backup/forward-fix có kiểm soát.
