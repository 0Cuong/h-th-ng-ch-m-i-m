-- 0Cuong Scoring System — Bootstrap First SUPER_ADMIN
-- Run this ONLY in the Supabase Dashboard SQL Editor (postgres/service role context).
-- Step 1: Register an account via the App Sign-Up screen or create the user in Supabase Auth > Users.
-- Step 2: Replace the email below and run this script.

update public.profiles
set system_role = 'SUPER_ADMIN',
    is_active = true
where email = 'admin@example.com';

-- Verify promotion:
select id, full_name, email, system_role, is_active
from public.profiles
where email = 'admin@example.com';
