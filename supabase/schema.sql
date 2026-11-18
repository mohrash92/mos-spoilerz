create table if not exists public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

create or replace function public.create_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_username text;
begin
  requested_username := lower(coalesce(new.raw_user_meta_data ->> 'username', ''));
  if requested_username !~ '^[a-z0-9_]{3,20}$' then
    requested_username := 'user_' || left(new.id::text, 8);
  end if;

  insert into public.user_profiles (id, username)
  values (new.id, requested_username)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.create_user_profile();

insert into public.user_profiles (id, username)
select id, 'user_' || left(id::text, 8)
from auth.users
on conflict (id) do nothing;

create or replace function public.is_mos_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_mos_admin() from public, anon;
grant execute on function public.is_mos_admin() to authenticated;

create or replace function public.is_registered_user()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false;
$$;

revoke all on function public.is_registered_user() from public, anon;
grant execute on function public.is_registered_user() to authenticated;

create or replace view public.public_usernames as
  select id, username
  from public.user_profiles;

revoke all on public.public_usernames from public, anon;
grant select on public.public_usernames to authenticated;

create table if not exists public.clips (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 70),
  caption text not null default '' check (char_length(caption) <= 180),
  file_name text not null,
  storage_path text not null unique,
  owner_id uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);

alter table public.clips add column if not exists status text;
update public.clips set status = 'approved' where status is null;
alter table public.clips alter column status set default 'uploading';
alter table public.clips alter column status set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'clips_status_check'
      and conrelid = 'public.clips'::regclass
  ) then
    alter table public.clips
      add constraint clips_status_check
      check (status in ('uploading', 'pending', 'approved', 'rejected'));
  end if;
end;
$$;

create index if not exists clips_feed_cursor_idx
  on public.clips (created_at desc, id desc)
  where status = 'approved';
create index if not exists clips_review_queue_idx
  on public.clips (created_at asc)
  where status = 'pending';
create index if not exists clips_owner_idx on public.clips (owner_id, created_at desc);

create or replace function public.protect_clip_submission()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select public.is_mos_admin()) then
    return new;
  end if;

  if not (select public.is_registered_user())
    or old.owner_id <> (select auth.uid())
    or old.status <> 'uploading'
    or new.status <> 'pending'
    or row(new.id, new.title, new.caption, new.file_name, new.storage_path, new.owner_id, new.created_at)
       is distinct from row(old.id, old.title, old.caption, old.file_name, old.storage_path, old.owner_id, old.created_at)
  then
    raise exception 'Clip submission cannot be modified.';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_clip_submission_before_update on public.clips;
create trigger protect_clip_submission_before_update
  before update on public.clips
  for each row execute function public.protect_clip_submission();

create table if not exists public.clip_likes (
  clip_id uuid not null references public.clips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (clip_id, user_id)
);

create table if not exists public.clip_comments (
  id uuid primary key default gen_random_uuid(),
  clip_id uuid not null references public.clips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists clip_comments_feed_idx
  on public.clip_comments (clip_id, created_at desc);

create or replace function public.get_clip_metrics(clip_ids uuid[])
returns table (clip_id uuid, like_count bigint, liked_by_me boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id,
         count(l.user_id)::bigint,
         coalesce(bool_or(l.user_id = (select auth.uid())), false)
  from public.clips c
  left join public.clip_likes l on l.clip_id = c.id
  where c.id = any(clip_ids)
    and c.status = 'approved'
    and (select public.is_registered_user())
  group by c.id;
$$;

revoke execute on function public.get_clip_metrics(uuid[]) from anon;
revoke all on function public.get_clip_metrics(uuid[]) from public, anon;
grant execute on function public.get_clip_metrics(uuid[]) to authenticated;

create or replace function public.limit_clip_comment_rate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent_comment_count integer;
begin
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));

  select count(*) into recent_comment_count
  from public.clip_comments
  where user_id = new.user_id
    and created_at > now() - interval '10 minutes';

  if recent_comment_count >= 5 then
    raise exception 'Comment limit reached. Please wait before posting again.';
  end if;

  if exists (
    select 1 from public.clip_comments
    where user_id = new.user_id
      and clip_id = new.clip_id
      and lower(body) = lower(trim(new.body))
      and created_at > now() - interval '1 hour'
  ) then
    raise exception 'You have already posted that comment on this video.';
  end if;

  return new;
end;
$$;

drop trigger if exists limit_clip_comment_rate_before_insert on public.clip_comments;
create trigger limit_clip_comment_rate_before_insert
  before insert on public.clip_comments
  for each row execute function public.limit_clip_comment_rate();

alter table public.user_profiles enable row level security;
alter table public.clips enable row level security;
alter table public.clip_likes enable row level security;
alter table public.clip_comments enable row level security;

drop policy if exists "Users can read their own profile" on public.user_profiles;
create policy "Users can read their own profile"
  on public.user_profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "Members can read approved clips and owners can read their own" on public.clips;
