-- ============================================================
-- Cordly v4 — настоящие друзья (заявки, а не «все пользователи»)
-- ВЫПОЛНИТЬ в Supabase → SQL Editor → New query → Run
-- ПОСЛЕ schema.sql, upgrade_v2.sql, upgrade_v3.sql
--
-- Что меняет:
--  • Пользователь появляется в «Друзьях» ТОЛЬКО после заявки и принятия.
--  • Вкладка «Ожидание» показывает входящие заявки (принять/отклонить).
--  • Вкладка «Добавить в друзья» отправляет заявку по имени/username.
-- ============================================================

create table if not exists public.friendships (
  id            uuid primary key default gen_random_uuid(),
  requester_id  uuid not null references public.profiles(id) on delete cascade,
  addressee_id  uuid not null references public.profiles(id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at    timestamptz not null default now(),
  check (requester_id <> addressee_id),
  unique (requester_id, addressee_id)
);

create index if not exists idx_friendships_requester on public.friendships(requester_id);
create index if not exists idx_friendships_addressee on public.friendships(addressee_id);

alter table public.friendships enable row level security;

grant select, insert, update, delete on table public.friendships to authenticated;

-- Видеть свои заявки может только участник пары
drop policy if exists "friendships_select_participants" on public.friendships;
create policy "friendships_select_participants" on public.friendships
  for select to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

-- Заявку можно отправить только ОТ СВОЕГО имени
drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester" on public.friendships
  for insert to authenticated
  with check (requester_id = auth.uid() and requester_id <> addressee_id);

-- Статус (принять заявку) меняет только ПОЛУЧАТЕЛЬ
drop policy if exists "friendships_update_addressee" on public.friendships;
create policy "friendships_update_addressee" on public.friendships
  for update to authenticated
  using (addressee_id = auth.uid())
  with check (addressee_id = auth.uid());

-- Удалить/отменить заявку может любой участник пары
drop policy if exists "friendships_delete_participants" on public.friendships;
create policy "friendships_delete_participants" on public.friendships
  for delete to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

-- Realtime: заявки и принятия приходят без перезагрузки
alter publication supabase_realtime add table public.friendships;
alter table public.friendships replica identity full;
