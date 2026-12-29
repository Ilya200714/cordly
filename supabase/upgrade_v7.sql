-- ============================================================
-- Cordly v7: аудит, события, вебхуки, верификация, пуши,
-- напоминания, запланированные сообщения, стикеры, активность
-- Запускать в Supabase SQL Editor ПОСЛЕ upgrade_v6.sql (идемпотентно)
-- ============================================================

-- 1) Активность в профиле («Играю в CS2») + уровень верификации сервера
alter table public.profiles
  add column if not exists activity_text text;

alter table public.servers
  add column if not exists verification_level int not null default 0;

-- Проверка верификации: 0 = все, 1 = участник 7+ дней, 2 = участник 30+ дней.
-- Владелец и администраторы проходят всегда.
create or replace function public.passes_verification(p_server_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.has_server_permission(p_server_id, p_user_id, 'administrator')
    or coalesce((select verification_level from public.servers where id = p_server_id), 0) = 0
    or (
      coalesce((select verification_level from public.servers where id = p_server_id), 0) = 1
      and exists (
        select 1 from public.server_members m
        where m.server_id = p_server_id and m.user_id = p_user_id
          and m.joined_at < now() - interval '7 days'
      )
    )
    or (
      coalesce((select verification_level from public.servers where id = p_server_id), 0) >= 2
      and exists (
        select 1 from public.server_members m
        where m.server_id = p_server_id and m.user_id = p_user_id
          and m.joined_at < now() - interval '30 days'
      )
    );
$$;
grant execute on function public.passes_verification(uuid, uuid) to authenticated;

-- Встраиваем проверку в политику отправки сообщений
drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own" on public.messages
  for insert to authenticated
  with check (
    auth.uid() = author_id
    and not public.is_server_muted(
      (select server_id from public.channels c where c.id = channel_id),
      auth.uid()
    )
    and public.passes_verification(
      (select server_id from public.channels c where c.id = channel_id),
      auth.uid()
    )
  );

-- 2) Журнал аудита сервера
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_id uuid,
  target_name text,
  details text,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_server_created
  on public.audit_log(server_id, created_at desc);
alter table public.audit_log enable row level security;

drop policy if exists "audit_select_member" on public.audit_log;
create policy "audit_select_member" on public.audit_log
  for select to authenticated
  using (
    server_id in (select server_id from public.server_members where user_id = auth.uid())
    or exists (select 1 from public.servers s where s.id = server_id and s.owner_id = auth.uid())
  );
drop policy if exists "audit_insert_actor" on public.audit_log;
create policy "audit_insert_actor" on public.audit_log
  for insert to authenticated
  with check (
    auth.uid() = actor_id
    and (
      server_id in (select server_id from public.server_members where user_id = auth.uid())
      or exists (select 1 from public.servers s where s.id = server_id and s.owner_id = auth.uid())
    )
  );

-- 3) События сервера
create table if not exists public.server_events (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid references public.channels(id) on delete set null,
  title text not null,
  description text not null default '',
  starts_at timestamptz not null,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists idx_events_server_starts
  on public.server_events(server_id, starts_at);
alter table public.server_events enable row level security;

drop policy if exists "events_select_member" on public.server_events;
create policy "events_select_member" on public.server_events
  for select to authenticated
  using (
    server_id in (select server_id from public.server_members where user_id = auth.uid())
    or exists (select 1 from public.servers s where s.id = server_id and s.owner_id = auth.uid())
  );
drop policy if exists "events_insert_member" on public.server_events;
create policy "events_insert_member" on public.server_events
  for insert to authenticated
  with check (
    auth.uid() = created_by
    and (
      server_id in (select server_id from public.server_members where user_id = auth.uid())
      or exists (select 1 from public.servers s where s.id = server_id and s.owner_id = auth.uid())
    )
  );
drop policy if exists "events_update_own_or_manage" on public.server_events;
create policy "events_update_own_or_manage" on public.server_events
  for update to authenticated
  using (
    auth.uid() = created_by
    or public.has_server_permission(server_id, auth.uid(), 'manage_server')
  )
  with check (
    auth.uid() = created_by
    or public.has_server_permission(server_id, auth.uid(), 'manage_server')
  );
drop policy if exists "events_delete_own_or_manage" on public.server_events;
create policy "events_delete_own_or_manage" on public.server_events
  for delete to authenticated
  using (
    auth.uid() = created_by
    or public.has_server_permission(server_id, auth.uid(), 'manage_server')
  );

-- 4) Вебхуки: POST /api/webhook/<token> постит сообщение в канал
create table if not exists public.webhooks (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  name text not null default 'Webhook',
  token uuid not null unique default gen_random_uuid(),
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists idx_webhooks_server on public.webhooks(server_id);
alter table public.webhooks enable row level security;

drop policy if exists "webhooks_select_manage" on public.webhooks;
create policy "webhooks_select_manage" on public.webhooks
  for select to authenticated
  using (public.has_server_permission(server_id, auth.uid(), 'manage_server'));
drop policy if exists "webhooks_insert_manage" on public.webhooks;
create policy "webhooks_insert_manage" on public.webhooks
  for insert to authenticated
  with check (
    auth.uid() = created_by
    and public.has_server_permission(server_id, auth.uid(), 'manage_server')
  );
drop policy if exists "webhooks_delete_manage" on public.webhooks;
create policy "webhooks_delete_manage" on public.webhooks
  for delete to authenticated
  using (public.has_server_permission(server_id, auth.uid(), 'manage_server'));

create or replace function public.post_webhook_message(p_token uuid, p_content text, p_username text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  wh public.webhooks;
  new_id uuid;
  author_id uuid;
  author_name text;
begin
  select * into wh from public.webhooks w where w.token = p_token;
  if not found then
    raise exception 'webhook not found';
  end if;
  if p_content is null or trim(p_content) = '' then
    raise exception 'empty content';
  end if;
  author_id := wh.created_by;
  author_name := nullif(trim(coalesce(p_username, '')), '');
  insert into public.messages (channel_id, author_id, content)
  values (
    wh.channel_id,
    author_id,
    left(
      case when author_name is not null
        then '**' || author_name || ':** ' || trim(p_content)
        else trim(p_content)
      end,
      2000
    )
  )
  returning id into new_id;
  return new_id;
end;
$$;
grant execute on function public.post_webhook_message(uuid, text, text) to anon, authenticated;

-- 5) Подписки на Web Push (для Edge Function, уведомления при закрытом браузере)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_push_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;

drop policy if exists "push_own_all" on public.push_subscriptions;
create policy "push_own_all" on public.push_subscriptions
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 6) Напоминания о сообщениях и событиях (клиентский поллер показывает уведомление)
create table if not exists public.message_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  remind_at timestamptz not null,
  title text not null default 'Cordly',
  body text not null default '',
  url text not null default '/',
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_reminders_user_due
  on public.message_reminders(user_id, remind_at) where not done;
alter table public.message_reminders enable row level security;

drop policy if exists "reminders_own_all" on public.message_reminders;
create policy "reminders_own_all" on public.message_reminders
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 7) Запланированные сообщения (клиент отправляет, когда срок наступает и вкладка открыта)
create table if not exists public.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  server_id uuid references public.servers(id) on delete cascade,
  channel_id uuid references public.channels(id) on delete cascade,
  receiver_id uuid references public.profiles(id) on delete cascade,
  content text not null,
  send_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_scheduled_user_due
  on public.scheduled_messages(user_id, send_at);
alter table public.scheduled_messages enable row level security;

drop policy if exists "scheduled_own_all" on public.scheduled_messages;
create policy "scheduled_own_all" on public.scheduled_messages
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 8) Стикеры пользователей (файлы — в бакете chat-images/stickers/…)
create table if not exists public.stickers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null default 'Стикер',
  url text not null,
  created_at timestamptz not null default now()
);
alter table public.stickers enable row level security;

drop policy if exists "stickers_select_auth" on public.stickers;
create policy "stickers_select_auth" on public.stickers
  for select to authenticated
  using (true);
drop policy if exists "stickers_insert_own" on public.stickers;
create policy "stickers_insert_own" on public.stickers
  for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists "stickers_delete_own" on public.stickers;
create policy "stickers_delete_own" on public.stickers
  for delete to authenticated
  using (auth.uid() = user_id);

-- 9) Гранты (без них RLS не спасает от permission denied)
grant select, insert on public.audit_log to authenticated;
grant select, insert, update, delete on public.server_events to authenticated;
grant select, insert, delete on public.webhooks to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.message_reminders to authenticated;
grant select, insert, update, delete on public.scheduled_messages to authenticated;
grant select, insert, delete on public.stickers to authenticated;

-- 10) Realtime для событий и стикеров (если ещё не в публикации)
do $$
begin
  begin
    alter publication supabase_realtime add table public.server_events;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.stickers;
  exception when duplicate_object then null;
  end;
end;
$$;