drop policy if exists "Public can read approved clips and owners can read their own" on public.clips;
drop policy if exists "Clips are public to read" on public.clips;
create policy "Members can read approved clips and owners can read their own"
  on public.clips for select to authenticated
  using (
    (select public.is_registered_user())
    and (status = 'approved' or owner_id = (select auth.uid()) or (select public.is_mos_admin()))
  );

drop policy if exists "Owners can create uploading clips" on public.clips;
drop policy if exists "Users can add their own clips" on public.clips;
create policy "Owners can create uploading clips"
  on public.clips for insert to authenticated
  with check ((select public.is_registered_user()) and owner_id = (select auth.uid()) and status = 'uploading');

drop policy if exists "Owners can submit completed uploads" on public.clips;
create policy "Owners can submit completed uploads"
  on public.clips for update to authenticated
  using ((select public.is_registered_user()) and owner_id = (select auth.uid()) and status = 'uploading')
  with check ((select public.is_registered_user()) and owner_id = (select auth.uid()) and status = 'pending');

drop policy if exists "Admins can moderate clips" on public.clips;
create policy "Admins can moderate clips"
  on public.clips for update to authenticated
  using ((select public.is_mos_admin()))
  with check ((select public.is_mos_admin()));

drop policy if exists "Owners or admins can delete clips" on public.clips;
drop policy if exists "Users can delete their own clips" on public.clips;
create policy "Owners or admins can delete clips"
  on public.clips for delete to authenticated
  using (((select public.is_registered_user()) and owner_id = (select auth.uid())) or (select public.is_mos_admin()));

drop policy if exists "Likes are visible on approved clips" on public.clip_likes;
drop policy if exists "Users can read their own likes and admins can review likes" on public.clip_likes;
create policy "Users can read their own likes and admins can review likes"
  on public.clip_likes for select to authenticated
  using (((select public.is_registered_user()) and user_id = (select auth.uid())) or (select public.is_mos_admin()));

drop policy if exists "Signed-in users can like approved clips" on public.clip_likes;
create policy "Signed-in users can like approved clips"
  on public.clip_likes for insert to authenticated
  with check (
    (select public.is_registered_user())
    and
    user_id = (select auth.uid())
    and exists (select 1 from public.clips where id = clip_id and status = 'approved')
  );

drop policy if exists "Users can remove their own likes" on public.clip_likes;
create policy "Users can remove their own likes"
  on public.clip_likes for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Comments are visible on approved clips" on public.clip_comments;
drop policy if exists "Comments are visible to signed-in members on approved clips" on public.clip_comments;
create policy "Comments are visible to signed-in members on approved clips"
  on public.clip_comments for select to authenticated
  using (
    (select public.is_registered_user())
    and (exists (select 1 from public.clips where id = clip_id and status = 'approved')
      or (select public.is_mos_admin()))
  );

drop policy if exists "Signed-in users can comment on approved clips" on public.clip_comments;
create policy "Signed-in users can comment on approved clips"
  on public.clip_comments for insert to authenticated
  with check (
    (select public.is_registered_user())
    and
    user_id = (select auth.uid())
    and exists (select 1 from public.clips where id = clip_id and status = 'approved')
  );

drop policy if exists "Comment owners and admins can delete comments" on public.clip_comments;
create policy "Comment owners and admins can delete comments"
  on public.clip_comments for delete to authenticated
  using (((select public.is_registered_user()) and user_id = (select auth.uid())) or (select public.is_mos_admin()));

revoke all on public.clips, public.clip_likes, public.clip_comments from anon;
grant select on public.clips, public.clip_likes, public.clip_comments to authenticated;
grant insert, update, delete on public.clips to authenticated;
grant select on public.user_profiles to authenticated;
grant select, insert, delete on public.clip_likes, public.clip_comments to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'clips',
  'clips',
  false,
  52428800,
  array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'video/ogg']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Clip videos are public to read" on storage.objects;
drop policy if exists "Approved clips and their owners can read videos" on storage.objects;
create policy "Approved clips and their owners can read videos"
  on storage.objects for select to authenticated
  using (
    (select public.is_registered_user())
    and
    bucket_id = 'clips'
    and exists (
      select 1 from public.clips
      where storage_path = name
        and (status = 'approved' or owner_id = (select auth.uid()) or (select public.is_mos_admin()))
    )
  );

drop policy if exists "Users can upload their own videos" on storage.objects;
drop policy if exists "Owners can upload files for their pending submission" on storage.objects;
create policy "Owners can upload files for their pending submission"
  on storage.objects for insert to authenticated
  with check (
    (select public.is_registered_user())
    and
    bucket_id = 'clips'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and exists (
      select 1 from public.clips
      where storage_path = name
        and owner_id = (select auth.uid())
        and status = 'uploading'
    )
  );

drop policy if exists "Users can delete their own videos" on storage.objects;
drop policy if exists "Owners and admins can delete clip videos" on storage.objects;
create policy "Owners and admins can delete clip videos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'clips'
    and (
      (storage.foldername(name))[1] = (select auth.uid()::text)
      or (select public.is_mos_admin())
    )
  );