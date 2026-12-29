import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// POST /api/webhook/<token>  { "content": "текст", "username": "необязательно" }
// Токен проверяется RPC post_webhook_message (upgrade_v7.sql, SECURITY DEFINER).
export async function POST(
  req: NextRequest,
  { params }: { params: { token: string } }
) {
  const token = params.token;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
    return NextResponse.json({ error: "invalid token" }, { status: 400 });
  }

  let content = "";
  let username: string | null = null;
  try {
    const body = await req.json().catch(() => null);
    if (body && typeof body.content === "string") {
      content = body.content;
      if (typeof body.username === "string") username = body.username;
    }
  } catch {}
  if (!content.trim()) {
    try {
      content = await req.text();
    } catch {}
  }
  if (!content.trim()) {
    return NextResponse.json({ error: "empty content" }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    return NextResponse.json({ error: "server misconfigured" }, { status: 500 });
  }
  const supabase = createClient(url, anon);
  const { data, error } = await supabase.rpc("post_webhook_message", {
    p_token: token,
    p_content: content.slice(0, 2000),
    p_username: username,
  });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true, id: data });
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "cordly-webhook" });
}
