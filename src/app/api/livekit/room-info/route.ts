import { NextRequest, NextResponse } from "next/server";
import { RoomServiceClient } from "livekit-server-sdk";

export const dynamic = "force-dynamic";

/**
 * Диагностика голосовой комнаты: спрашивает LiveKit СЕРВЕР,
 * сколько участников реально в комнате. Помогает отличить
 * «второй не дошёл до комнаты» от «клиент не отрисовал второго».
 */
export async function GET(req: NextRequest) {
  const room = req.nextUrl.searchParams.get("room");
  if (!room || room.length > 220) {
    return NextResponse.json({ error: "Missing room" }, { status: 400 });
  }

  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const wsUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL;

  if (!apiKey || !apiSecret || !wsUrl) {
    return NextResponse.json(
      { ok: false, error: "LiveKit environment variables are not configured" },
      { status: 200 }
    );
  }

  let host = "";
  try {
    host = new URL(wsUrl).host;
  } catch {
    host = wsUrl;
  }

  const client = new RoomServiceClient(wsUrl, apiKey, apiSecret);
  try {
    const participants = await client.listParticipants(room);
    return NextResponse.json({
      ok: true,
      room,
      host,
      participants: participants.map((p) => ({
        identity: p.identity,
        name: p.name || p.identity,
      })),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "LiveKit request failed";
    if (message.toLowerCase().includes("does not exist")) {
      return NextResponse.json({ ok: true, room, host, participants: [] });
    }
    return NextResponse.json({
      ok: false,
      host,
      error: message,
    });
  }
}
