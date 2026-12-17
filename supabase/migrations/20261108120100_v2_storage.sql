-- Private bucket for logos, receipts and frozen PDFs. Objects are keyed
-- <organisation_id>/<kind>/<file_id>.<ext>; members may touch their own prefix only.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('files', 'files', false, 26214400, array['application/pdf', 'image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'])
on conflict (id) do nothing;

create policy "files_member_select" on storage.objects for select
	using (bucket_id = 'files' and v2.is_member(((storage.foldername(name))[1])::uuid));

create policy "files_member_insert" on storage.objects for insert
	with check (bucket_id = 'files' and v2.is_member(((storage.foldername(name))[1])::uuid));

create policy "files_member_update" on storage.objects for update
	using (bucket_id = 'files' and v2.is_member(((storage.foldername(name))[1])::uuid));

create policy "files_member_delete" on storage.objects for delete
	using (bucket_id = 'files' and v2.is_member(((storage.foldername(name))[1])::uuid));
