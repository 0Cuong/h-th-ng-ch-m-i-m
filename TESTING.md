# Quy trình Kiểm thử (TESTING)

## 1. Unit Tests (Pure Business Logic)
Chạy bằng Node + `tsx --test`:

```bash
npm test
```

Bao phủ:
- `src/lib/analytics/scoring.test.ts`: Kiểm tra cộng điểm không làm tròn trung gian, hệ số x2 Giáo viên, quy tắc xếp hạng hòa (`1, 1, 3`), nhóm 0 phiếu hiển thị `Chưa chấm`, khóa tự chấm và thuật toán nhận xét deterministic.
- `src/features/reports/export.test.ts`: Kiểm tra xuất CSV (UTF-8 BOM + chống CSV formula injection) và xuất Excel `.xlsx` đa sheet hợp lệ (giải nén xác minh qua `fflate`).
- `src/features/history/legacy-migration.test.ts`: Kiểm tra đọc, validate và chuyển đổi 3 key `localStorage` cũ (`steam_van12_12a17_*`).
- `src/lib/storage/offline-queue.test.ts`: Kiểm tra máy trạng thái hàng đợi ngoại tuyến (`LOCAL_DRAFT → PENDING_SYNC → SYNCED / FAILED / CONFLICT`).

## 2. Kiểm tra Kiểu, Lint & Build Tĩnh

```bash
npm run typecheck
npm run lint
npm run build
```

## 3. Kiểm thử SQL RLS trên Supabase
Sau khi đẩy migration lên dự án Supabase test, chạy kịch bản kiểm tra quyền trong `supabase/tests/rls_verification.sql` để xác nhận chính sách cô lập lớp/phiên, chặn tự chấm và chặn leo thang quyền.
