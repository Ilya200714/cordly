// @ts-nocheck
// Cordly Web Push Edge Function.
// Вызывается Database Webhook'ом Supabase на INSERT в messages / direct_messages / call_signals.
// Рассылает настоящие браузерные пуши (работают при закрытом браузере).
//
// Секреты (Supabase → Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:твоя@почта)
// SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY подставляются автоматически.
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@cordly.app";

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
}

interface PushItem {
  userId: string;
  title: string;
  body: string;
  url: string;
  tag: string;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    });
  }
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
    return new Response(
      JSON.stringify({ error: "VAPID keys are not configured" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "bad json" }), { status: 400 });
  }
  const table: string = payload?.table ?? "";
  const record: any = payload?.record ?? {};

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );

  const items: PushItem[] = [];

  const profileName = async (id: string) => {
    const { data } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", id)
      .single();
    return data?.display_name ?? "Cordly";
  };

  try {
    if (table === "direct_messages" && record.receiver_id && record.sender_id) {
      const author = await profileName(record.sender_id);
      items.push({
        userId: record.receiver_id,
        title: author,
        body: String(record.content ?? "📷 изображение").slice(0, 140),
        url: "/",
        tag: `dm-${record.sender_id}`,
      });
    } else if (table === "call_signals" && record.status === "calling" && record.callee_id) {
      const caller = await profileName(record.caller_id);
      items.push({
        userId: record.callee_id,
        title: "📞 Входящий звонок",
        body: `${caller} звонит вам в Cordly`,
        url: "/",
        tag: `call-${record.caller_id}`,
      });
    } else if (table === "messages" && record.channel_id && record.author_id) {
      const { data: channel } = await supabase
        .from("channels")
        .select("id, name, server_id")
        .eq("id", record.channel_id)
        .single();
      if (channel) {
        const author = await profileName(record.author_id);
        const content = String(record.content ?? "");
        const lower = content.toLowerCase();
        const { data: members } = await supabase
          .from("server_members")
          .select("user_id")
          .eq("server_id", channel.server_id);
        const memberIds: string[] = (members ?? [])
          .map((m: any) => m.user_id)
          .filter((id: string) => id !== record.author_id);
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, username, display_name")
          .in("id", memberIds.length ? memberIds : ["00000000-0000-0000-0000-000000000000"]);
        const mentioned = (profiles ?? []).filter((p: any) => {
          const u = (p.username ?? "").toLowerCase();
          const d = (p.display_name ?? "").toLowerCase();
          return (
            (u && lower.includes("@" + u)) || (d && lower.includes("@" + d))
          );
        });
        const everyone = lower.includes("@everyone");
        const recipients = everyone
          ? memberIds
          : mentioned.map((p: any) => p.id);
        for (const uid of recipients.slice(0, 50)) {
          items.push({
            userId: uid,
            title: `#${channel.name}`,
            body: `${author}: ${content.slice(0, 120)}`,
            url: "/",
            tag: `ch-${channel.id}`,
          });
        }
      }
    }
  } catch (e) {
    console.error("push build failed", e);
  }

  let sent = 0;
  for (const item of items) {
    const { data: subs } = await supabase
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("user_id", item.userId);
    for (const sub of subs ?? []) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify({ title: item.title, body: item.body, url: item.url, tag: item.tag })
        );
        sent++;
      } catch (e: any) {
        const code = e?.statusCode;
        if (code === 404 || code === 410) {
          await supabase
            .from("push_subscriptions")
            .delete()
            .eq("endpoint", sub.endpoint);
        } else {
          console.error("webpush failed", code, e?.message);
        }
      }
    }
  }

  return new Response(JSON.stringify({ ok: true, sent }), {
    headers: { "Content-Type": "application/json" },
  });
});
