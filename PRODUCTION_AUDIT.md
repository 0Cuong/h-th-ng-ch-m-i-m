# PRODUCTION AUDIT — CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12

**Ngày kiểm toán ban đầu:** 2026-11-30  
**Phạm vi:** Toàn bộ mã nguồn Frontend React/TypeScript, Supabase SQL Migrations (`0001..0004`), Seed/Bootstrap, Offline Queue/IndexedDB, PWA Workbox, Auth State Machine, Realtime, Storage và CI/CD.  
**Ghi chú Git / Môi trường:** Thư mục làm việc `/app/applet` không chứa `.git` metadata nên không thể tự tạo nhánh `hardening/production-readiness` hay `git push` trực tiếp lên GitHub; danh sách lệnh git để người sở hữu tạo nhánh và áp dụng thay đổi được đính kèm trong `PRODUCTION_HARDENING_REPORT.md`. Môi trường cũng không có biến Supabase live (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`), `psql` hay `supabase` CLI nên các kiểm thử SQL live trên Supabase Cloud phải do chủ sở hữu chạy sau khi push migration.

---

## Tổng quan mức độ nghiêm trọng

- **P0 (Nghiêm trọng — Chặn Deploy):** 9 phát hiện
- **P1 (Cao — Phải sửa trước Production):** 12 phát hiện
- **P2 (Trung bình — Ổn định & Vận hành):** 7 phát hiện
- **P3 (Thấp / Cải tiến chất lượng):** 3 phát hiện

---

## P0 — Lỗi nghiêm trọng (Critical Blockers)

### P0-01: `package-lock.json` lệch với `package.json` (`npm ci` thất bại)
- **Tệp / Dòng:** `package.json:47`, `package-lock.json`
- **Nguyên nhân gốc:** `@types/node@^26.6.11` và `undici-types@8.9.0` có trong `package.json` nhưng thiếu trong `package-lock.json`.
- **Tác động:** GitHub Actions (`npm ci`) và build CI sạch thất bại ngay bước cài đặt dependency.
- **Cách sửa:** Chạy `npm install --package-lock-only` và xác minh bằng `npm ci --dry-run`.
- **Trạng thái:** FIXED & VERIFIED (`npm ci --dry-run` pass exit code 0).

### P0-02: `supabase/seed.sql` lỗi khi chạy do xung đột trigger `guard_rubric_immutability()` và duplicate `NULL` ở `comment_templates`
- **Tệp / Dòng:** `supabase/seed.sql:6-36, 90-148`, `supabase/migrations/202611300001_initial_schema.sql:260`
- **Nguyên nhân gốc:** `seed.sql` chèn `scoring_sessions` với `status = 'OPEN'` trước khi chèn `rubric_criteria`, kích hoạt `guard_rubric_immutability()` ném exception `VALIDATION_ERROR`. Ngoài ra, `unique (session_id, tier)` trong PostgreSQL không coi `NULL = NULL` khi `session_id IS NULL`, khiến `on conflict (session_id, tier) do nothing` có thể chèn trùng template toàn cục nếu chạy seed lại. Chủ sở hữu chọn cũng không lọc `is_active = true`.
- **Tác động:** Khởi tạo cơ sở dữ liệu mẫu bằng `seed.sql` thất bại hoàn toàn hoặc trùng dữ liệu template.
- **Cách sửa:** Tạo partial unique index `uq_comment_templates_global_tier ON public.comment_templates(tier) WHERE session_id IS NULL`; sửa `seed.sql` để chèn session ở `DRAFT`, cấu hình settings/members/rubric, kiểm tra tổng tiêu chí, rồi chuyển sang `OPEN`, và dùng `on conflict (tier) where session_id is null do nothing`.
- **Trạng thái:** OPEN (Cần sửa trong migration `0005` + `seed.sql` — xác minh live Supabase sau khi deploy).

### P0-03: `import_legacy_ballots_tx` thiếu kiểm tra phạm vi lớp, thiếu `is_active`, thiếu khóa trạng thái và tự động cắt (clamp) điểm sai
- **Tệp / Dòng:** `supabase/migrations/202611300002_rpc_and_triggers.sql:495-565`
- **Nguyên nhân gốc:** Kiểm tra `v_profile.system_role not in ('SUPER_ADMIN', 'ADMIN', 'TEACHER')` theo vai trò toàn cục thay vì `can_manage_class(v_session.class_id)` và bỏ qua `v_profile.is_active`. Cho phép import vào phiên đã `OPEN`/`LOCKED`/`PUBLISHED`/`ARCHIVED`, tự cắt điểm âm/vượt max thay vì báo lỗi từng dòng, và bỏ qua bước nhảy `scoring_increment`.
- **Tác động:** Giáo viên/Admin lớp khác có thể bơm dữ liệu vào phiên lớp này; tài khoản bị khóa vẫn gọi được RPC; dữ liệu điểm sai bị biến dạng âm thầm.
- **Cách sửa:** Bắt buộc `is_active = true`, kiểm tra `is_super_admin() OR can_manage_class(v_session.class_id)`, chỉ cho phép import khi `status = 'DRAFT'`, validate chặt từng phần tử JSON (khoảng `[0, max_score]`, bội số `scoring_increment`, không silent clamp) và trả về thống kê lỗi chi tiết.
- **Trạng thái:** OPEN

### P0-04: `submit_ballot_tx` rò rỉ dữ liệu qua `idempotency_key`, thiếu row lock `FOR SHARE`, và bẫy `FOUND`
- **Tệp / Dòng:** `supabase/migrations/202611300002_rpc_and_triggers.sql:172-223`
- **Nguyên nhân gốc:**
  1. Kiểm tra `select * into v_existing from public.ballots where idempotency_key = v_idem` và trả về ngay *trước khi* kiểm tra `evaluator_id = v_uid`, `session_id = p_session_id`, `target_group_id = p_target_group_id` và hash payload -> người dùng khác đoán/trùng key sẽ đọc trộm phiếu hoặc nhận kết quả sai phiên.
  2. Đọc `scoring_sessions` không có row lock (`FOR SHARE`), cho phép race condition giữa `submit_ballot_tx` và `transition_session_status(..., 'LOCKED')` dùng `FOR UPDATE`.
  3. Dùng biến ngầm `FOUND` sau chuỗi `if ... elsif exists (...)` dễ sai lệch trạng thái thành viên.
  4. Không kiểm tra `scoring_increment` trong vòng lặp tính tổng điểm hoặc phát hiện khóa tiêu chí lạ/giá trị không phải số hợp lệ.
- **Tác động:** Rò rỉ phiếu chấm chéo người dùng, gửi lọt phiếu sau khi phiên đã LOCK, hoặc sai lỗi bước nhảy/tự chấm.
- **Cách sửa:** Lưu `payload_hash` trên `ballots`, từ chối `PERMISSION_ERROR` nếu `idempotency_key` thuộc về người khác và `CONFLICT` nếu khác phiên/nhóm/payload; khóa `scoring_sessions` với `FOR SHARE` (và `FOR UPDATE` ở `transition_session_status`); dùng biến `v_has_member boolean` tường minh; kiểm tra đầy đủ numeric & `scoring_increment` & khóa lạ.
- **Trạng thái:** OPEN

### P0-05: Bỏ sót kiểm tra `profiles.is_active = true` trong các RPC và hàm RLS sở hữu lớp
- **Tệp / Dòng:** `supabase/migrations/202611300002_rpc_and_triggers.sql:356, 427, 495`, `supabase/migrations/202611300003_rls_policies.sql:36-39, 149, 320, 341, 370`
- **Nguyên nhân gốc:** `can_manage_class` kiểm tra `c.owner_id = auth.uid()` không join `profiles` để xác minh `is_active = true`; các RPC `transition_session_status`, `delete_ballot_tx`, `import_legacy_ballots_tx` không kiểm tra `v_profile.is_active`; `ballots_select` / `classes_delete` / `attachments_delete` không chặn người dùng bị vô hiệu hóa nếu JWT chưa hết hạn.
- **Tác động:** Tài khoản đã bị `SUPER_ADMIN` khóa (`is_active = false`) vẫn tiếp tục đọc/sửa/xóa lớp và chuyển trạng thái phiên cho đến khi JWT hết hạn.
- **Cách sửa:** Bắt buộc join/kiểm tra `is_active = true` trong mọi helper RLS (`can_manage_class`, `is_class_member`, `can_manage_session`, `is_session_member`) và toàn bộ RPC + RLS policy nhạy cảm.
- **Trạng thái:** OPEN

### P0-06: `transition_session_status` không chặn lùi trạng thái từ `PUBLISHED`/`LOCKED`/`OPEN` về `DRAFT` hoặc mở lại từ `PUBLISHED`
- **Tệp / Dòng:** `supabase/migrations/202611300002_rpc_and_triggers.sql:382-389`
- **Nguyên nhân gốc:** Chỉ chặn `ARCHIVED` và `DRAFT -> not in ('OPEN', 'ARCHIVED')`, cho phép `PUBLISHED -> DRAFT`, `PUBLISHED -> OPEN`, `LOCKED -> DRAFT`, `OPEN -> DRAFT`, đồng thời không khóa dòng `FOR UPDATE` và không yêu cầu lý do khi mở lại `LOCKED -> OPEN`.
- **Tác động:** Người quản lý có thể đẩy phiên `PUBLISHED` quay về `DRAFT`, sửa tiêu chí Rubric hoặc xóa phiếu đã công bố, làm sai lệch hoàn toàn lịch sử kết quả.
- **Cách sửa:** Áp đặt máy trạng thái đầy đủ (`DRAFT -> {OPEN, ARCHIVED}`, `OPEN -> {LOCKED, PUBLISHED, ARCHIVED}`, `LOCKED -> {OPEN (bắt buộc p_reason), PUBLISHED, ARCHIVED}`, `PUBLISHED -> {LOCKED (bắt buộc p_reason), ARCHIVED}`, `ARCHIVED -> {}`), khóa `FOR UPDATE`, bảo vệ `scoring_sessions.status` bằng trigger chống `UPDATE` trực tiếp ngoài RPC.
- **Trạng thái:** OPEN

### P0-07: Thiếu trigger bảo vệ `session_settings` và sửa trực tiếp `scoring_sessions.status` qua REST
- **Tệp / Dòng:** `supabase/migrations/202611300003_rls_policies.sql:223-226, 248-251`
- **Nguyên nhân gốc:** Policy `sessions_update` và `session_settings_update` cho phép `can_manage_session` gửi lệnh `UPDATE` trực tiếp thay đổi `status`, `published_at`, `teacher_weight_enabled`, `teacher_weight_multiplier`, `self_scoring_enabled`, `scoring_increment` bất cứ lúc nào kể cả khi phiên đang `OPEN` hoặc `PUBLISHED`!
- **Tác động:** Người quản lý có thể đổi trọng số x2 hoặc `scoring_increment` sau khi công bố hoặc bỏ qua RPC chuyển trạng thái.
- **Cách sửa:** Thêm cột `config_version`, tách **quy tắc chấm điểm** (`teacher_weight_*`, `self_scoring_enabled`, `allow_ballot_editing`, `scoring_increment`, `rounding_precision`) khỏi **cờ hiển thị** (`show_live_results`, `allow_public_results`). Cấm đổi quy tắc chấm khi `OPEN`/`PUBLISHED`/`ARCHIVED` (khi `LOCKED` chỉ sửa được qua `update_session_settings_tx` có `p_reason` + ghi audit log + tăng `config_version`). Thêm trigger chặn sửa `scoring_sessions.status` trực tiếp ngoài RPC.
- **Trạng thái:** OPEN

### P0-08: Thiếu kiểm tra tính nhất quán chéo lớp/phiên trên `session_members`, `ballots`, `attachments`
- **Tệp / Dòng:** `supabase/migrations/202611300001_initial_schema.sql:208-216, 268-286, 324-336`
- **Nguyên nhân gốc:** `session_members.group_id`, `ballots.target_group_id`, `attachments.(session_id, group_id)` không có trigger xác minh `group.class_id == session.class_id` hay `session.class_id == attachment.class_id`.
- **Tác động:** Có thể gắn nhầm nhóm của lớp khác vào phiên chấm hoặc tệp đính kèm, phá vỡ ràng buộc dữ liệu.
- **Cách sửa:** Tạo trigger `validate_cross_class_references` trước `INSERT/UPDATE` trên cả 3 bảng.
- **Trạng thái:** OPEN

### P0-09: Lỗi param `BallotDetailsPage` (`ballotId` vs `:id`) làm trang Chi tiết phiếu chấm luôn báo không tìm thấy
- **Tệp / Dòng:** `src/features/history/HistoryAndDetailPages.tsx:206`, `src/app/router.tsx:150`
- **Nguyên nhân gốc:** Route định nghĩa `/history/:id` nhưng component dùng `useParams<{ ballotId: string }>()`, khiến `ballotId` luôn là `undefined`.
- **Tác động:** Tính năng xem chi tiết từng phiếu chấm từ Lịch sử phiếu hỏng 100% trên mọi môi trường.
- **Cách sửa:** Đọc `const { id: ballotId } = useParams<{ id: string }>()` và bổ sung kiểm thử E2E/unit.
- **Trạng thái:** OPEN

---

## P1 — Lỗi mức Cao (High Priority)

### P1-01: Hàm `SECURITY DEFINER` chưa thu hồi quyền `EXECUTE` mặc định từ `PUBLIC` / `anon`
- **Tệp / Dòng:** `supabase/migrations/202611300001..0003`
- **Nguyên nhân gốc:** PostgreSQL mặc định cấp `EXECUTE` cho `PUBLIC` khi tạo function mới.
- **Tác động:** Người dùng `anon` hoặc gọi trực tiếp trigger/helper functions vượt khỏi bề mặt mong muốn.
- **Cách sửa:** `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon` cho toàn bộ trigger và helper/RPC; chỉ cấp `EXECUTE` cho `authenticated` trên các RPC và RLS helper cần thiết.
- **Trạng thái:** OPEN

### P1-02: `profiles_select` và `audit_logs_select` quá rộng (rò rỉ PII email và nhật ký toàn hệ thống)
- **Tệp / Dòng:** `supabase/migrations/202611300003_rls_policies.sql:117-123, 373-378`
- **Nguyên nhân gốc:** `profiles_select` cho phép mọi `TEACHER`/`ADMIN` đọc toàn bộ profiles hệ thống; `audit_logs_select` cho phép mọi `TEACHER`/`ADMIN` đọc toàn bộ audit logs toàn trường.
- **Tác động:** Giáo viên lớp A xem được email người dùng lớp B và lịch sử kiểm toán của lớp B.
- **Cách sửa:** Bổ sung `class_id`, `session_id` lên `audit_logs`; giới hạn `audit_logs_select` cho `SUPER_ADMIN` hoặc người quản lý đúng lớp/phiên tương ứng; giới hạn `profiles_select` theo phạm vi lớp/phiên liên quan + bổ sung cơ chế lấy danh sách hồ sơ trong phạm vi quản lý an toàn.
- **Trạng thái:** OPEN

### P1-03: `profiles_update_self_or_super` cho phép user tự sửa `email` trên bảng `profiles` & thiếu `update_my_profile_tx`
- **Tệp / Dòng:** `supabase/migrations/202611300002_rpc_and_triggers.sql:4-32`, `0003_rls_policies.sql:125-128`
- **Nguyên nhân gốc:** Trigger mới chỉ chặn `system_role` và `is_active`, chưa chặn sửa `email`, `created_at` từ REST `UPDATE profiles`, và chưa ghi `audit_logs` khi `SUPER_ADMIN` đổi `system_role`/`is_active` hoặc chặn `ADMIN` tự nâng/hạ sai phạm vi.
- **Tác động:** Sai lệch email hồ sơ so với `auth.users`, thiếu dấu vết kiểm toán khi đổi quyền.
- **Cách sửa:** Khóa sửa `email`/`created_at` với non-`SUPER_ADMIN`, kiểm tra `is_active` của người gọi khi sửa quyền, ghi `audit_logs` tự động bằng trigger mỗi khi `system_role` hoặc `is_active` thay đổi, cung cấp `update_my_profile_tx`.
- **Trạng thái:** OPEN

### P1-04: `delete_ballot_tx` xóa cứng không lưu snapshot/lý do và cho phép `SUPER_ADMIN` xóa phiếu ở phiên `PUBLISHED`/`ARCHIVED`
- **Tệp / Dòng:** `supabase/migrations/202611300002_rpc_and_triggers.sql:411-458`
- **Nguyên nhân gốc:** `DELETE FROM public.ballots` xóa mất toàn bộ `ballot_scores`, không bắt buộc lý do, không lưu snapshot điểm trước khi xóa, và cho phép `SUPER_ADMIN` xóa sạch phiếu ở trạng thái `PUBLISHED`/`ARCHIVED`.
- **Tác động:** Mất dấu vết kiểm toán phiếu chấm gốc và làm lệch kết quả đã công bố.
- **Cách sửa:** Bổ sung trạng thái `'VOIDED'` (soft-void với `voided_at`, `voided_by`, `void_reason`), lưu snapshot đầy đủ (`total_score`, `scores`, `note`, `reason`) vào `audit_logs`, cấm void ở `PUBLISHED`/`ARCHIVED`, và loại trừ `status = 'VOIDED'` trong unique index & queries.
- **Trạng thái:** OPEN

### P1-05: `auth-context.tsx` thiếu các trạng thái chuẩn, đặt `AUTHENTICATED` khi `fetchProfile` lỗi, và rò rỉ listener theo `session?.user?.id`
- **Tệp / Dòng:** `src/features/authentication/auth-context.tsx:17-22, 48-76, 78-124`
- **Nguyên nhân gốc:** Khi `fetchProfile` gặp lỗi mạng/DB ở dòng 74, code vẫn gọi `setStatus('AUTHENTICATED')` dù `profile` là `null`; thiếu các trạng thái `INITIALIZING`, `AUTHENTICATING`, `PROFILE_LOADING`, `PROFILE_ERROR`, `SESSION_EXPIRED`; thiếu sequence guard chống race condition giữa `getSession`/`onAuthStateChange`/`visibilitychange`; dependency `[loadProfileForSession, session?.user?.id]` đăng ký lại listener liên tục.
- **Tác động:** Giao diện tưởng đã xác thực nhưng không có `profile`, gây treo hoặc từ chối quyền sai; listener bị gỡ/gắn lại mỗi lần đổi phiên.
- **Cách sửa:** Tái cấu trúc máy trạng thái Auth đủ 9 trạng thái, dùng `useRef` theo dõi `userId` & `requestSeqRef`, xử lý `TOKEN_REFRESHED`/`SIGNED_OUT`, hiển thị nút `Thử tải lại hồ sơ` ở `PROFILE_ERROR`.
- **Trạng thái:** OPEN

### P1-06: Offline Queue & IndexedDB thiếu `ownerUserId`, đổi mất `idempotencyKey` khi rớt mạng, thiếu atomic transaction & multi-tab lock
- **Tệp / Dòng:** `src/features/scoring/CloudScoringPage.tsx:242-286`, `src/lib/storage/offline-queue.ts`, `src/lib/storage/indexeddb.ts:52-89`, `src/stores/app-context.tsx:268-326`
- **Nguyên nhân gốc:**
  1. `CloudScoringPage` tạo `idempotencyKey` ở dòng 242, nhưng khi lỗi mạng gọi `enqueueOfflineBallot(...)` lại không truyền key đó vào -> sinh key hoàn toàn mới -> phá vỡ idempotency!
  2. `PendingSubmission` không gắn `ownerUserId` và `payloadHash` -> user B đăng nhập trên cùng trình duyệt có thể vô tình đồng bộ hàng đợi của user A.
  3. `deleteDraft` tách rời khỏi `putPendingSubmission` (rủi ro crash giữa chừng làm mất cả hai hoặc lưu trùng).
  4. `dbPromise` trong `indexeddb.ts` cache lỗi vĩnh viễn nếu `openDB` reject, thiếu `blocked`/`blocking`/`terminated`.
  5. Không có cơ chế khóa đa tab (Web Locks / localStorage lease) và không tự động đồng bộ lại khi mạng/auth phục hồi.
- **Tác động:** Có thể mất nháp, gửi trùng phiếu, rò rỉ dữ liệu hàng đợi giữa các tài khoản hoặc đụng độ khi mở 2 tab.
- **Cách sửa:** Gắn `ownerUserId`, `payloadHash`, giữ nguyên `idempotencyKey`, thêm `enqueueOfflineBallotAndClearDraftTx` dùng single IDB transaction, thêm multi-tab sync lock và auto-recovery theo sự kiện `online` / `AUTHENTICATED`.
- **Trạng thái:** OPEN

### P1-07: `createSessionWizard()` thực thi 4 HTTP calls rời rạc không nguyên tử
- **Tệp / Dòng:** `src/services/supabase-api.ts:331-376`
- **Nguyên nhân gốc:** Gọi 4 insert/upsert riêng từ trình duyệt; nếu bước 2-4 lỗi sẽ để lại phiên `DRAFT` mồ côi thiếu `session_settings` hoặc thiếu `rubric_criteria`.
- **Tác động:** Phiên lỗi không thể mở hoặc crash `getSessionBundle` (`.single()` trên `session_settings`).
- **Cách sửa:** Tạo `create_session_tx` PostgreSQL RPC và gọi duy nhất 1 RPC từ frontend.
- **Trạng thái:** OPEN

### P1-08: Realtime subscribe toàn cục không filter cho `ballot_scores` và `groups`
- **Tệp / Dòng:** `src/lib/supabase/realtime.ts:44-89`
- **Nguyên nhân gốc:** Lắng nghe `ballot_scores` và `groups` không có `filter`, khiến mọi thay đổi từ lớp/phiên khác kích hoạt invalidate toàn bộ cache phiên hiện tại, chưa debounce và chưa lọc theo `class_id`.
- **Tác động:** Tốn băng thông/kết nối Supabase Free, refetch bão (storm) khi nhiều điểm tiêu chí ghi đồng thời.
- **Cách sửa:** Truyền `classId` để lọc `groups` (`class_id=eq.${classId}`), bỏ listener `ballot_scores` toàn cục (mọi thay đổi điểm đều đi qua `ballots`), debounce invalidation 250ms.
- **Trạng thái:** OPEN

### P1-09: `CloudScoringPage` fallback về `bundle.groups[0].id` (nhóm bị khóa tự chấm) khi không có nhóm hợp lệ
- **Tệp / Dòng:** `src/features/scoring/CloudScoringPage.tsx:116`
- **Nguyên nhân gốc:** Khi toàn bộ nhóm bị khóa tự chấm (ví dụ chỉ có 1 nhóm trùng `group_id` của giám khảo), `valid?.id ?? bundle.groups[0].id` chọn nhầm chính nhóm bị khóa.
- **Tác động:** UI hiển thị chọn nhầm nhóm bị khóa, gây lỗi server khi bấm gửi.
- **Cách sửa:** Trả về `''` khi không có nhóm hợp lệ, hiển thị thông báo hướng dẫn rõ ràng và khóa nút gửi.
- **Trạng thái:** OPEN

### P1-10: Nút điều hướng chấm điểm chính trên Mobile Bottom Bar và Topbar luôn trỏ vào `/sandbox` kể cả khi đã đăng nhập Cloud
- **Tệp / Dòng:** `src/components/layout/AppShell.tsx:281-286, 329-334`
- **Nguyên nhân gốc:** Hardcode `to="/sandbox"` cho cả nút "Mở bảng chấm" và tab mobile "Chấm điểm".
- **Tác động:** Giám khảo đăng nhập Cloud trên điện thoại bấm "Chấm điểm" lại vào nhầm Sandbox cục bộ thay vì `/scoring`, nhầm tưởng đã lưu lên server.
- **Cách sửa:** Trỏ về `/scoring` khi đã cấu hình Supabase và xác thực (`canUseCloud`), đồng thời gắn nhãn rõ `/sandbox` là `Chấm thử cục bộ`.
- **Trạng thái:** OPEN

### P1-11: Bất nhất ma trận quyền `GROUP_MEMBER` giữa `RolesPermissionsPage` và SQL `submit_ballot_tx`
- **Tệp / Dòng:** `src/features/users/AdminAndSystemPages.tsx:235`, `supabase/migrations/202611300002_rpc_and_triggers.sql:214`
- **Nguyên nhân gốc:** SQL `submit_ballot_tx` chỉ cho phép `TEACHER`, `JUDGE` (cấm `GROUP_MEMBER`), trong khi UI `RolesPermissionsPage` lại ghi `GROUP_MEMBER` được gửi phiếu. Đồng thời nhiều route quản trị chưa gắn `RoleGuard` đồng nhất.
- **Tác động:** Quảng cáo quyền sai thực tế ở trang Phân quyền và UX gây hiểu nhầm cho vai trò `GROUP_MEMBER`/`VIEWER`.
- **Cách sửa:** Tạo `src/lib/auth/capabilities.ts` đồng bộ tuyệt đối với RLS/RPC PostgreSQL, cập nhật `RolesPermissionsPage`, `router.tsx`, `AppShell.tsx`, `CloudScoringPage.tsx`.
- **Trạng thái:** OPEN

### P1-12: `GroupDetailsPage` chỉ đọc lớp đầu tiên thay vì lớp được chọn / `?classId=`
- **Tệp / Dòng:** `src/features/classes/ClassesAndGroupsPages.tsx:955-964`
- **Nguyên nhân gốc:** Chỉ truy vấn `classesQuery.data?.[0]?.id` nên nhóm thuộc lớp thứ 2 trở đi mở chi tiết luôn báo "Không tìm thấy nhóm".
- **Tác động:** Hỏng trang chi tiết nhóm ở hệ thống đa lớp.
- **Cách sửa:** Truyền `?classId=...` từ `GroupsPage`/`ClassDetailsPage` và quét các lớp có quyền truy cập khi chưa có query param.
- **Trạng thái:** OPEN

---

## P2 — Lỗi mức Trung bình (Medium Priority)

### P2-01: `withRetry` không truyền `AbortSignal` xuống truy vấn Supabase và `AppErrorCode` thiếu `TIMEOUT_ERROR` / `CONFLICT`
- **Tệp / Dòng:** `src/services/supabase-api.ts:59-67`, `src/lib/utils/retry.ts:25-85`, `src/lib/utils/errors.ts:66`, `src/types/domain.ts:33-42`
- **Nguyên nhân gốc:** Query builder Supabase chưa gọi `.abortSignal(signal)`; lỗi `CONFLICT` bị gộp thành `VALIDATION_ERROR`; timeout `AbortError` bị phân loại thành `UNKNOWN_ERROR`.
- **Cách sửa:** Tách rõ `TIMEOUT_ERROR` và `CONFLICT`, chuyển `signal` qua `.abortSignal(signal)` trong các truy vấn đọc của `supabaseApi` và `queryFn: ({ signal }) => ...`.
- **Trạng thái:** OPEN

### P2-02: Storage path cast `[1]::uuid` có thể ném lỗi SQL `22P02` và `deleteAttachment` lỗi file mồ côi
- **Tệp / Dòng:** `supabase/migrations/202611300004_storage.sql:30, 40, 50`, `src/services/supabase-api.ts:628-637`
- **Nguyên nhân gốc:** Ép kiểu trực tiếp `(storage.foldername(name))[1]::uuid` không kiểm tra định dạng UUID gây lỗi SQL `22P02`; `deleteAttachment` nếu file đã mất trên Storage sẽ chặn xóa metadata DB.
- **Cách sửa:** Bổ sung hàm/điều kiện regex UUID an toàn trong Storage RLS policy; cho phép admin/uploader dọn metadata nếu object không còn tồn tại trên Storage (`404` / `not found`).
- **Trạng thái:** OPEN

### P2-03: Thiếu ErrorBoundary cấp trang con, xử lý lỗi `vite:preloadError` (chunk hỏng sau deploy), và `window.onerror`/`unhandledrejection`
- **Tệp / Dòng:** `src/app/router.tsx`, `src/app/providers.tsx`, `src/main.tsx`
- **Cách sửa:** Bọc tuyến trang trong route-level ErrorBoundary giữ nguyên AppShell, dùng `lazyWithRetry` xử lý chunk import fail, gắn global error listener sạch (không lộ token).
- **Trạng thái:** OPEN

### P2-04: `useAnimatedCounter` trong `motion.ts` dùng eslint-disable và chụp closure cũ
- **Tệp / Dòng:** `src/lib/gsap/motion.ts:60-87`
- **Cách sửa:** Dùng `useRef` giữ giá trị hiện tại để Tween mượt không cần tắt rule `react-hooks/exhaustive-deps`.
- **Trạng thái:** OPEN

### P2-05: `SystemStatusPage` thiếu các trường chẩn đoán vận hành (Phiên bản app, Profile state, Storage probe, Queue breakdown, IndexedDB probe, SW update state)
- **Tệp / Dòng:** `src/features/users/AdminAndSystemPages.tsx:676-780`
- **Cách sửa:** Bổ sung đầy đủ các trường chẩn đoán trung thực theo checklist production.
- **Trạng thái:** OPEN

### P2-06: PWA Workbox chưa chặn rõ việc cache endpoint Supabase REST/Auth/Storage trong `runtimeCaching`
- **Tệp / Dòng:** `vite.config.ts:93-116`
- **Cách sửa:** Bổ sung `NetworkOnly` tường minh cho `https://*.supabase.co/**` và `navigateFallbackDenylist` cho `/^\/api\//`, auth callbacks, tránh mọi nguy cơ cache dữ liệu riêng tư.
- **Trạng thái:** OPEN

### P2-07: Thiếu giới hạn/phân trang cho `listBallotsBySession` và `listAuditLogs` khi dữ liệu lớn
- **Tệp / Dòng:** `src/services/supabase-api.ts:457-487, 640-656`
- **Cách sửa:** Bổ sung tham số `limit` / `offset` hợp lý và bảo đảm tương thích ngược.
- **Trạng thái:** OPEN

---

## P3 — Cải tiến chất lượng & Bảo trì

### P3-01: Thư mục `dev-dist` tồn tại trên ổ đĩa và chưa được đưa vào `.gitignore`
- **Tệp / Dòng:** `.gitignore`, `dev-dist/`
- **Trạng thái:** FIXED & VERIFIED (`dev-dist` đã được thêm vào `.gitignore` và dọn khỏi thư mục gốc).

### P3-02: CI/CD workflow cũ chỉ chạy khi `push main` (thiếu kiểm tra PR) và chỉ build 1 target base path
- **Tệp / Dòng:** `.github/workflows/deploy.yml`
- **Trạng thái:** FIXED (Đã cập nhật chạy verify trên cả `pull_request` và `push`, kiểm thử cả `VITE_BASE_PATH=/` và `VITE_BASE_PATH=/h-th-ng-ch-m-i-m/`, deploy có điều kiện).

### P3-03: Phát hiện 4 lỗ hổng mức `moderate` từ chuỗi phụ thuộc build-time (`vite-plugin-pwa -> workbox-build -> glob -> minimatch`)
- **Tệp / Dòng:** `package.json:43`, `npm audit`
- **Đánh giá:** Chỉ nằm trong công cụ build SW (`workbox-build`), không đóng gói vào bundle trình duyệt `dist/`. Không chạy `npm audit fix --force` vì sẽ hạ cấp `vite-plugin-pwa` về `1.1.0` gây lỗi tương thích Vite 8. Đã ghi nhận trong `SECURITY_REVIEW.md`.
- **Trạng thái:** DOCUMENTED / ACCEPTED RISK (Build-time only).
