# PRODUCTION AUDIT — 0CUONG SCORING SYSTEM

**Ngày rà soát:** 2026-11-30  
**Repository:** https://github.com/0Cuong/h-th-ng-ch-m-i-m  
**Nhánh:** `hardening/production-readiness`  
**PR:** https://github.com/0Cuong/h-th-ng-ch-m-i-m/pull/1 (DRAFT, chưa merge)  
**Project Supabase:** `he thong cham diem luong van can`  
**Project Ref:** `uiygresfbjlrytrhkcgi`  
**Trạng thái:** CLOUD SCHEMA ĐÃ KẾT NỐI 001–016 — CHƯA SẴN SÀNG VẬN HÀNH PRODUCTION

---

## 1. Kết luận điều hành

Lần audit ban đầu xác định project còn rủi ro ở RLS/RPC, vòng đời phiên, idempotency, offline queue, concurrency và CI chưa kiểm thử database thật. Nhánh hardening đã xử lý phần lớn các vấn đề ở source và bổ sung test PostgreSQL/Supabase local.

**Kết nối Supabase Cloud đã thực hiện:**
- Xác nhận đúng project `he thong cham diem luong van can`, region `ap-southeast-1`, trạng thái `ACTIVE_HEALTHY`.
- Frontend trên nhánh hardening có `.env.production` với URL và Publishable key đúng project; không có `service_role`, Secret key, access token hoặc database password.
- Áp dụng thành công toàn bộ migration 001–016 vào project Cloud.
- Đối chiếu migration history của Cloud với các version đã ghi nhận.
- Kiểm tra SQL sau migration: bảng lịch sử ballot/idempotency, RPC submit có expected evaluator, capability RPC, helper private và trigger attachment đều tồn tại.
- Xác nhận role `authenticated` không thể SELECT hai bảng lịch sử nội bộ và không thể gọi RPC submit cũ 5 tham số.
- Dữ liệu nghiệp vụ vẫn trống; không có tài khoản nào và chưa chạy seed.

