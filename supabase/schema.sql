create table if not exists public.clips (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 70),
  caption text not null default '' check (char_length(caption) <= 180),
  file_name text not null,
  storage_path text not null unique,
  owner_id uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists clips_feed_cursor_idx
  on public.clips (created_at desc, id desc);

alter table public.clips enable row level security;

grant select, insert, delete on public.clips to anon, authenticated;

drop policy if exists "Clips are public to read" on public.clips;
create policy "Clips are public to read"
  on public.clips for select
  using (true);

drop policy if exists "Users can add their own clips" on public.clips;
create policy "Users can add their own clips"
  on public.clips for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Users can delete their own clips" on public.clips;
create policy "Users can delete their own clips"
  on public.clips for delete to authenticated
  using ((select auth.uid()) = owner_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'clips',
  'clips',
  true,
  262144000,
  array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'video/ogg']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Clip videos are public to read" on storage.objects;
create policy "Clip videos are public to read"
  on storage.objects for select
  using (bucket_id = 'clips');

drop policy if exists "Users can upload their own videos" on storage.objects;
create policy "Users can upload their own videos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'clips'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

drop policy if exists "Users can delete their own videos" on storage.objects;
create policy "Users can delete their own videos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'clips'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );