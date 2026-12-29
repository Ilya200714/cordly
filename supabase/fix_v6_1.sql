-- ============================================================
-- Cordly fix v6.1 — права на UPDATE (лечит ошибку сохранения
-- серверного ника: "permission denied for table server_members")
-- ВЫПОЛНИТЬ в Supabase → SQL Editor → New query → Run
-- Это безопасно запускать поверх upgrade_v6.sql.
-- ============================================================

-- Главное: участникам сервера разрешаем UPDATE (роль, мут, ник)
grant update on table public.server_members to authenticated;

-- Заодно убеждаемся, что у остальных таблиц полный доступ есть
-- (реакции, опросы, закрепы, баннер сервера — всё это UPDATE-операции)
grant select, insert, update, delete on table public.messages to authenticated;
grant select, insert, update, delete on table public.direct_messages to authenticated;
grant select, insert, update, delete on table public.servers to authenticated;
grant select, insert, update, delete on table public.channels to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant update on table public.server_roles to authenticated;

-- На всякий случай пересоздаём политику обновления участников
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
