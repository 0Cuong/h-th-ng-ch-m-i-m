-- CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12 — Migration 0005: Enum Extension (VOIDED)
-- Phải chạy trước 202611300006_production_hardening.sql để PostgreSQL commit giá trị enum mới.

alter type public.ballot_status add value if not exists 'VOIDED';
