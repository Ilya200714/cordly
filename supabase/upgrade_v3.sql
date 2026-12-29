-- ============================================================
-- Cordly v3 — приватные серверы (server_members)
-- ВЫПОЛНИТЬ в Supabase → SQL Editor → New query → Run
-- ПОСЛЕ schema.sql и upgrade_v2.sql
--
-- Что меняет:
--  • Сервер виден ТОЛЬКО владельцу и тем, кто вступил по приглашению.
--  • Чужие серверы больше НЕ появляются в левой колонке.
--  • Каналы и сообщения тоже закрыты по участию в сервере.
-- ============================================================

-- 1. Таблица участников серверов
create table if not exists public.server_members (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.servers(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  joined_at  timestamptz not null default now(),
  unique (server_id, user_id)
);

alter table public.server_members enable row level security;

grant select, insert, delete on table public.server_members to authenticated;

-- Видеть можно только СВОИ записи об участии (без рекурсии в политиках)
drop policy if exists "members_select" on public.server_members;
create policy "members_select" on public.server_members
  for select to authenticated
  using ( user_id = auth.uid() );

-- Вступить в сервер можно только ЗА СЕБЯ (например, по invite-ссылке)
drop policy if exists "members_insert_self" on public.server_members;
create policy "members_insert_self" on public.server_members
  for insert to authenticated
  with check ( user_id = auth.uid() );

-- Покинуть сервер можно самому; владелец может убрать любого
drop policy if exists "members_delete_self_or_owner" on public.server_members;
create policy "members_delete_self_or_owner" on public.server_members
  for delete to authenticated
  using (
    user_id = auth.uid()
    or server_id in (select id from public.servers where owner_id = auth.uid())
  );

-- 2. Владельцы существующих серверов становятся участниками автоматически
insert into public.server_members (server_id, user_id)
select id, owner_id from public.servers
on conflict (server_id, user_id) do nothing;

-- 3. Серверы: видят только владелец и участники
drop policy if exists "servers_select" on public.servers;
create policy "servers_select" on public.servers
  for select to authenticated
  using (
    owner_id = auth.uid()
    or id in (select server_id from public.server_members where user_id = auth.uid())
  );

-- 4. Каналы: видны/создаются только участниками сервера
drop policy if exists "channels_select" on public.channels;
create policy "channels_select" on public.channels
  for select to authenticated
  using (
    server_id in (select server_id from public.server_members where user_id = auth.uid())
  );

drop policy if exists "channels_insert" on public.channels;
create policy "channels_insert" on public.channels
  for insert to authenticated
  with check (
    server_id in (select server_id from public.server_members where user_id = auth.uid())
  );

-- 5. Сообщения: видны только участникам сервера канала
drop policy if exists "messages_select" on public.messages;
create policy "messages_select" on public.messages
  for select to authenticated
  using (
    channel_id in (
      select c.id from public.channels c
      where c.server_id in (select server_id from public.server_members where user_id = auth.uid())
    )
  );

-- 6. Поиск сервера по invite-коду (SECURITY DEFINER — нужно, чтобы
--    НЕ участник мог открыть ссылку-приглашение и вступить)
create or replace function public.server_by_invite(code text)
returns setof public.servers
language sql
security definer
set search_path = public
as $$
  select * from public.servers where invite_code = code limit 1;
$$;

grant execute on function public.server_by_invite(text) to authenticated;

-- 7. Realtime для участников (FULL — чтобы в DELETE приходил user_id/server_id)
alter publication supabase_realtime add table public.server_members;
alter table public.server_members replica identity full;
