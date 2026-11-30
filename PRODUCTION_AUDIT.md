# PRODUCTION AUDIT — 0CUONG SCORING SYSTEM

**Ngày rà soát cập nhật:** 2026-11-30  
**Repository:** https://github.com/0Cuong/h-th-ng-ch-m-i-m  
**Baseline đã kiểm tra:** `main` @ `2947b201a023c5ebf230e65feaebfb9ebfe7b385`  
**Nhánh khắc phục:** `hardening/production-readiness`  
**Trạng thái:** HARDENING IN PROGRESS — CHƯA ĐƯỢC PHÉP GỌI LÀ PRODUCTION READY

---

## 1. Kết luận điều hành

Đợt rà soát này xác nhận `main` đã có các thay đổi đáng kể sau lần audit đầu: migration `005–006`, seed được sửa thứ tự, offline queue có owner identity và stable key, Auth có profile state machine, transaction tạo session, RPC chấm điểm, RLS và Realtime đều được tăng cường.

CI run `46438251357` trên baseline `2947b201` có kết quả:

| Hạng mục | Kết quả |
|---|---|
| `npm ci` | PASS |
| TypeScript | PASS |
| ESLint | PASS |
| Unit tests | PASS |
| Cloudflare build, base `/` | PASS |
| GitHub Pages build, base `/h-th-ng-ch-m-i-m/` | PASS |
| Upload Pages artifact | PASS |
| GitHub Pages deploy | FAIL — HTTP 404 |

Log deploy ghi rõ Pages deployment không tồn tại và yêu cầu bật GitHub Pages trong repository Settings. Đây là cấu hình GitHub bên ngoài workflow, không phải lỗi compile.

**Đánh giá tạm thời:** khoảng **8.5/10 về mức độ hardening của mã nguồn** sau các thay đổi mới; **Production GO/NO-GO: NO-GO** cho đến khi migration mới và kiểm thử database thực sự chạy qua môi trường PostgreSQL/Supabase kiểm soát.

Điểm 8/10 là nhận định kỹ thuật định tính, không phải chứng nhận bảo mật hay kết quả stress test.

---

## 2. Các vấn đề đã được xử lý ở baseline

Những mục dưới đây đã có bằng chứng trong source mới nhất và/hoặc CI baseline:

- Đồng bộ `package.json` / `package-lock.json`; `npm ci` đã PASS trong CI.
- Seed tạo scoring session ở `DRAFT`, thêm settings/members/rubric rồi mới mở phiên.
- Seed template toàn cục xử lý conflict bằng partial unique index theo `session_id IS NULL`.
- `import_legacy_ballots_tx` đã kiểm tra tài khoản active, quản lý đúng lớp và chỉ import ở trạng thái DRAFT; không còn clamp điểm âm/vượt max.
- `submit_ballot_tx` đã kiểm tra evaluator, session, target group, rubric, payload hash, bước điểm và khóa session.
- `transition_session_status` đã có state machine và khóa dòng.
- Xóa phiếu đã chuyển sang soft-void kèm snapshot audit.
- `create_session_tx` đã gom wizard tạo phiên thành transaction.
- Session settings có RPC cập nhật/audit và khóa một số cấu hình ảnh hưởng kết quả.
- Auth phân biệt `PROFILE_ERROR`, `DISABLED_ACCOUNT` và không còn tự đặt AUTHENTICATED khi không tải được profile.
- Offline queue đã gắn `ownerUserId`, stable idempotency key và transaction IndexedDB để enqueue + xóa draft.
- Realtime subscribe theo session và refetch sau reconnect.
- PWA không cache các request tới Supabase; static assets/fonts được cache riêng.
- Primary navigation đã phân biệt Cloud Scoring với Sandbox.

---

## 3. Các sửa đổi mới trên nhánh hardening

### 3.1 Migration 0007 — integrity guards

File: `supabase/migrations/202611300007_production_integrity_guards.sql`

Đã thêm:

1. **Không thể INSERT phiên ở trạng thái OPEN/PUBLISHED** từ authenticated client. Phiên mới phải là DRAFT và người tạo phải khớp `auth.uid()`.
2. **Không được OPEN/PUBLISH phiên nếu rubric không đủ 100 điểm** hoặc thiếu `session_settings`.
3. **Lịch sử idempotency độc lập** trong `ballot_idempotency_keys`, không bị mất khi ballot được revision bằng key mới.
4. **Snapshot revision đầy đủ** trong `ballot_revision_history`: lưu điểm từng tiêu chí, ghi chú, tổng điểm, key và payload hash trước khi cập nhật phiếu.
5. **Advisory scope lock** tuần tự hóa hai request cùng evaluator/session/group ngay cả khi hai thiết bị sinh key khác nhau.
6. **Khóa row group** trong submit để việc chuyển group sang class khác không chạy đua với thao tác ghi phiếu.
7. **Thứ tự khóa thống nhất**: session trước, ballot sau trong submit và void; request trùng idempotency key được advisory lock riêng.
8. **Storage UUID parser an toàn**; policy không phụ thuộc thứ tự short-circuit của PostgreSQL.
9. **Profile access theo phạm vi quản lý lớp**. Tài khoản bị khóa vẫn đọc được đúng profile của chính mình để Auth nhận diện `DISABLED_ACCOUNT`, nhưng không thể cập nhật hoặc đọc profile khác.
10. **Admin scoped**: Admin chỉ cập nhật người dùng cấp thấp hơn trong lớp mình quản lý; không thể tự nâng quyền thành Admin/Super Admin.
11. **Email lookup scoped**: RPC yêu cầu class ID do caller quản lý và không trả tài khoản gắn với các lớp/phiên ngoài phạm vi đó.
12. **Group class reassignment protection**: không chuyển group khi đã có session member, ballot hoặc attachment liên kết.

