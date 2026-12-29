-- ============================================================
-- Cordly v6 — роли и модерация, закрепы/опросы/треды, профили,
-- заметки, блокировки, сохранённое, эмодзи сервера, лимиты инвайтов
-- ВЫПОЛНИТЬ в Supabase → SQL Editor → New query → Run
-- ПОСЛЕ schema.sql, upgrade_v2.sql … upgrade_v5.sql
-- ============================================================

-- ---------- 1. Новые колонки ----------
alter table public.profiles
  add column if not exists bio text not null default '',
  add column if not exists banner_url text;

alter table public.servers
  add column if not exists banner_url text,
  add column if not exists welcome_text text not null default '',
  add column if not exists rules_text text not null default '',
  add column if not exists invite_max_uses int,
  add column if not exists invite_expires_at timestamptz,
  add column if not exists invite_uses int not null default 0;

alter table public.channels
  add column if not exists category text not null default '',
  add column if not exists slowmode int not null default 0;

alter table public.messages
  add column if not exists pinned boolean not null default false,
  add column if not exists poll jsonb,
  add column if not exists thread_root_id uuid references public.messages(id) on delete cascade;

alter table public.direct_messages
  add column if not exists pinned boolean not null default false,
  add column if not exists poll jsonb;

-- ---------- 2. Роли сервера ----------
create table if not exists public.server_roles (
  id          uuid primary key default gen_random_uuid(),
  server_id   uuid not null references public.servers(id) on delete cascade,
  name        text not null,
  color       text not null default '',
  permissions text[] not null default '{}',
  position    int not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists idx_server_roles_server on public.server_roles(server_id);

-- роль участника + мьют + серверный никнейм
alter table public.server_members
  add column if not exists role_id uuid references public.server_roles(id) on delete set null,
  add column if not exists muted_until timestamptz,
  add column if not exists nickname text not null default '';

-- базовая роль @everyone для существующих серверов
insert into public.server_roles (server_id, name, permissions)
select s.id, '@everyone', '{}'
from public.servers s
where not exists (select 1 from public.server_roles r where r.server_id = s.id);

-- ---------- 3. Баны сервера ----------
create table if not exists public.server_bans (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.servers(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  reason     text not null default '',
  banned_by  uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (server_id, user_id)
);

-- ---------- 4. Заметки о пользователях, блокировки, сохранённое ----------
create table if not exists public.user_notes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  target_id  uuid not null references auth.users(id) on delete cascade,
  note       text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, target_id)
);

create table if not exists public.user_blocks (
  id         uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.saved_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('message', 'dm')),
  ref_id      uuid not null,
  channel_id  uuid,
  dm_user_id  uuid,
  content     text not null default '',
  author_name text not null default '',
  created_at  timestamptz not null default now(),
  unique (user_id, ref_id)
);

-- ---------- 5. Кастомные эмодзи сервера ----------
create table if not exists public.server_emojis (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.servers(id) on delete cascade,
  name       text not null,
  url        text not null,
  created_at timestamptz not null default now(),
  unique (server_id, name)
);

