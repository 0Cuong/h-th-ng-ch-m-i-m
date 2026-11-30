-- 0CUONG SCORING SYSTEM — Migration 0016: disabled-account destructive access guards
-- Direct owner/uploader equality in RLS is not sufficient: a disabled account
-- still has the same auth.uid(). Require an active profile before destructive
-- class, attachment, or Storage operations.

begin;

drop policy if exists classes_delete on public.classes;
create policy classes_delete on public.classes
  for delete to authenticated
  using (
    public.is_active_user()
    and (public.is_super_admin() or owner_id = auth.uid())
  );

drop policy if exists attachments_select on public.attachments;
create policy attachments_select on public.attachments
  for select to authenticated
  using (
    public.is_active_user()
    and public.is_class_member(class_id)
  );

drop policy if exists attachments_insert on public.attachments;
create policy attachments_insert on public.attachments
  for insert to authenticated
  with check (
    public.is_active_user()
    and uploader_id = auth.uid()
    and public.is_class_member(class_id)
  );

drop policy if exists attachments_delete on public.attachments;
create policy attachments_delete on public.attachments
  for delete to authenticated
  using (
    public.is_active_user()
    and (uploader_id = auth.uid() or public.can_manage_class(class_id))
  );

drop policy if exists "Authenticated class members can view project assets" on storage.objects;
create policy "Authenticated class members can view project assets"
  on storage.objects for select to authenticated
  using (
    public.is_active_user()
    and bucket_id = 'project-assets'
    and case
      when public.is_super_admin() then true
      when public.safe_uuid((storage.foldername(name))[1]) is not null
        then public.is_class_member(public.safe_uuid((storage.foldername(name))[1]))
      else false
    end
  );

drop policy if exists "Authenticated class members can upload project assets" on storage.objects;
create policy "Authenticated class members can upload project assets"
  on storage.objects for insert to authenticated
  with check (
    public.is_active_user()
    and bucket_id = 'project-assets'
    and case
      when public.is_super_admin() then true
      when public.safe_uuid((storage.foldername(name))[1]) is not null
        then public.is_class_member(public.safe_uuid((storage.foldername(name))[1]))
      else false
    end
  );

drop policy if exists "Uploaders or class managers can delete project assets" on storage.objects;
create policy "Uploaders or class managers can delete project assets"
  on storage.objects for delete to authenticated
  using (
    public.is_active_user()
    and bucket_id = 'project-assets'
    and (
      owner = auth.uid()
      or case
        when public.safe_uuid((storage.foldername(name))[1]) is not null
          then public.can_manage_class(public.safe_uuid((storage.foldername(name))[1]))
        else false
      end
    )
  );

commit;