**CI gần nhất đã kiểm chứng migrations 001–016 trên Supabase local sạch:**  
[Workflow run 46463916405](https://github.com/0Cuong/h-th-ng-ch-m-i-m/actions/runs/46463916405), commit `ffb8df444b1329402495b62d0d258931d185553d`.
- Frontend job: PASS — dependency audit, TypeScript, ESLint, unit tests, Cloudflare build và GitHub Pages build.
- Database job: PASS — start Supabase, apply migrations 001–016, seed hai lần, RLS/integrity suite và concurrency regression.
- Pages deploy: SKIPPED do đây là pull request; đúng thiết kế.

Sau run trên, migration file names được đổi để khớp version do Cloud ghi nhận; tài liệu và seed header cũng vừa được cập nhật. Cần CI của head mới nhất xác nhận lại các thay đổi đồng bộ tên/tài liệu trước khi merge. Không lấy run cũ để khẳng định commit mới nhất đã xanh.

**Đánh giá kỹ thuật định tính:**
- Source hardening + database regression: khoảng **9/10**.
- Kết nối schema Supabase Cloud: **đã hoàn tất 001–016**.
- Production operation readiness: **chưa đạt 10/10**.
- Quyết định: **NO-GO cho dữ liệu chấm chính thức** cho đến khi hoàn tất tài khoản quản trị, deployment thật, browser E2E và diễn tập backup/restore.

Điểm là ước lượng theo bằng chứng hiện có, không phải chứng nhận bảo mật, kiểm thử xâm nhập độc lập hay SLA.

---

## 2. Trạng thái Supabase Cloud sau migration 016

Project:
- Name: `he thong cham diem luong van can`
- Ref: `uiygresfbjlrytrhkcgi`
- URL: `https://uiygresfbjlrytrhkcgi.supabase.co`
- Region: Singapore (`ap-southeast-1`)

Migration history được xác nhận có đủ:
- `202611300001` đến `202611300006`
- `20261130163429` — production integrity guards
- `20261130163839` — RLS recursion fix
- `20261130164007` — ballot expected evaluator
- `20261130164012` — RLS policy recursion guards
- `20261130164019` — qualify pgcrypto digest
- `20261130164026` — authoritative scoring capability
- `20261130164032` — Realtime session members
- `20261130164038` — private authorization helpers
- `20261130164045` — attachment scope guard
- `20261130164052` — disabled account destructive guards

SQL verification sau migration 016:
- `ballot_idempotency_keys` và `ballot_revision_history` tồn tại.
- RLS bật trên toàn bộ bảng public; có 16 bảng public.
- `submit_ballot_tx(uuid,uuid,jsonb,text,text,uuid)` tồn tại và được authenticated gọi.
- RPC submit 5 tham số cũ không còn được authenticated gọi.
- `can_submit_session_ballot(uuid)` tồn tại.
- `private.guard_attachment_scope()`, `private.is_active_user()` và public invoker wrapper tồn tại.
- Authenticated không thể đọc trực tiếp bảng revision history hoặc idempotency history.

**Số lượng dữ liệu tại thời điểm kiểm tra:**
| Dữ liệu | Số lượng |
|---|---:|
| Auth users | 0 |
| Profiles | 0 |
| Classes | 0 |
| Scoring sessions | 0 |
| Ballots | 0 |

Không có dữ liệu nghiệp vụ cũ bị ghi đè; project còn trống. Migration không tự tạo user, không seed lớp và không tự cấp Super Admin.

---

## 3. Các cải tiến đã hoàn thành trên nhánh hardening

### Database, RPC và integrity
- Phiên chấm authenticated chỉ được tạo ở DRAFT.
- Chỉ mở/công bố khi settings tồn tại và tổng rubric đúng 100.
- Lịch sử idempotency key tách khỏi ballot hiện tại.
- Snapshot giữ điểm từng tiêu chí, note và payload của revision trước.
- Advisory locks tuần tự hóa request trùng key và request cùng evaluator/session/group.
- Submit/void dùng thứ tự khóa session → ballot.
- Group/session/ballot/attachment được kiểm tra cùng phạm vi lớp.
- Tạo lớp và owner membership chuyển sang RPC transaction.
- Submit RPC so khớp expected evaluator với `auth.uid()`.
- State machine, void audit và disabled-account guards được tăng cường.

### RLS, authorization và function security
- Sửa recursion giữa policy session/member.
- Sửa helper visibility và public-results checks để giảm truy vấn policy vòng lặp.
- Helper SECURITY DEFINER nội bộ chuyển sang schema `private`; public wrapper là SECURITY INVOKER.
- RPC capability xác định ở database người dùng có quyền gửi phiếu hay không.
- Realtime theo dõi thay đổi session membership.
- Các bảng lịch sử nội bộ RLS bật, không có policy đọc cho client và đã revoke SELECT.

### Auth, offline queue và frontend
- Auth phân biệt lỗi profile, account disabled và session expired.
- Không reuse profile/role cũ khi chuyển tài khoản.
- Pending submission lưu owner identity và stable idempotency key.
- Queue recovery có cross-tab lease qua Web Locks/IndexedDB; fail closed nếu không lấy được khóa.
- Retry có backoff và giới hạn đối với lỗi retryable.
- Lỗi lưu/xóa draft cục bộ không bị nhầm thành submit cloud thất bại.
- Hai build target Cloudflare và GitHub Pages đều được CI kiểm tra.

### CI
- Dependency audit có allowlist cụ thể cho hai upstream Workbox advisories đã xem xét; không cho High/Critical hoặc advisory chưa phân loại.
- TypeScript, ESLint, unit tests và build hai base path.
- Supabase local sạch, migrations 001–016.
- Seed hai lần và xác minh không tạo duplicate.
- RLS/integrity regression.
- Concurrency regression dùng nhiều kết nối độc lập.

---

## 4. Security Advisor — các cảnh báo còn lại

Sau khi áp dụng 016, Supabase Advisor vẫn ghi nhận:

1. **8 cảnh báo hiệu năng `auth_rls_initplan`** trên policies của attachments, ballot_scores, ballots, classes, profiles và scoring_sessions. Đây là tối ưu query plan; nên bọc lời gọi auth phù hợp bằng `(select auth.uid())` / `(select auth.<function>())` hoặc helper tương ứng rồi đo lại query plan.
2. **10 cảnh báo `authenticated_security_definer_function_executable`** cho các RPC nghiệp vụ có quyền authenticated như create class/session, submit, transition, import và update. Đây không tự động chứng minh lỗ hổng: các RPC này được thiết kế để client đã đăng nhập gọi, nhưng bắt buộc phải giữ guard server-side, input validation, pinned search_path, class/session scope và test quyền theo role.
3. **2 INFO `rls_enabled_no_policy`** cho `ballot_idempotency_keys` và `ballot_revision_history`. Đây là thiết kế fail-closed có chủ đích: không tạo policy cho client, revoke quyền SELECT, chỉ trigger/RPC nội bộ thao tác. Không thêm policy đọc chỉ để xóa cảnh báo.

Cần rà soát các RPC SECURITY DEFINER theo allowlist và chạy authorization tests cho từng role; không “fix” cảnh báo bằng cách mở quyền bảng hoặc bỏ guard.

---

## 5. Blockers còn lại

### P0 — Trước khi có người dùng thật
- **Chưa có Auth user/Super Admin.** Cần đăng ký tài khoản đầu tiên, sau đó bootstrap đúng email đó thành SUPER_ADMIN. Không đoán email và không cấp quyền qua client metadata.
- **Chưa có production deployment URL được xác minh.** GitHub Pages baseline từng trả HTTP 404 do Pages chưa bật. PR hiện chỉ test, deploy step skip đúng thiết kế. Cloudflare Pages project/domain chưa được xác minh.
- **Chưa thử luồng đăng ký/đăng nhập thật** và callback redirect URL cho domain cuối cùng.

### P1 — Trước khi chấm điểm thật
- Browser E2E: admin setup → phân công judge → submit → realtime → logout/account switch → offline/reconnect → export.
- Supabase Auth redirect URL và Site URL cần cấu hình theo hosting domain cuối cùng.
- Backup + restore rehearsal trên test project.
- Upload/download/delete Storage thật; kiểm tra object path và metadata cùng lớp, cùng group/session.
- Theo dõi Supabase Advisor sau tối ưu 8 RLS initplan warnings.
- Security review độc lập cho 10 callable SECURITY DEFINER RPCs và các role tương ứng.

### P2 — Vận hành lâu dài
- Storage orphan reconciliation.
- Version/commit SHA trong System Status.
- PWA update/hard refresh qua nhiều phiên bản.
- Runbook xử lý sự cố, backup retention, rollback/forward-fix.
- Giám sát latency, RPC failures, Realtime reconnect và queue backlog mà không ghi PII/score payload thừa.

---

## 6. Trạng thái deployment

| Hạng mục | Trạng thái |
|---|---|
| Supabase Cloud project | <span>ACTIVE_HEALTHY</span> |
| Migrations Cloud 001–016 | PASS — đã áp dụng |
| RLS enabled | PASS trên 16 bảng public |
| CI frontend | PASS trên commit đã xác minh |
| CI Supabase local / seed / RLS / concurrency | PASS trên commit đã xác minh |
| Frontend production env trên nhánh hardening | Có URL + Publishable key đúng project |
| PR #1 | DRAFT — chưa merge |
| GitHub Pages live | Chưa xác minh; baseline từng HTTP 404 |
| Cloudflare Pages live | Chưa xác minh |
| Auth user / Super Admin | Chưa tạo |
| Seed demo trên Cloud | Chưa chạy |
| Backup/restore rehearsal | Chưa thực hiện |

---

## 7. Acceptance gates để đạt 10/10

- [x] Kết nối đúng Supabase Cloud project.
- [x] Migration history Cloud 001–016 đầy đủ.
- [x] SQL xác minh các bảng/RPC/guards chính.
- [x] RLS bật trên toàn bộ bảng public.
- [x] Frontend branch có URL + Publishable key; không chứa secret.
- [x] CI frontend, migrations local, seed twice, RLS và concurrency regression PASS ở commit đã xác minh.
- [ ] CI xanh lại trên head mới nhất sau khi đồng bộ tên migration.
- [ ] Đăng ký user đầu tiên, bootstrap Super Admin và test login thật.
- [ ] Chọn/bật GitHub Pages hoặc Cloudflare Pages và kiểm tra URL production thật.
- [ ] Supabase Site URL/Redirect URLs khớp domain production.
- [ ] Browser E2E hai tài khoản/browser contexts.
- [ ] Upload/download/delete Storage E2E.
- [ ] Backup + restore rehearsal.
- [ ] Rà soát Security Advisor warnings và ghi nhận chấp nhận rủi ro.
- [ ] Production runbook/rollback được duyệt.

**Kết luận:** backend schema Supabase đã kết nối và áp migrations 001–016; source hardening có CI regression mạnh. Tuy nhiên hệ thống chưa có user/Super Admin và chưa có deployment URL thật. **Chưa đạt 10/10, chưa bật GO cho dữ liệu chấm chính thức.** PR #1 tiếp tục để draft cho tới khi hoàn tất các gate còn mở.
