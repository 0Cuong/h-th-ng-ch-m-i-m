-- 0CUONG SCORING SYSTEM — Migration 0015: enforce attachment class/session/group scope
-- Foreign keys alone prove that each referenced row exists; they do not prove that
-- the group and session belong to the same class as the attachment or that the
-- Storage path is rooted in that class/group namespace.

begin;

create or replace function private.guard_attachment_scope()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $function$
declare
  v_group_class_id uuid;
  v_session_class_id uuid;
  v_expected_folder text;
begin
  if new.group_id is not null then
    select g.class_id
      into v_group_class_id
      from public.groups g
      where g.id = new.group_id;

    if v_group_class_id is distinct from new.class_id then
      raise exception 'ATTACHMENT_SCOPE_VIOLATION: group must belong to the attachment class.'
        using errcode = '23514';
    end if;
  end if;

  if new.session_id is not null then
    select s.class_id
      into v_session_class_id
      from public.scoring_sessions s
      where s.id = new.session_id;

    if v_session_class_id is distinct from new.class_id then
      raise exception 'ATTACHMENT_SCOPE_VIOLATION: session must belong to the attachment class.'
        using errcode = '23514';
    end if;
  end if;

  v_expected_folder := coalesce(new.group_id::text, 'general');
  if split_part(new.storage_path, '/', 1) is distinct from new.class_id::text
     or split_part(new.storage_path, '/', 2) is distinct from v_expected_folder
     or split_part(new.storage_path, '/', 3) = ''
  then
    raise exception 'ATTACHMENT_PATH_SCOPE_VIOLATION: storage path must use class_id/group_id-or-general/file.'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

revoke all on function private.guard_attachment_scope() from public, anon, authenticated;

drop trigger if exists trg_attachments_scope_guard on public.attachments;
create trigger trg_attachments_scope_guard
  before insert or update of class_id, session_id, group_id, storage_path
  on public.attachments
  for each row
  execute function private.guard_attachment_scope();

commit;