-- ---------- 6. Функции прав ----------
create or replace function public.has_server_permission(p_server_id uuid, p_user_id uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (select 1 from public.servers s where s.id = p_server_id and s.owner_id = p_user_id)
    or exists (
      select 1
      from public.server_members m
      join public.server_roles r on r.id = m.role_id and r.server_id = m.server_id
      where m.server_id = p_server_id and m.user_id = p_user_id
        and (r.permissions @> array['administrator'] or r.permissions @> array[p_perm])
    );
$$;
grant execute on function public.has_server_permission(uuid, uuid, text) to authenticated;

create or replace function public.is_banned(p_server_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.server_bans b
    where b.server_id = p_server_id and b.user_id = p_user_id
  );
$$;
grant execute on function public.is_banned(uuid, uuid) to authenticated;

create or replace function public.is_server_muted(p_server_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.server_members m
    where m.server_id = p_server_id and m.user_id = p_user_id
      and m.muted_until is not null and m.muted_until > now()
  );
$$;
grant execute on function public.is_server_muted(uuid, uuid) to authenticated;

-- Инвайт с лимитами: возвращает сервер, только если инвайт ещё жив и ты не забанен
create or replace function public.use_server_invite(code text)
returns setof public.servers
language plpgsql
security definer
set search_path = public
as $$
declare
  srv public.servers;
begin
  select * into srv from public.servers where invite_code = code limit 1;
  if not found then return; end if;
  if srv.invite_expires_at is not null and srv.invite_expires_at < now() then return; end if;
  if srv.invite_max_uses is not null and srv.invite_uses >= srv.invite_max_uses then return; end if;
  if public.is_banned(srv.id, auth.uid()) then return; end if;
  update public.servers
    set invite_uses = coalesce(invite_uses, 0) + 1
    where id = srv.id
    returning * into srv;
  return next srv;
  return;
end;
$$;
grant execute on function public.use_server_invite(text) to authenticated;

-- ---------- 7. RLS: роли, баны, эмодзи ----------
alter table public.server_roles enable row level security;
alter table public.server_bans enable row level security;
alter table public.user_notes enable row level security;
alter table public.user_blocks enable row level security;
alter table public.saved_items enable row level security;
alter table public.server_emojis enable row level security;

grant select, insert, update, delete on public.server_roles to authenticated;
grant select, insert, delete on public.server_bans to authenticated;
grant select, insert, update, delete on public.user_notes to authenticated;
grant select, insert, delete on public.user_blocks to authenticated;
grant select, insert, delete on public.saved_items to authenticated;
grant select, insert, delete on public.server_emojis to authenticated;

drop policy if exists "roles_select" on public.server_roles;
create policy "roles_select" on public.server_roles
  for select to authenticated
  using (public.is_server_member(server_id, auth.uid()));

drop policy if exists "roles_write" on public.server_roles;
create policy "roles_write" on public.server_roles
  for insert to authenticated
  with check (public.has_server_permission(server_id, auth.uid(), 'manage_roles')
    or public.has_server_permission(server_id, auth.uid(), 'manage_server'));

drop policy if exists "roles_update" on public.server_roles;
create policy "roles_update" on public.server_roles
  for update to authenticated
  using (public.has_server_permission(server_id, auth.uid(), 'manage_roles')
    or public.has_server_permission(server_id, auth.uid(), 'manage_server'))
  with check (public.has_server_permission(server_id, auth.uid(), 'manage_roles')
    or public.has_server_permission(server_id, auth.uid(), 'manage_server'));

drop policy if exists "roles_delete" on public.server_roles;
create policy "roles_delete" on public.server_roles
  for delete to authenticated
  using (public.has_server_permission(server_id, auth.uid(), 'manage_roles')
    or public.has_server_permission(server_id, auth.uid(), 'manage_server'));

drop policy if exists "bans_select" on public.server_bans;
create policy "bans_select" on public.server_bans
  for select to authenticated
  using (user_id = auth.uid() or public.is_server_member(server_id, auth.uid()));

drop policy if exists "bans_insert" on public.server_bans;
create policy "bans_insert" on public.server_bans
  for insert to authenticated
  with check (public.has_server_permission(server_id, auth.uid(), 'ban_members')
    or public.has_server_permission(server_id, auth.uid(), 'manage_server'));

drop policy if exists "bans_delete" on public.server_bans;
create policy "bans_delete" on public.server_bans
  for delete to authenticated
  using (public.has_server_permission(server_id, auth.uid(), 'ban_members')
    or public.has_server_permission(server_id, auth.uid(), 'manage_server'));

drop policy if exists "emojis_select" on public.server_emojis;
create policy "emojis_select" on public.server_emojis
  for select to authenticated
  using (public.is_server_member(server_id, auth.uid()));

drop policy if exists "emojis_insert" on public.server_emojis;
create policy "emojis_insert" on public.server_emojis
  for insert to authenticated
  with check (public.has_server_permission(server_id, auth.uid(), 'manage_server'));

drop policy if exists "emojis_delete" on public.server_emojis;
create policy "emojis_delete" on public.server_emojis
  for delete to authenticated
  using (public.has_server_permission(server_id, auth.uid(), 'manage_server'));

-- ---------- 8. RLS: заметки / блоки / сохранённое — только свои записи ----------
drop policy if exists "notes_own" on public.user_notes;
create policy "notes_own" on public.user_notes
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "blocks_own" on public.user_blocks;
create policy "blocks_own" on public.user_blocks
  for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

drop policy if exists "saved_own" on public.saved_items;
create policy "saved_own" on public.saved_items
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- 9. RLS: существующие таблицы — новые права ----------

-- Права на UPDATE: без них роль/ник/мут не сохранятся ("permission denied")
grant update on table public.server_members to authenticated;
grant select, insert, update, delete on table public.messages to authenticated;
grant select, insert, update, delete on table public.direct_messages to authenticated;
grant select, insert, update, delete on table public.servers to authenticated;
grant select, insert, update, delete on table public.channels to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant update on table public.server_roles to authenticated;

-- Сервер можно редактировать владельцу или админу с manage_server
-- (баннер, правила, лимиты инвайта)
drop policy if exists "servers_update_owner" on public.servers;
create policy "servers_update_owner" on public.servers
  for update to authenticated
  using (
    owner_id = auth.uid()
    or public.has_server_permission(id, auth.uid(), 'manage_server')
  )
  with check (
    owner_id = auth.uid()
    or public.has_server_permission(id, auth.uid(), 'manage_server')
  );

-- Участника можно кикнуть владельцу или модератору с kick_members
drop policy if exists "members_delete_self_or_owner" on public.server_members;
create policy "members_delete_self_or_owner" on public.server_members
  for delete to authenticated
  using (user_id = auth.uid()
    or server_id in (select id from public.servers where owner_id = auth.uid())
    or public.has_server_permission(server_id, auth.uid(), 'kick_members'));

-- Роль/мут/ник можно менять владельцу, manage_roles или себе (ник)
drop policy if exists "members_update" on public.server_members;
create policy "members_update" on public.server_members
  for update to authenticated
  using (user_id = auth.uid()
    or public.has_server_permission(server_id, auth.uid(), 'manage_roles')
    or public.has_server_permission(server_id, auth.uid(), 'mute_members')
    or public.has_server_permission(server_id, auth.uid(), 'manage_server'))
  with check (user_id = auth.uid()
    or public.has_server_permission(server_id, auth.uid(), 'manage_roles')
    or public.has_server_permission(server_id, auth.uid(), 'mute_members')
    or public.has_server_permission(server_id, auth.uid(), 'manage_server'));

-- Вступать нельзя, если ты забанен на этом сервере
drop policy if exists "members_insert_member" on public.server_members;
create policy "members_insert_member" on public.server_members
  for insert to authenticated
  with check (
    (user_id = auth.uid()
      or public.is_server_member(server_id, auth.uid()))
    and not public.is_banned(server_id, user_id)
  );

-- Каналы создаёт владелец или участник с manage_channels
drop policy if exists "channels_insert" on public.channels;
create policy "channels_insert" on public.channels
  for insert to authenticated
  with check (
    server_id in (select id from public.servers where owner_id = auth.uid())
    or public.has_server_permission(server_id, auth.uid(), 'manage_channels')
  );

-- Отправлять сообщения нельзя, пока ты в муте (тайм-аут)
drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own" on public.messages
  for insert to authenticated
  with check (
    auth.uid() = author_id
    and not public.is_server_muted(
      (select server_id from public.channels c where c.id = channel_id),
      auth.uid()
    )
  );

-- Участники сервера могут обновлять сообщения (реакции, опросы, закрепы)
drop policy if exists "messages_update_member" on public.messages;
create policy "messages_update_member" on public.messages
  for update to authenticated
  using (
    channel_id in (
      select c.id from public.channels c
      where c.server_id in (select server_id from public.server_members where user_id = auth.uid())
    )
    or channel_id in (
      select c.id from public.channels c
      join public.servers s on s.id = c.server_id
      where s.owner_id = auth.uid()
    )
  )
  with check (
    channel_id in (
      select c.id from public.channels c
      where c.server_id in (select server_id from public.server_members where user_id = auth.uid())
    )
    or channel_id in (
      select c.id from public.channels c
      join public.servers s on s.id = c.server_id
      where s.owner_id = auth.uid()
    )
  );

-- Удалять чужие сообщения может модератор с delete_messages
drop policy if exists "messages_delete_moderator" on public.messages;
create policy "messages_delete_moderator" on public.messages
  for delete to authenticated
  using (
    public.has_server_permission(
      (select server_id from public.channels c where c.id = channel_id),
      auth.uid(),
      'delete_messages'
    )
  );

-- ---------- 10. Realtime ----------
alter publication supabase_realtime add table public.server_roles;
alter publication supabase_realtime add table public.server_bans;
alter publication supabase_realtime add table public.user_notes;
alter publication supabase_realtime add table public.user_blocks;
alter publication supabase_realtime add table public.saved_items;
alter publication supabase_realtime add table public.server_emojis;
alter table public.server_roles replica identity full;
alter table public.server_bans replica identity full;
alter table public.user_notes replica identity full;
alter table public.user_blocks replica identity full;
alter table public.saved_items replica identity full;
alter table public.server_emojis replica identity full;
