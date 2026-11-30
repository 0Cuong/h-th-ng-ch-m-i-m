-- 0CUONG SCORING SYSTEM — Migration 0014: move RLS authorization helpers out of exposed API schema
-- Public invoker wrappers preserve RLS and function-body compatibility.
-- SECURITY DEFINER implementations live in the non-exposed private schema.

begin;

create schema if not exists private;
comment on schema private is 'Internal authorization and RLS helper implementations; do not expose through PostgREST.';
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Move internal predicates. PostgreSQL preserves object dependencies by OID.
alter function public.can_access_profile(uuid) set schema private;
alter function public.can_manage_class(uuid) set schema private;
alter function public.can_manage_session(uuid) set schema private;
alter function public.can_manage_profile(uuid) set schema private;
alter function public.current_system_role() set schema private;
alter function public.is_active_user() set schema private;
alter function public.is_class_member(uuid) set schema private;
alter function public.is_session_member(uuid) set schema private;
alter function public.is_super_admin() set schema private;
alter function public.is_class_member_of_session(uuid) set schema private;
alter function public.is_session_published(uuid) set schema private;
alter function public.can_view_live_session_results(uuid) set schema private;
alter function public.can_view_public_session_results(uuid) set schema private;
alter function public.class_has_public_published_results(uuid) set schema private;

-- The implementations are only callable from authenticated invoker wrappers.
revoke all on function private.can_access_profile(uuid) from public, anon, authenticated;
revoke all on function private.can_manage_class(uuid) from public, anon, authenticated;
revoke all on function private.can_manage_session(uuid) from public, anon, authenticated;
revoke all on function private.can_manage_profile(uuid) from public, anon, authenticated;
revoke all on function private.current_system_role() from public, anon, authenticated;
revoke all on function private.is_active_user() from public, anon, authenticated;
revoke all on function private.is_class_member(uuid) from public, anon, authenticated;
revoke all on function private.is_session_member(uuid) from public, anon, authenticated;
revoke all on function private.is_super_admin() from public, anon, authenticated;
revoke all on function private.is_class_member_of_session(uuid) from public, anon, authenticated;
revoke all on function private.is_session_published(uuid) from public, anon, authenticated;
revoke all on function private.can_view_live_session_results(uuid) from public, anon, authenticated;
revoke all on function private.can_view_public_session_results(uuid) from public, anon, authenticated;
revoke all on function private.class_has_public_published_results(uuid) from public, anon, authenticated;

grant execute on function private.can_access_profile(uuid) to authenticated;
grant execute on function private.can_manage_class(uuid) to authenticated;
grant execute on function private.can_manage_session(uuid) to authenticated;
grant execute on function private.can_manage_profile(uuid) to authenticated;
grant execute on function private.current_system_role() to authenticated;
grant execute on function private.is_active_user() to authenticated;
grant execute on function private.is_class_member(uuid) to authenticated;
grant execute on function private.is_session_member(uuid) to authenticated;
grant execute on function private.is_super_admin() to authenticated;
grant execute on function private.is_class_member_of_session(uuid) to authenticated;
grant execute on function private.is_session_published(uuid) to authenticated;
grant execute on function private.can_view_live_session_results(uuid) to authenticated;
grant execute on function private.can_view_public_session_results(uuid) to authenticated;
grant execute on function private.class_has_public_published_results(uuid) to authenticated;

-- Public wrappers are SECURITY INVOKER only. They preserve stable function names
-- used by policies and RPC bodies but do not confer elevated database privileges.
create or replace function public.can_access_profile(p_target_user_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.can_access_profile($1); $$;

create or replace function public.can_manage_class(p_class_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.can_manage_class($1); $$;

create or replace function public.can_manage_session(p_session_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.can_manage_session($1); $$;

create or replace function public.can_manage_profile(p_target_user_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.can_manage_profile($1); $$;

create or replace function public.current_system_role()
returns public.system_role language sql stable security invoker set search_path = pg_catalog
as $$ select private.current_system_role(); $$;

create or replace function public.is_active_user()
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.is_active_user(); $$;

create or replace function public.is_class_member(p_class_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.is_class_member($1); $$;

create or replace function public.is_session_member(p_session_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.is_session_member($1); $$;

create or replace function public.is_super_admin()
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.is_super_admin(); $$;

create or replace function public.is_class_member_of_session(p_session_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.is_class_member_of_session($1); $$;

create or replace function public.is_session_published(p_session_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.is_session_published($1); $$;

create or replace function public.can_view_live_session_results(p_session_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.can_view_live_session_results($1); $$;

create or replace function public.can_view_public_session_results(p_session_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.can_view_public_session_results($1); $$;

create or replace function public.class_has_public_published_results(p_class_id uuid)
returns boolean language sql stable security invoker set search_path = pg_catalog
as $$ select private.class_has_public_published_results($1); $$;

revoke all on function public.can_access_profile(uuid) from public, anon;
revoke all on function public.can_manage_class(uuid) from public, anon;
revoke all on function public.can_manage_session(uuid) from public, anon;
revoke all on function public.can_manage_profile(uuid) from public, anon;
revoke all on function public.current_system_role() from public, anon;
revoke all on function public.is_active_user() from public, anon;
revoke all on function public.is_class_member(uuid) from public, anon;
revoke all on function public.is_session_member(uuid) from public, anon;
revoke all on function public.is_super_admin() from public, anon;
revoke all on function public.is_class_member_of_session(uuid) from public, anon;
revoke all on function public.is_session_published(uuid) from public, anon;
revoke all on function public.can_view_live_session_results(uuid) from public, anon;
revoke all on function public.can_view_public_session_results(uuid) from public, anon;
revoke all on function public.class_has_public_published_results(uuid) from public, anon;

grant execute on function public.can_access_profile(uuid) to authenticated;
grant execute on function public.can_manage_class(uuid) to authenticated;
grant execute on function public.can_manage_session(uuid) to authenticated;
grant execute on function public.can_manage_profile(uuid) to authenticated;
grant execute on function public.current_system_role() to authenticated;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.is_class_member(uuid) to authenticated;
grant execute on function public.is_session_member(uuid) to authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.is_class_member_of_session(uuid) to authenticated;
grant execute on function public.is_session_published(uuid) to authenticated;
grant execute on function public.can_view_live_session_results(uuid) to authenticated;
grant execute on function public.can_view_public_session_results(uuid) to authenticated;
grant execute on function public.class_has_public_published_results(uuid) to authenticated;

commit;
