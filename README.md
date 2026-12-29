# Cordly App (Next.js 14 + Supabase + LiveKit Cloud)

Реальный многопользовательский клон Discord без своего backend-сервера:
- **Auth + Postgres + Realtime:** Supabase (бесплатный тариф)
- **Голосовые каналы и DM-звонки:** WebRTC mesh напрямую между браузерами,
  сигналинг (presence/SDP/ICE) — через Supabase Realtime. Внешний голосовой
  провайдер не нужен: работает даже там, где провайдер блокирует `*.livekit.cloud`.
- **Хостинг:** Vercel

## 1. Настройка Supabase
1. Создайте бесплатный проект на https://supabase.com
2. Откройте **SQL Editor → New Query**, вставьте весь файл `supabase/schema.sql` и нажмите **Run**.
   Затем так же выполните `supabase/upgrade_v2.sql` (DM, реакции, картинки, invite-коды)
   и `supabase/upgrade_v3.sql` (ПРИВАТНЫЕ серверы: сервер виден только владельцу и участникам,
   вступление — по ссылке-приглашению), затем `supabase/upgrade_v4.sql` (настоящие друзья:
   заявки во вкладках «Ожидание»/«Добавить в друзья», автоматически в друзья никто не попадает),
   затем `supabase/upgrade_v5.sql` (участник сервера может добавлять друзей на сервер прямо из
   интерфейса, вступление по инвайту работает у новичков без серверов, входящие DM-звонки).
   Для существующих проектов выполните v4 и v5.
3. Откройте **Project Settings → API** и скопируйте:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public key` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. (Для быстрого теста) **Authentication → Providers → Email** — можно отключить **Confirm email**, чтобы новые пользователи сразу входили без письма.

## 2. Голос
Ничего настраивать не нужно: голосовые каналы и DM-звонки работают через
WebRTC mesh (сигналинг — Supabase Realtime, медиа — напрямую между
браузерами через STUN/TURN). Переменные LiveKit в `.env.local` больше не
требуются и не используются.

## 3. Локальный запуск
```bash
cd cordly-app
cp .env.example .env.local
# Вставьте ключи Supabase из шага 1 в .env.local
npm install
npm run dev
```
Откройте http://localhost:3000

## 4. Деплой на Vercel
1. Залейте папку `cordly-app` в GitHub-репозиторий.
2. Зайдите на https://vercel.com → **Add New → Project** → выберите репозиторий.
3. В **Environment Variables** добавьте переменные Supabase из `.env.example`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   (старые LiveKit-переменные можно удалить — они больше не используются)
4. Нажмите **Deploy**. После деплоя дайте друзьям **публичную ссылку проекта** (Production Domain вида `cordly.vercel.app`).
   ⚠️ Ссылка с `localhost:3000` у друга НЕ откроется (это адрес твоего компьютера). Также не используй preview-ссылки вида `cordly-xxx-git-...vercel.app` — на них может стоять Deployment Protection и друг увидит экран входа Vercel вместо Cordly.
   Рекомендуется также добавить переменную `NEXT_PUBLIC_APP_URL=https://твой-домен.vercel.app`, чтобы ссылки-приглашения всегда строились от публичного домена.
