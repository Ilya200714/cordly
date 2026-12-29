import { supabase } from "@/lib/supabase";

// Публичный VAPID-ключ Cordly (приватный лежит только в секретах Supabase/Vercel).
// Можно переопределить переменной NEXT_PUBLIC_VAPID_PUBLIC_KEY.
export const VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
  "BASBl68TW2P-2KJe45WBKt2bpyhwj5Q-swCD4MuoJl5YiUrl_D4pQ4U9823HJkN8zHAbf1VEYs_nN3o_erYVfLU";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export async function isPushSubscribed(): Promise<boolean> {
  if (!isPushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return !!sub;
  } catch {
    return false;
  }
}

/** Включает серверные пуши (работают при закрытом браузере через Edge Function) */
export async function subscribeToPush(): Promise<void> {
  if (!isPushSupported()) throw new Error("Этот браузер не поддерживает Web Push");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Разрешение на уведомления не выдано");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
    });
  }
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error("Сначала войди в аккаунт");
  const json = sub.toJSON();
  const key = (json.keys ?? {}) as { p256dh?: string; auth?: string };
  if (!key.p256dh || !key.auth) throw new Error("Браузер не вернул ключи подписки");
  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      user_id: uid,
      endpoint: sub.endpoint,
      p256dh: key.p256dh,
      auth: key.auth,
    },
    { onConflict: "endpoint" }
  );
  if (error)
    throw new Error(
      `Не удалось сохранить подписку (выполни upgrade_v7.sql): ${error.message}`
    );
}

/** Выключает серверные пуши */
export async function unsubscribeFromPush(): Promise<void> {
  if (!isPushSupported()) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => {});
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (uid) {
    await supabase
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint)
      .eq("user_id", uid);
  }
}
