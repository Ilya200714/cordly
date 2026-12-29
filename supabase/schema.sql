-- ============================================================
-- Cordly — Supabase Postgres Schema + RLS + Realtime
-- Вставьте этот SQL в Supabase -> SQL Editor -> New Query -> Run
-- ============================================================

-- 1. Profiles (автоматически создаётся при регистрации через Supabase Auth)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  display_name text not null,
  avatar_color text not null default '#5865f2',
  status text not null default 'online' check (status in ('online', 'idle', 'dnd', 'invisible')),
  custom_status text default '',
  created_at timestamptz not null default now()
);

-- 2. Servers
create table if not exists public.servers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short text not null default 'SR',
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 2b. Участники серверов (серверы приватные: видны владельцу и участникам)
create table if not exists public.server_members (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.servers(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  joined_at  timestamptz not null default now(),
  unique (server_id, user_id)
);

-- 3. Channels (text / voice)
create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null,
  type text not null default 'text' check (type in ('text', 'voice')),
  topic text default '',
  position int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_channels_server on public.channels(server_id, position);

-- 4. Messages
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text not null,
  edited boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_channel_created on public.messages(channel_id, created_at desc);

-- ============================================================
-- Триггер: создавать запись в profiles при регистрации пользователя
-- ============================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  base_name text;
  final_username text;
begin
  base_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    split_part(new.email, '@', 1),
    'user'
  );
  final_username := lower(regexp_replace(base_name, '[^a-zA-Z0-9_]', '', 'g')) || '_' || substr(new.id::text, 1, 6);

  insert into public.profiles (id, username, display_name, avatar_color)
  values (
    new.id,
    final_username,
    base_name,
    (array['#5865f2', '#23a55a', '#f0b232', '#f23f43', '#9b59b6', '#1abc9c'])[1 + floor(random() * 6)::int]
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================
-- Row Level Security (RLS)
-- ============================================================
alter table public.profiles enable row level security;
alter table public.servers enable row level security;
alter table public.server_members enable row level security;
alter table public.channels enable row level security;
alter table public.messages enable row level security;

-- Profiles: все авторизованные видят, редактируют только свой
create policy "profiles_select" on public.profiles
  for select to authenticated using (true);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = id);

-- Server members: свои записи видны; вступать можно только за себя
grant select, insert, delete on table public.server_members to authenticated;
create policy "members_select" on public.server_members
  for select to authenticated using (user_id = auth.uid());
create policy "members_insert_self" on public.server_members
  for insert to authenticated with check (user_id = auth.uid());
create policy "members_delete_self_or_owner" on public.server_members
  for delete to authenticated
  using (user_id = auth.uid()
    or server_id in (select id from public.servers where owner_id = auth.uid()));

-- Servers: видят только владелец и участники (приватные!)
create policy "servers_select" on public.servers
  for select to authenticated
  using (owner_id = auth.uid()
    or id in (select server_id from public.server_members where user_id = auth.uid()));
create policy "servers_insert" on public.servers
  for insert to authenticated with check (auth.uid() = owner_id);
create policy "servers_delete_owner" on public.servers
  for delete to authenticated using (auth.uid() = owner_id);

-- Channels: видят и создают только участники сервера
create policy "channels_select" on public.channels
  for select to authenticated
  using (server_id in (select server_id from public.server_members where user_id = auth.uid()));
create policy "channels_insert" on public.channels
  for insert to authenticated
  with check (server_id in (select server_id from public.server_members where user_id = auth.uid()));

-- Messages: видят участники сервера канала; отправляют от своего имени; правят/удаляют свои
create policy "messages_select" on public.messages
  for select to authenticated
  using (channel_id in (
    select c.id from public.channels c
    where c.server_id in (select server_id from public.server_members where user_id = auth.uid())
  ));
create policy "messages_insert_own" on public.messages
  for insert to authenticated with check (auth.uid() = author_id);
create policy "messages_update_own" on public.messages
  for update to authenticated using (auth.uid() = author_id);
create policy "messages_delete_own" on public.messages
  for delete to authenticated using (auth.uid() = author_id);

-- ============================================================
-- Supabase Realtime: включить публикацию изменений
-- ============================================================
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.servers;
alter publication supabase_realtime add table public.server_members;
alter table public.server_members replica identity full;
alter publication supabase_realtime add table public.channels;
alter publication supabase_realtime add table public.profiles;

-- Поиск сервера по invite-коду для вступления по ссылке
alter table public.servers add column if not exists invite_code text unique;
create or replace function public.server_by_invite(code text)
returns setof public.servers
language sql
security definer
set search_path = public
as $$
  select * from public.servers where invite_code = code limit 1;
$$;
grant execute on function public.server_by_invite(text) to authenticated;
