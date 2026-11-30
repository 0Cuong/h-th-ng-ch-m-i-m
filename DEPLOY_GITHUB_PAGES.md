# Hướng dẫn Triển khai GitHub Pages

Repository đã kèm sẵn workflow tại `.github/workflows/deploy.yml` cho địa chỉ `https://0Cuong.github.io/h-th-ng-ch-m-i-m/`.

## Các bước thực hiện

1. Trên GitHub Repository → **Settings → Pages**:
   - Mục **Build and deployment → Source**: chọn **GitHub Actions**.
2. Trên GitHub Repository → **Settings → Secrets and variables → Actions**:
   - Thêm `VITE_SUPABASE_URL` (Repository secret hoặc variable).
   - Thêm `VITE_SUPABASE_PUBLISHABLE_KEY`.
   *(Nếu bỏ trống cả hai, ứng dụng vẫn build và chạy Chế độ Thực hành Cục bộ bằng IndexedDB, đồng thời thông báo rõ Cloud chưa cấu hình).*
3. Workflow tự động kích hoạt khi đẩy code lên nhánh `main`:
   - Cài đặt thư viện bằng `npm ci`.
   - Chạy `npm run typecheck`, `npm run lint`, `npm test`.
   - Build với `VITE_BASE_PATH=/h-th-ng-ch-m-i-m/` để khớp subpath GitHub Pages và PWA `start_url`/`scope`.
   - Xuất bản thư mục `dist/` lên GitHub Pages.
4. Trên Supabase Dashboard → **Authentication → URL Configuration**:
   - Thêm `https://0Cuong.github.io/h-th-ng-ch-m-i-m/` vào **Site URL** và **Redirect URLs** để liên kết đặt lại mật khẩu / xác thực email hoạt động đúng.
