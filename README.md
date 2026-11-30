# CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12

Nền tảng chấm điểm Rubric trực tuyến **CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12**, tái cấu trúc hoàn chỉnh cho Lớp 12A17 — THPT Lương Văn Can (`0Cuong/h-th-ng-ch-m-i-m`).

## Đặc điểm kỹ thuật chính

- **Static Web Architecture**: React 19 + TypeScript (strict) + Vite + Tailwind CSS v4 + HashRouter, đóng gói thuần tĩnh cho GitHub Pages và Cloudflare Pages (không cần backend Node.js riêng).
- **Cloud Database & Security**: Supabase PostgreSQL + Auth + Row Level Security (RLS) + Realtime + Private Storage (`project-assets`) + RPC giao dịch nguyên tử (`submit_ballot_tx`, `transition_session_status`, `delete_ballot_tx`, `import_legacy_ballots_tx`).
- **Zero AI API Dependency**: Không gọi Gemini/OpenAI/Claude API và không yêu cầu API key AI. Toàn bộ nhận xét chuyên môn được sinh bằng thuật toán deterministic từ Rubric, điểm mạnh/yếu từng tiêu chí, cụm từ nghệ thuật nhóm và mẫu nhận xét có thể tùy chỉnh.
- **Bảo toàn nghiệp vụ Lớp 12A17 & Chế độ Thực hành Cục bộ**:
  - Hỗ trợ 5 nhóm mặc định (và mở rộng động trong Cloud/Sandbox), 5 tiêu chí tổng 100 điểm (`TC1=35`, `TC2=30`, `TC3=15`, `TC4=10`, `TC5=10`), bước nhảy `0.5`.
  - Khóa tự chấm nhóm mình, hệ số `x2` cho giáo viên, trung bình cộng có trọng số không làm tròn trung gian, xếp hạng cạnh tranh chuẩn (`1, 1, 3`), nhóm `0` phiếu hiển thị `Chưa chấm`.
  - Xuất CSV (UTF-8 BOM), Excel đa sheet (`.xlsx`), JSON sao lưu và Print/PDF A4.
  - Trình chuyển đổi dữ liệu `localStorage` cũ (`steam_van12_12a17_ballots_v1`, `steam_van12_12a17_works_v1`, `steam_van12_12a17_weight_v1`).
- **Offline-First & PWA**: Lưu bản nháp và hàng đợi gửi phiếu bằng IndexedDB (`idb`), kèm Web App Manifest và Service Worker (`vite-plugin-pwa`).

## Khởi chạy phát triển cục bộ

```bash
npm ci
cp .env.example .env   # Điền VITE_SUPABASE_URL và VITE_SUPABASE_PUBLISHABLE_KEY (tùy chọn nếu chỉ chạy Sandbox)
npm run dev
```

## Các lệnh kiểm tra chất lượng

- `npm run typecheck` — Kiểm tra kiểu TypeScript (`tsc --noEmit`).
- `npm run lint` — Kiểm tra ESLint.
- `npm test` — Chạy unit test cho logic chấm điểm, export và di trú dữ liệu cũ.
- `npm run build` — Build tĩnh đầu ra tại `dist/`.

## Tài liệu liên quan

- [Hướng dẫn thiết lập Supabase Cloud](./SETUP_SUPABASE.md)
- [Hướng dẫn triển khai GitHub Pages](./DEPLOY_GITHUB_PAGES.md)
- [Hướng dẫn triển khai Cloudflare Pages](./DEPLOY_CLOUDFLARE_PAGES.md)
- [Kiến trúc Bảo mật & RLS](./SECURITY.md)
- [Quy trình Kiểm thử](./TESTING.md)
