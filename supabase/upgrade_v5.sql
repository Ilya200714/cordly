-- ============================================================
-- Cordly v5 — вступление по инвайту, добавление друзей на сервер, DM-звонки
-- ВЫПОЛНИТЬ в Supabase → SQL Editor → New query → Run
-- ПОСЛЕ schema.sql, upgrade_v2.sql, upgrade_v3.sql, upgrade_v4.sql
--
-- Что меняет:
--  1. Участник/владелец сервера может ДОБАВЛЯТЬ друзей на сервер
--     прямо из интерфейса (а не только по ссылке).
--  2. Участники сервера видят список его участников.
--  3. Появляется таблица call_signals — входящие DM-звонки (принято/отклонено).
-- ============================================================

-- 1. Проверка участия через SECURITY DEFINER (без рекурсии RLS)
create or replace function public.is_server_member(p_server_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (select 1 from public.servers s where s.id = p_server_id and s.owner_id = p_user_id)
    or exists (
      select 1 from public.server_members m
      where m.server_id = p_server_id and m.user_id = p_user_id
    );
$$;

grant execute on function public.is_server_member(uuid, uuid) to authenticated;

-- Видеть участников своего сервера могут все участники сервера
drop policy if exists "members_select" on public.server_members;
create policy "members_select" on public.server_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_server_member(server_id, auth.uid()));

-- Вступить можно за себя (по инвайту) ИЛИ добавить другого пользователя,
-- если ты сам являешься участником/владельцем этого сервера
drop policy if exists "members_insert_self" on public.server_members;
create policy "members_insert_member" on public.server_members
  for insert to authenticated
  with check (
    user_id = auth.uid()
    or public.is_server_member(server_id, auth.uid())
  );

-- 2. Поиск сервера по invite-коду (на случай, если v3 применялся частями)
create or replace function public.server_by_invite(code text)
returns setof public.servers
language sql
security definer
set search_path = public
as $$
  select * from public.servers where invite_code = code limit 1;
$$;

grant execute on function public.server_by_invite(text) to authenticated;

-- 3. Сигналы DM-звонков: calling → accepted / declined
create table if not exists public.call_signals (
  id          uuid primary key default gen_random_uuid(),
  caller_id   uuid not null references public.profiles(id) on delete cascade,
  callee_id   uuid not null references public.profiles(id) on delete cascade,
  room_name   text not null,
  status      text not null default 'calling' check (status in ('calling', 'accepted', 'declined')),
  created_at  timestamptz not null default now(),
  check (caller_id <> callee_id),
  unique (caller_id, callee_id)
);

alter table public.call_signals enable row level security;

grant select, insert, update, delete on table public.call_signals to authenticated;

drop policy if exists "call_signals_select" on public.call_signals;
create policy "call_signals_select" on public.call_signals
  for select to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid());

drop policy if exists "call_signals_insert" on public.call_signals;
create policy "call_signals_insert" on public.call_signals
  for insert to authenticated
  with check (caller_id = auth.uid() and caller_id <> callee_id);

drop policy if exists "call_signals_update" on public.call_signals;
create policy "call_signals_update" on public.call_signals
  for update to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid())
  with check (caller_id = auth.uid() or callee_id = auth.uid());

drop policy if exists "call_signals_delete" on public.call_signals;
create policy "call_signals_delete" on public.call_signals
  for delete to authenticated
  using (caller_id = auth.uid() or callee_id = auth.uid());

alter publication supabase_realtime add table public.call_signals;
alter table public.call_signals replica identity full;
