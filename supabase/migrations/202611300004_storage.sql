-- 0Cuong Scoring System — Migration 0004: Private Storage Bucket & Policies

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'project-assets',
  'project-assets',
  false,
  10485760,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760;

-- Storage paths must follow: <class_id>/<group_or_general>/<filename>
create policy "Authenticated class members can view project assets"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'project-assets'
    and (
      public.is_super_admin()
      or public.is_class_member((storage.foldername(name))[1]::uuid)
    )
  );

create policy "Authenticated class members can upload project assets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'project-assets'
    and (
      public.is_super_admin()
      or public.is_class_member((storage.foldername(name))[1]::uuid)
    )
  );

create policy "Uploaders or class managers can delete project assets"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'project-assets'
    and (
      owner = auth.uid()
      or public.can_manage_class((storage.foldername(name))[1]::uuid)
    )
  );
