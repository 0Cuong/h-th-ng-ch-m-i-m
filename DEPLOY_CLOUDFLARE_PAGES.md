# Hướng dẫn Triển khai Cloudflare Pages

**CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12** tương thích hoàn toàn với Cloudflare Pages (gói miễn phí).

## Cấu hình Build

1. Kết nối repository GitHub với **Cloudflare Dashboard → Workers & Pages → Create → Pages**.
2. Thiết lập thông số build:
   - **Framework preset**: `Vite` (hoặc `None`)
   - **Build command**: `npm run typecheck && npm run lint && npm test && npm run build`
   - **Build output directory**: `dist`
3. Thiết lập **Environment variables** (cho cả Production và Preview):
   - `NODE_VERSION` = `22`
   - `VITE_BASE_PATH` = `/`
   - `VITE_SUPABASE_URL` = URL dự án Supabase của bạn
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = Publishable / Anon key của Supabase
4. Triển khai và cập nhật **Site URL** + **Redirect URLs** trên Supabase Authentication với domain `*.pages.dev` hoặc custom domain của bạn.
