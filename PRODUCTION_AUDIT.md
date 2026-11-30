# PRODUCTION AUDIT — 0CUONG SCORING SYSTEM

**Ngày rà soát:** 2026-11-30  
**Repository:** https://github.com/0Cuong/h-th-ng-ch-m-i-m  
**Baseline `main`:** `2947b201a023c5ebf230e65feaebfb9ebfe7b385`  
**Nhánh hardening:** `hardening/production-readiness`  
**PR:** https://github.com/0Cuong/h-th-ng-ch-m-i-m/pull/1 (draft; chưa merge)  
**Trạng thái:** HARDENING ĐÃ CÓ BẰNG CHỨNG CI CỤC BỘ — CHƯA ĐƯỢC PHÊ DUYỆT PRODUCTION

---

## 1. Kết luận điều hành

Lần audit đầu đánh giá dự án chưa đủ an toàn để sử dụng với dữ liệu chấm điểm chính thức. Các điểm yếu tập trung ở quyền RPC/RLS, vòng đời phiên, idempotency, retry khi mất mạng, tính nhất quán dữ liệu, và việc CI chưa chạy kiểm thử PostgreSQL thật.

Nhánh hardening đã bổ sung các migration 0008–0014, sửa frontend queue/scoring, mở rộng SQL regression, kiểm tra seed idempotency và đồng bộ tài liệu.

**Bằng chứng CI quan trọng:**

