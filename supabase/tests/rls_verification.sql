-- 0Cuong Scoring System — RLS & Security Verification Script
-- Run inside a rolled-back transaction in Supabase SQL Editor or psql to verify policies.

begin;

-- 1. Assert RLS is enabled on every public table
do $$
declare
  tbl record;
begin
  for tbl in
    select tablename, rowsecurity
    from pg_tables
    where schemaname = 'public'
  loop
    if not tbl.rowsecurity then
      raise exception 'SECURITY FAILURE: RLS is disabled on public.%', tbl.tablename;
    end if;
  end loop;
  raise notice 'PASS: RLS is enabled on all public tables.';
end $$;

-- 2. Assert no dangerous FOR ALL policies exist
do $$
declare
  pol record;
begin
  for pol in
    select tablename, policyname, cmd
    from pg_policies
    where schemaname = 'public' and cmd = 'ALL'
  loop
    raise exception 'SECURITY FAILURE: Broad FOR ALL policy found on %.%: %', pol.tablename, pol.policyname, pol.cmd;
  end loop;
  raise notice 'PASS: No broad FOR ALL policies detected.';
end $$;

-- 3. Verify immutable audit_logs has no UPDATE or DELETE policies
do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'audit_logs'
      and cmd in ('UPDATE', 'DELETE')
  ) then
    raise exception 'SECURITY FAILURE: audit_logs must not allow UPDATE or DELETE.';
  end if;
  raise notice 'PASS: audit_logs is immutable.';
end $$;

rollback;
