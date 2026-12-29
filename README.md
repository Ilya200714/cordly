# Cordly App (Next.js 14 + Supabase + LiveKit Cloud)

Реальный многопользовательский клон Discord без своего backend-сервера:
- **Auth + Postgres + Realtime:** Supabase (бесплатный тариф)
- **Голосовые каналы:** LiveKit Cloud (serverless выдача токенов через `/api/livekit/token`)
- **Хостинг:** Vercel

## 1. Настройка Supabase
1. Создайте бесплатный проект на https://supabase.com
2. Откройте **SQL Editor → New Query**, вставьте весь файл `supabase/schema.sql` и нажмите **Run**.
   Затем так же выполните `supabase/upgrade_v2.sql` (DM, реакции, картинки, invite-коды)
   и `supabase/upgrade_v3.sql` (ПРИВАТНЫЕ серверы: сервер виден только владельцу и участникам,
   вступление — по ссылке-приглашению). Для существующих проектов достаточно выполнить v2 и v3.
3. Откройте **Project Settings → API** и скопируйте:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public key` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. (Для быстрого теста) **Authentication → Providers → Email** — можно отключить **Confirm email**, чтобы новые пользователи сразу входили без письма.

## 2. Настройка LiveKit Cloud
1. Создайте бесплатный проект на https://cloud.livekit.io
2. Откройте **Settings → Keys** и создайте ключ. Скопируйте:
   - `WebSocket URL` → `NEXT_PUBLIC_LIVEKIT_URL`
   - `API Key` → `LIVEKIT_API_KEY`
   - `API Secret` → `LIVEKIT_API_SECRET`

## 3. Локальный запуск
```bash
cd cordly-app
cp .env.example .env.local
# Вставьте ключи из шагов 1 и 2 в .env.local
npm install
npm run dev
```
Откройте http://localhost:3000

## 4. Деплой на Vercel
1. Залейте папку `cordly-app` в GitHub-репозиторий.
2. Зайдите на https://vercel.com → **Add New → Project** → выберите репозиторий.
3. В **Environment Variables** добавьте все 5 переменных из `.env.example`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `LIVEKIT_API_KEY`
   - `LIVEKIT_API_SECRET`
   - `NEXT_PUBLIC_LIVEKIT_URL`
4. Нажмите **Deploy**. После деплоя дайте ссылку друзьям — они смогут регистрироваться, общаться в realtime и заходить в голосовые каналы.