- Workflow run [46453850110](https://github.com/0Cuong/h-th-ng-ch-m-i-m/actions/runs/46453850110), commit `0fd79a4e6c7c1b9e1b91d2c9d0d9697a8c3b51ca`: cả hai job đều SUCCESS. Database job áp dụng migrations 001–014 trên Supabase local sạch, chạy seed hai lần, rồi chạy toàn bộ `supabase/tests/rls_verification.sql` thành công. Verify job chạy `npm ci`, TypeScript, ESLint, unit tests và hai bản build thành công.
- Workflow run [46451584018](https://github.com/0Cuong/h-th-ng-ch-m-i-m/actions/runs/46451584018), commit `e266e590...`: trước khi thêm migration 012–014, seed hai lần và SQL regression cũng PASS.
- Có các lần CI thất bại trung gian do lỗi trong test harness/cú pháp migration; các lỗi đó đã được sửa trước run 46453850110. Không được lấy các lần thất bại cũ làm trạng thái cuối cùng, nhưng vẫn giữ lịch sử để audit.

Run 46453850110 là bằng chứng local/CI, không phải bằng chứng migrations đã được áp dụng lên Supabase Cloud thật. Sau run đó có cập nhật tài liệu và header seed; workflow cho head mới cần được xác nhận riêng.

**Đánh giá kỹ thuật hiện tại (ước lượng):**
- Source hardening + kiểm thử CI: **8.5/10**.
- Sẵn sàng vận hành production: **chưa đạt 10/10**.
- Quyết định hiện tại: **NO-GO cho dữ liệu thật** cho đến khi hoàn tất các gate ở mục 7.

Điểm số là đánh giá kỹ thuật định tính theo bằng chứng repository/CI, không phải chứng nhận bảo mật, kiểm thử xâm nhập độc lập hay SLA.

---

## 2. Phạm vi kiểm toán

Đã rà soát các lớp sau:

- React 19 / TypeScript / Vite / Tailwind / GSAP.
- Supabase Auth và profile state machine.
- PostgreSQL schema, migrations, triggers, constraints và RPC.
- RLS, function ACL, `SECURITY DEFINER`, `search_path`.
- Session lifecycle và rubric integrity.
- Ballot submit, retry, idempotency, revision/void.
- Offline Queue, IndexedDB, owner identity và recovery.
- Supabase Realtime và PWA caching.
- Private Storage policies và upload/delete flow.
- CSV/XLSX/JSON export.
- GitHub Actions: dependency install, typecheck, lint, unit, database regression, dual static builds và Pages deploy gate.

Không thể kiểm tra cấu hình riêng tư bên trong Supabase Cloud, Cloudflare Pages hoặc GitHub Pages nếu tài khoản/project không được liên kết trong phiên này.

---

## 3. Lỗ hổng và điểm yếu đã xử lý

### 3.1 Database, RPC và tính toàn vẹn

**Đã xử lý trong migrations 0007–0014:**

- Ngăn tạo phiên trực tiếp ở trạng thái OPEN/PUBLISHED; tạo phiên ở DRAFT trước.
- Chỉ cho mở/công bố khi rubric hợp lệ đủ 100 điểm và settings tồn tại.
- Lưu lịch sử idempotency độc lập và snapshot lịch sử revision ballot.
- Tuần tự hóa submit trùng theo evaluator/session/group; khóa session/group theo thứ tự thống nhất để giảm race với lock/reassign.
- Dùng SHA-256 payload hash phía database; gọi `extensions.digest` tường minh trong hàm có search path khóa.
- Chuyển các trạng thái phiên theo state machine, có kiểm soát reopen và audit.
- Bảo vệ thao tác void/delete bằng quyền và lịch sử.
- Giữ profile disabled ở trạng thái nhận diện được nhưng chặn thao tác đặc quyền.
- Sửa seed tạo session DRAFT → settings/members/rubric → OPEN (nếu cấu hình seed yêu cầu).
- Seed chạy hai lần và kiểm tra số bản ghi mẫu trong CI.

### 3.2 RLS và function security

- Sửa vòng lặp đệ quy do policy `scoring_sessions` gọi helper quay lại chính bảng đó.
- Tách membership khỏi class/session management predicate.
- Gom các phép kiểm tra session visibility/publication qua helper có search path cố định và `row_security = off`.
- Bổ sung RPC xác định quyền gửi phiếu ở server; frontend không còn tự suy đoán từ danh sách member chưa đầy đủ.
- Migration 0014 chuyển helper `SECURITY DEFINER` nội bộ sang schema `private`, giữ wrapper `SECURITY INVOKER` trong `public`.
- SQL regression kiểm tra RLS bật trên bảng public, không có policy FOR ALL quá rộng, audit log không có UPDATE/DELETE, anon không có EXECUTE trên hàm đặc quyền, và hàm `SECURITY DEFINER` trong `public/private` phải pin search_path.
- SQL test đa danh tính kiểm tra Super Admin/Teacher/Judge/Group Member/Disabled và cách ly chéo lớp.

### 3.3 Authentication và quyền gửi phiếu

- Auth phân biệt INITIALIZING, PROFILE_LOADING, AUTHENTICATED, PROFILE_ERROR, DISABLED_ACCOUNT, SESSION_EXPIRED.
- Profile cũ bị xóa khi đổi tài khoản; stale async request không ghi đè user mới.
- Role guard yêu cầu profile khớp user ID và account active.
- Submit RPC buộc expected evaluator ID khớp `auth.uid()`.
- Server tự kiểm tra session OPEN, role/assignment, target group, rubric, self-scoring, bước điểm và total score.
- UI dùng `can_submit_session_ballot` do PostgreSQL quyết định; Realtime membership invalidates lại capability query.

### 3.4 Offline Queue và idempotency

- Pending item có `ownerUserId`, `idempotencyKey`, `payloadHash` và trạng thái sync.
- Queue không tự gửi item của tài khoản A khi user B đang đăng nhập.
- Stable key được lưu với draft trước khi request mạng đi.
- Khi timeout/response mơ hồ, queue giữ cùng key thay vì tạo key mới.
- Sync kiểm tra owner identity và server tiếp tục validate expected evaluator ID.
- Có phục hồi item SYNCING cũ, retry có giới hạn và giữ FAILED/CONFLICT để xử lý thủ công.
- Có cross-tab lock/lease; server idempotency vẫn là lớp bảo vệ cuối.

### 3.5 Export, PWA, CI

- CSV formula sanitizer xử lý cả whitespace/BOM đứng trước `= + - @`; test giữ nguyên số âm dạng number.
- Supabase requests dùng NetworkOnly trong PWA; không đưa private API responses vào runtime cache.
- CI chạy Supabase local, migrations sạch, seed idempotency và RLS regression.
- Build kiểm tra hai base path: Cloudflare `/`, GitHub Pages `/h-th-ng-ch-m-i-m/`.

---

## 4. Các điểm còn yếu / cần nâng cấp

### P1 — Cần xử lý hoặc xác minh trước khi production

**P1-01 — Chưa có E2E browser automation đầy đủ.**  
Unit test và SQL regression không chứng minh toàn bộ UI flow hoạt động trên trình duyệt. Cần Playwright hoặc công cụ tương đương cho admin setup → judge login → submit → realtime → export → offline/reconnect.

**P1-02 — Chưa có kiểm thử concurrency đa connection thực sự.**  
SQL regression xác minh invariant và các đường RPC tuần tự; chưa chứng minh bằng hai session PostgreSQL độc lập khi submit đua với lock/void, hoặc hai browser gửi cùng key/different payload.

**P1-03 — Chưa diễn tập restore backup.**  
Có hướng dẫn backup/rollback nhưng chưa có bằng chứng backup từ Supabase test project đã được restore và đối chiếu dữ liệu.

**P1-04 — Chưa xác minh migration trên Supabase Cloud thật.**  
CI chỉ dựng Supabase local sạch. Cần một test project riêng, kiểm tra migration history và chạy regression trên project đó trước production.

**P1-05 — Chưa xác nhận deployment URL thật.**  
Build tĩnh hai mục tiêu đã PASS. GitHub Pages từng trả HTTP 404 ở baseline do Pages chưa bật/cấu hình. Cloudflare Pages chưa có deployment URL được xác minh trong lần audit này.

### P2 — Reliability / vận hành

**P2-01 — Storage metadata và object là hai hệ thống không có distributed transaction.**  
Upload Storage rồi insert metadata; delete object rồi delete row. Code có compensation/idempotent not-found handling, nhưng nếu compensation fail vẫn có thể tạo orphan file hoặc metadata không hoàn chỉnh. Cần reconciliation/cleanup admin có kiểm toán.

**P2-02 — NPM dependency audit.**  
Một log `npm ci` gần nhất ghi 4 moderate advisories. Chưa đủ dữ liệu trong báo cáo này để kết luận package nào bị ảnh hưởng hoặc có đường exploit runtime. Cần chạy `npm audit`, phân loại production/dev dependency và update có kiểm soát.

**P2-03 — System diagnostics và runtime observability.**  
Cần build version/commit SHA, structured event tracking và log correlation mà không ghi token/PII/score content không cần thiết.

**P2-04 — Stale PWA assets sau deploy.**  
Đã có static cache và NetworkOnly cho Supabase; vẫn cần E2E hard-refresh sau deployment phiên bản mới, update Service Worker, và xác minh draft không bị mất.

**P2-05 — Attachment retention.**  
Cần policy retention và công cụ dọn file mồ côi có kiểm duyệt, không xóa file chỉ dựa trên suy đoán.

---

## 5. Phân loại rủi ro hiện tại

| Hạng mục | Mức hiện tại | Ghi chú |
|---|---|---|
| Build / type safety | PASS | Có CI evidence |
| Unit regression | PASS | Có CI evidence |
| Migrations local 001–014 | PASS | Run 46453850110 |
| Seed idempotency | PASS | Chạy hai lần, kiểm tra số lượng |
| RLS / RPC regression | PASS | SQL suite hiện tại |
| Auth identity handling | Đã harden | Còn cần browser E2E |
| Offline owner/idempotency | Đã harden | Cần thử nhiều thiết bị thật |
| Concurrency | Chưa đủ | Chưa có multi-connection stress |
| Storage reconciliation | Chưa đủ | Cần orphan cleanup |
| GitHub Pages live deploy | Chưa xác minh | Baseline từng trả 404 |
| Cloudflare Pages live deploy | Chưa xác minh | Chưa có URL kiểm tra |
| Supabase Cloud migration | Chưa xác minh | Chưa có project access |
| Backup restore | Chưa xác minh | Chưa diễn tập |

---

## 6. Đánh giá điểm

| Nhóm | Điểm kỹ thuật ước lượng |
|---|---:|
| Frontend architecture / TypeScript | 8.8/10 |
| Scoring business logic | 8.8/10 |
| PostgreSQL schema / integrity | 9.0/10 |
| RLS / RPC / function ACL | 9.0/10 |
| Authentication / authorization UX | 8.5/10 |
| Offline queue / idempotency | 8.5/10 |
| Realtime / PWA | 8.2/10 |
| CI / migrations / seed | 9.0/10 |
| E2E / concurrency validation | 6.0/10 |
| Deployment / operations evidence | 5.5/10 |

**Source engineering estimate: 8.5/10.**  
**Operational readiness estimate: 6.5/10.**

Không lấy trung bình hai nhóm để tuyên bố hệ thống đủ điều kiện production.

---

## 7. Acceptance gates để đạt 10/10

- [x] `npm ci`, TypeScript, ESLint, unit tests.
- [x] Cloudflare và GitHub Pages build.
- [x] Migrations 001–014 trên Supabase local sạch.
- [x] Seed chạy 2 lần không tạo duplicate.
- [x] SQL RLS/integrity suite hiện tại PASS.
- [ ] E2E browser test trên hai tài khoản/two browser contexts.
- [ ] Multi-connection concurrency tests: submit vs lock, submit vs void, duplicate idempotency.
- [ ] Upload/download/delete + orphan recovery tests.
- [ ] Supabase Cloud test project migration + regression.
- [ ] Cloudflare Pages hoặc GitHub Pages live URL verified.
- [ ] Backup + restore rehearsal.
- [ ] Dependency audit được phân loại và xử lý.
- [ ] Production runbook/rollback được duyệt.

**Kết luận: chưa đạt 10/10. Không merge PR và không đưa dữ liệu chấm chính thức vào production cho đến khi hoàn tất các gate còn mở.**
