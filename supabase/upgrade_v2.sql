-- ============================================================
-- Cordly v2 Upgrade: Reactions, Image Attachments, Invites & DM
-- Вставьте в Supabase -> SQL Editor -> New query -> Run
-- ============================================================

-- 1. Reactions & image_url on messages + avatar_url on profiles
alter table public.profiles add column if not exists avatar_url text;
alter table public.messages add column if not exists image_url text;
alter table public.messages add column if not exists reactions jsonb not null default '{}'::jsonb;

-- 2. Server invite codes
alter table public.servers add column if not exists invite_code text unique;
update public.servers
  set invite_code = substr(md5(id::text || random()::text), 1, 8)
  where invite_code is null;

-- 3. Direct Messages (DM)
create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  content text not null,
  image_url text,
  reactions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_dm_pair on public.direct_messages(sender_id, receiver_id, created_at);

alter table public.direct_messages enable row level security;

drop policy if exists "dm_select_own" on public.direct_messages;
create policy "dm_select_own" on public.direct_messages
  for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = receiver_id);

drop policy if exists "dm_insert_own" on public.direct_messages;
create policy "dm_insert_own" on public.direct_messages
  for insert to authenticated
  with check (auth.uid() = sender_id);

drop policy if exists "dm_update_participants" on public.direct_messages;
create policy "dm_update_participants" on public.direct_messages
  for update to authenticated
  using (auth.uid() = sender_id or auth.uid() = receiver_id);

drop policy if exists "dm_delete_own" on public.direct_messages;
create policy "dm_delete_own" on public.direct_messages
  for delete to authenticated
  using (auth.uid() = sender_id);

grant select, insert, update, delete on table public.direct_messages to authenticated;
alter publication supabase_realtime add table public.direct_messages;

-- 4. Storage bucket for chat images (public read, authenticated upload)
insert into storage.buckets (id, name, public)
values ('chat-images', 'chat-images', true)
on conflict (id) do nothing;

drop policy if exists "chat_images_read" on storage.objects;
create policy "chat_images_read" on storage.objects
  for select using (bucket_id = 'chat-images');

drop policy if exists "chat_images_upload" on storage.objects;
create policy "chat_images_upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-images');
