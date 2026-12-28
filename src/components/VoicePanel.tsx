"use client";

import { useEffect, useState } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useParticipants,
  useLocalParticipant,
} from "@livekit/components-react";

interface VoicePanelProps {
  roomName: string;
  channelTitle: string;
  displayName: string;
  userId: string;
  onLeave: () => void;
}

function VoiceRoomInner({
  channelTitle,
  onLeave,
}: {
  channelTitle: string;
  onLeave: () => void;
}) {
  const participants = useParticipants();
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const [deafened, setDeafened] = useState(false);

  const toggleMic = async () => {
    await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
  };

  return (
    <div className="bg-[#232428] border-t border-[#3f4147] p-2.5 text-xs">
      <div className="flex items-center justify-between mb-2">
        <div className="min-w-0">
          <div className="text-[#23a55a] font-bold flex items-center gap-1">
            <span>●</span> Голос подключён
          </div>
          <div className="text-[#949ba4] truncate">{channelTitle}</div>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={toggleMic}
            title={isMicrophoneEnabled ? "Выключить микрофон" : "Включить микрофон"}
            className={`w-7 h-7 rounded flex items-center justify-center hover:bg-[#35373c] ${
              isMicrophoneEnabled ? "text-[#f2f3f5]" : "text-[#f23f43]"
            }`}
          >
            {isMicrophoneEnabled ? "🎤" : "🔇"}
          </button>
          <button
            onClick={() => setDeafened((v) => !v)}
            title="Звук"
            className={`w-7 h-7 rounded flex items-center justify-center hover:bg-[#35373c] ${
              deafened ? "text-[#f23f43]" : "text-[#f2f3f5]"
            }`}
          >
            🎧
          </button>
          <button
            onClick={onLeave}
            title="Отключиться"
            className="w-7 h-7 rounded flex items-center justify-center text-[#f23f43] hover:bg-[#35373c]"
          >
            📞
          </button>
        </div>
      </div>

      <div className="space-y-1 max-h-24 overflow-y-auto">
        {participants.map((p) => (
          <div
            key={p.identity}
            className="flex items-center gap-2 px-1.5 py-1 rounded bg-[#2b2d31]"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                p.isSpeaking ? "bg-[#23a55a] ring-2 ring-[#23a55a]/40" : "bg-[#6d737a]"
              }`}
            />
            <span className="truncate text-[#f2f3f5]">
              {p.name || p.identity}
            </span>
          </div>
        ))}
      </div>

      {!deafened && <RoomAudioRenderer />}
    </div>
  );
}

export function VoicePanel({
  roomName,
  channelTitle,
  displayName,
  userId,
  onLeave,
}: VoicePanelProps) {
  const [token, setToken] = useState<string | null>(null);
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const params = new URLSearchParams({
          room: roomName,
          username: displayName,
          identity: userId,
        });
        const res = await fetch(`/api/livekit/token?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Ошибка получения токена LiveKit");
        if (active) {
          setToken(data.token);
          setWsUrl(data.wsUrl);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Ошибка LiveKit");
      }
    })();
    return () => {
      active = false;
    };
  }, [roomName, displayName, userId]);

  if (error) {
    return (
      <div className="bg-[#232428] border-t border-[#3f4147] p-2.5 text-xs text-[#f23f43] flex items-center justify-between gap-2">
        <span className="truncate">{error}</span>
        <button onClick={onLeave} className="underline shrink-0">
          Закрыть
        </button>
      </div>
    );
  }

  if (!token || !wsUrl) {
    return (
      <div className="bg-[#232428] border-t border-[#3f4147] p-2.5 text-xs text-[#949ba4]">
        Подключение к {channelTitle}…
      </div>
    );
  }

  return (
    <LiveKitRoom
      token={token}
      serverUrl={wsUrl}
      connect={true}
      audio={true}
      video={false}
      onDisconnected={onLeave}
    >
      <VoiceRoomInner channelTitle={channelTitle} onLeave={onLeave} />
    </LiveKitRoom>
  );
}