Lưu ý: migration này **chưa được xác nhận trên Supabase production**. Việc tạo file trên GitHub không đồng nghĩa migration đã được áp dụng.

### 3.2 Frontend Auth

File: `src/features/authentication/auth-context.tsx`

- Xóa profile cũ ngay khi chuyển sang tài khoản khác.
- `hasRole()` chỉ cấp quyền khi profile khớp user ID của session và AuthStatus là AUTHENTICATED.
- Đặt disabled state trước khi gọi signOut để event SIGNED_OUT không ghi đè thông báo khóa tài khoản.

### 3.3 Offline recovery

Files:
- `src/lib/storage/offline-queue.ts`
- `src/stores/app-context.tsx`
- `src/lib/storage/offline-queue.test.ts`

- Khi đã lấy được khóa queue độc quyền, mọi item còn SYNCING được phục hồi ngay về PENDING_SYNC bằng cùng idempotency key.
- Giữ nguyên idempotency key khi retry.
- Bổ sung unit test cho trường hợp tab/browser chết giữa quá trình sync và lịch retry transient lỗi.

### 3.4 Draft / chẩn đoán

- Lỗi load/save IndexedDB draft được báo rõ thay vì tạo unhandled promise rejection.
- Lỗi xóa draft sau khi server đã xác nhận submit không còn bị nhầm thành submit thất bại.
- Health check có try/finally để không kẹt trạng thái loading.
- Hướng dẫn migration trên trang System Status được cập nhật đến 0007.

---

## 4. Các blocker còn lại

### P0 — Chặn Production

**P0-01 — Migration 0007 chưa được chạy trên PostgreSQL thật**

Cần chạy toàn bộ migrations theo thứ tự trên một Supabase test project/database sạch và database có dữ liệu mô phỏng. Phải xác nhận:
- Migration 0007 apply thành công.
- Không lỗi dependency/function grants/policy.
- Seed chạy được hai lần.
- `supabase/tests/rls_verification.sql` PASS.
- Có thử rollback/restore từ backup.

Hiện tại chưa có kết nối Supabase project hoặc database credentials trong phiên làm việc này, vì vậy không thể tuyên bố SQL đã chạy thành công.

**P0-02 — GitHub Pages chưa bật**

CI đã build và upload artifact thành công nhưng deploy trả HTTP 404. Chủ repo phải bật Pages trong Settings → Pages, chọn GitHub Actions làm build/deployment source rồi chạy lại workflow.

**P0-03 — Chưa có bằng chứng deployment Cloudflare thật**

Build base `/` đã PASS, nhưng chưa có xác nhận Cloudflare Pages project, biến môi trường và deployment URL thật.

### P1 — Phải xác minh trước khi dùng dữ liệu thật

- Idempotency history chỉ có thể backfill các key còn hiện diện ở ballot hiện tại. Những revision/key lịch sử trước migration 0007 đã bị ghi đè từ trước không thể tự khôi phục. Các key cũ không có payload hash được xử lý theo hướng fail-safe, có thể cần đối chiếu thủ công nếu queue cũ gặp conflict.
- Profile select và Admin update đã thay đổi phạm vi; cần chạy thử bằng Super Admin, Admin quản lý lớp, Teacher, Judge, Group Member và Viewer để xác nhận UI không bị thiếu roster hợp lệ.
- Storage policy cần thử với tên folder không phải UUID, UUID lớp khác, user disabled và user ngoài lớp.
- Cần test submit/void/lock đồng thời trên PostgreSQL, không chỉ unit test frontend.
- SQL regression script cần được đưa vào CI chạy trên database tạm, không được chỉ lưu như tài liệu.

### P2 — Độ bền vận hành

- Fallback queue lock dùng localStorage khi Web Locks không khả dụng vẫn có race read-then-write. Server idempotency là lớp chống ghi trùng cuối cùng, nhưng fallback nên được thay bằng lock trong IndexedDB hoặc cơ chế lease có atomic compare-and-swap.
- Attachment upload/delete là quy trình qua Storage và PostgreSQL; cần cơ chế reconciliation cho file mồ côi / metadata trỏ tới file không còn.
- Bổ sung E2E Playwright cho quy trình hai tài khoản, hai browser và offline/reconnect.
- Kiểm tra hard refresh khi deploy phiên bản mới, stale PWA assets và Service Worker update.
- System Status đang hiển thị version cứng; cần gắn với build version/commit SHA.
- Thêm backup/restore rehearsal và retention policy cho audit/history.

---

## 5. Điều kiện để đánh dấu 10/10

Không được đánh dấu 10/10 chỉ vì code đã được sửa hoặc GitHub Actions xanh.

| Gate | Điều kiện |
|---|---|
| Build | npm ci, typecheck, lint, unit tests, cả hai build PASS |
| Database | migrations + seed chạy trên DB sạch và DB có dữ liệu |
| RLS | cross-class / cross-session / disabled-user tests PASS |
| RPC | submit, replay, revision, void, import, state transition PASS |
| Concurrency | submit vs lock, submit vs void, duplicate idempotency đồng thời PASS |
| Offline | offline → close tab → reopen → đúng tài khoản → sync, không duplicate/loss |
| Storage | upload/download/delete và malformed path tests PASS |
| E2E | hai tài khoản, hai browser, mobile viewport, Cloud flow PASS |
| Deployment | GitHub Pages hoặc Cloudflare Pages URL thật hoạt động |
| Recovery | backup restore rehearsal và runbook được xác nhận |

**Trạng thái hiện tại: chưa đạt 10/10, Production vẫn NO-GO.**
