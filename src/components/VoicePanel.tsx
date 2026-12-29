"use client";

import { useEffect, useRef, useState } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useConnectionState,
  useParticipants,
  useLocalParticipant,
  useTracks,
  VideoTrack,
} from "@livekit/components-react";
import { ConnectionState, Track } from "livekit-client";
import { sounds } from "@/lib/sounds";

export interface VoiceMemberInfo {
  identity: string;
  name: string;
  isSpeaking: boolean;
  isMuted?: boolean;
}

interface VoiceStageProps {
  channelTitle: string;
  onLeave: () => void;
  onMembersChange?: (members: VoiceMemberInfo[]) => void;
  avatarMap?: Record<string, string | null | undefined>;
  deafened: boolean;
  setDeafened: (v: boolean) => void;
  micMuted: boolean;
  setMicMuted: (v: boolean) => void;
  /** Компактный звонок 1-на-1 в ЛС: круглые аватары на чёрном фоне */
  dmCall?: boolean;
  /** Сразу включить камеру (кнопка видеозвонка в ЛС) */
  autoCamera?: boolean;
  /** Имя комнаты — для диагностики «мы в одной комнате?» */
  roomName?: string;
}

export function VoiceStage({
  channelTitle,
  onLeave,
  onMembersChange,
  avatarMap,
  deafened,
  setDeafened,
  micMuted,
  setMicMuted,
  dmCall = false,
  autoCamera = false,
  roomName,
}: VoiceStageProps) {
  const participants = useParticipants();
  const {
    localParticipant,
    isMicrophoneEnabled,
    isCameraEnabled,
    isScreenShareEnabled,
  } = useLocalParticipant();
  const connectionState = useConnectionState();
  const [micError, setMicError] = useState<string | null>(null);
  const [connectingTooLong, setConnectingTooLong] = useState(false);
  const [roomInfo, setRoomInfo] = useState<{
    ok: boolean;
    host?: string;
    error?: string;
    participants?: { identity: string; name: string }[];
  } | null>(null);

  const cameraTracks = useTracks([Track.Source.Camera], {
    onlySubscribed: false,
  }).filter((t) => !t.publication.isMuted);

  const screenTracks = useTracks([Track.Source.ScreenShare], {
    onlySubscribed: false,
  }).filter((t) => !t.publication.isMuted);

  const containerRef = useRef<HTMLDivElement>(null);

  // Дефен/мьют из родителя (кнопки в сайдбаре) реально управляют микрофоном LiveKit.
  // Включаем микрофон только после фактического подключения к комнате и
  // показываем ошибку, если браузер запретил доступ к микрофону.
  useEffect(() => {
    if (connectionState !== ConnectionState.Connected) return;
    if (deafened || micMuted) {
      if (isMicrophoneEnabled) {
        localParticipant.setMicrophoneEnabled(false).catch(() => {});
      }
      return;
    }
    if (!isMicrophoneEnabled) {
      localParticipant
        .setMicrophoneEnabled(true)
        .then((enabled) => {
          if (enabled) setMicError(null);
        })
        .catch((err) => {
          setMicError(
            err instanceof Error && err.message
              ? err.message
              : "Нет доступа к микрофону"
          );
        });
    }
  }, [
    connectionState,
    deafened,
    micMuted,
    isMicrophoneEnabled,
    localParticipant,
  ]);

  // Явно подписываемся на микрофон каждого собеседника — без этого
  // RemoteTrackPublication может остаться unsubscribed и звука не будет.
  useEffect(() => {
    participants.forEach((p) => {
      if (p.isLocal) return;
      const publication = p.getTrackPublication(Track.Source.Microphone);
      const remotePublication = publication as
        | { isSubscribed?: boolean; setSubscribed?: (v: boolean) => void }
        | undefined;
      if (remotePublication && !remotePublication.isSubscribed) {
        remotePublication.setSubscribed?.(true);
      }
    });
  }, [participants]);

  // Серверная правда о комнате: сколько участников видит сам LiveKit.
  // Отличает «второй не дошёл до комнаты» от «клиент не отрисовал второго».
  useEffect(() => {
    if (!roomName) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(
          `/api/livekit/room-info?room=${encodeURIComponent(roomName)}`
        );
        const data = await res.json();
        if (!cancelled) setRoomInfo(data);
      } catch {
        if (!cancelled) setRoomInfo({ ok: false, error: "network" });
      }
    };
    load();
    const id = setInterval(load, 3000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [roomName]);

  // Зависшее подключение >12 секунд — почти всегда сеть пользователя
  // (провайдер/роутер/антивирус блокирует wss к LiveKit или UDP).
  useEffect(() => {
    if (connectionState === ConnectionState.Connected) {
      setConnectingTooLong(false);
      return;
    }
    setConnectingTooLong(false);
    const id = setTimeout(() => setConnectingTooLong(true), 12000);
    return () => clearTimeout(id);
  }, [connectionState]);

  // Видеозвонок в ЛС: камеру включаем сами один раз при входе
  const autoCameraAppliedRef = useRef(false);
  useEffect(() => {
    if (autoCamera && !autoCameraAppliedRef.current && !isCameraEnabled) {
      autoCameraAppliedRef.current = true;
      localParticipant.setCameraEnabled(true).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCamera, localParticipant]);

  // Дефен глушит ВЫХОДЯЩИЙ звук на уровне <audio> элементов (страховка к RoomAudioRenderer)
  useEffect(() => {
    containerRef.current
      ?.querySelectorAll("audio")
      .forEach((el) => {
        el.muted = deafened;
        if (!deafened) el.volume = 1;
      });
  }, [deafened, participants]);

  useEffect(() => {
    if (!onMembersChange) return;
    onMembersChange(
      participants.map((p) => ({
        // identity подключения = userId + _join_суффикс; наружу отдаём базовый userId
        identity: /^[0-9a-f-]{36}/i.test(p.identity)
          ? p.identity.slice(0, 36)
          : p.identity,
        name: p.name || p.identity,
        // При дефене не показываем «говорит» даже если LiveKit это видит
        isSpeaking: !deafened && p.isSpeaking,
        isMuted: !p.isMicrophoneEnabled,
      }))
    );
  }, [participants, onMembersChange, deafened]);

  const toggleMic = () => {
    if (deafened) {
      // Включение микрофона при дефене = undeafen
      sounds.undeafen();
      setDeafened(false);
      setMicMuted(false);
      return;
    }
    const nextEnabled = !isMicrophoneEnabled;
    if (nextEnabled) sounds.unmute();
    else sounds.mute();
    setMicMuted(!nextEnabled);
    localParticipant.setMicrophoneEnabled(nextEnabled);
  };
  const toggleCam = () => localParticipant.setCameraEnabled(!isCameraEnabled);
  const toggleScreen = () => {
    if (isScreenShareEnabled) sounds.screenShareStop();
    else sounds.screenShareStart();
    localParticipant.setScreenShareEnabled(!isScreenShareEnabled);
  };

  const gridCols =
    participants.length <= 1
      ? "grid-cols-1 max-w-2xl"
      : participants.length === 2
      ? dmCall
        ? "grid-cols-2 max-w-3xl"
        : "grid-cols-1 md:grid-cols-2 max-w-5xl"
      : "grid-cols-2 lg:grid-cols-3 max-w-6xl";

  return (
    <div
      ref={containerRef}
      className="flex-1 flex flex-col bg-[#0b0c10] relative overflow-hidden"
    >
      {(connectionState !== ConnectionState.Connected ||
        participants.length <= 1 ||
        micError ||
        (!deafened && !micMuted && !isMicrophoneEnabled)) && (
        <div className="shrink-0 px-4 pt-3 flex justify-center">
          <div className="max-w-3xl w-full rounded-xl border border-amber-400/25 bg-amber-500/10 text-amber-200 text-xs leading-relaxed px-3.5 py-2.5 text-center">
            {micError ? (
              <span className="flex flex-wrap items-center justify-center gap-2">
                <span>
                  Нет доступа к микрофону: {micError}. Разреши доступ к микрофону
                  в браузере (значок замка рядом с адресом) — иначе тебя не
                  будет слышно.
                </span>
                <button
                  onClick={() => {
                    setMicError(null);
                    localParticipant
                      .setMicrophoneEnabled(true)
                      .then((enabled) => {
                        if (!enabled) {
                          setMicError(
                            "Браузер не включил микрофон. Проверь разрешение сайта."
                          );
                        }
                      })
                      .catch((err) => {
                        setMicError(
                          err instanceof Error && err.message
                            ? err.message
                            : "Нет доступа к микрофону"
                        );
                      });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-semibold shrink-0"
                >
                  Разрешить микрофон
                </button>
              </span>
            ) : connectionState !== ConnectionState.Connected ? (
              connectionState === ConnectionState.Reconnecting ||
              connectionState === ConnectionState.SignalReconnecting ? (
                <>
                  Соединение с голосовым сервером оборвалось, попытка
                  переподключения… Если это повторяется — ваша сеть рвёт
                  соединение с LiveKit (провайдер, роутер, VPN или антивирус).
                </>
              ) : connectingTooLong ? (
                <>
                  Подключение не устанавливается уже больше 12 секунд. Это
                  почти всегда ваша сеть: провайдер/роутер/антивирус блокирует
                  соединение с LiveKit Cloud. Попробуйте: мобильный интернет
                  вместо Wi-Fi, выключить VPN и блокировщик рекламы, открыть
                  сайт в обычном окне Chrome/Edge (не инкогнито), другой
                  браузер. У собеседника при этом сервер видит только его —
                  потому что вы до комнаты не дошли.
                </>
              ) : (
                <>Подключение к голосовому серверу LiveKit…</>
              )
            ) : participants.length <= 1 ? (
              roomInfo?.participants && roomInfo.participants.length > 1 ? (
                <>
                  Сервер LiveKit уже видит участников:{" "}
                  {roomInfo.participants.map((p) => p.name).join(", ")} — но ваш
                  экран показывает одного. Переподключитесь: выйдите из
                  голосового канала/звонка и зайдите снова.
                  {roomInfo.host ? ` Сервер: ${roomInfo.host}.` : ""}
                </>
              ) : (
                <>
                  Пока в комнате только вы (участников на экране:{" "}
                  {participants.length}). Сервер LiveKit видит:{" "}
                  {roomInfo?.ok
                    ? `${roomInfo.participants?.length ?? 0}`
                    : roomInfo?.error || "нет данных"}
                  . Второй человек должен зайти в этот же голосовой канал или
                  принять DM-звонок по тому же публичному адресу сайта.
                  {roomName ? ` Комната: …${roomName.slice(-8)}.` : ""}
                  {roomInfo?.host ? ` Сервер: ${roomInfo.host}.` : ""} Ваш
                  identity: …
                  {localParticipant.identity.slice(0, 36).slice(-6)}.
                </>
              )
            ) : (
              <>Ваш микрофон сейчас выключен — собеседник вас не слышит.</>
            )}
          </div>
        </div>
      )}
      <div
        className={`flex-1 flex items-center justify-center overflow-y-auto ${
          dmCall ? "p-4" : "p-6"
        }`}
      >
        <div className={`grid ${gridCols} gap-4 w-full mx-auto`}>
          {screenTracks.map((st) => (
            <div
              key={`screen-${st.participant.identity}`}
              className="relative aspect-video rounded-2xl overflow-hidden flex items-center justify-center border-2 border-indigo-500/60 bg-black"
            >
              <VideoTrack trackRef={st} className="w-full h-full object-contain bg-black" />
              <button
                onClick={(e) => {
                  const tile = e.currentTarget.parentElement;
                  if (tile && tile.requestFullscreen) {
                    tile.requestFullscreen().catch(() => {});
                  }
                }}
                title="На весь экран"
                className="absolute right-3 top-3 px-2 py-1 rounded-lg bg-black/60 hover:bg-black/80 text-xs text-white"
              >
                ⛶
              </button>
              <div className="absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur text-xs font-medium text-white flex items-center gap-1.5">
                <span className="text-rose-400">●</span>
                <span>Экран: {st.participant.name || st.participant.identity}</span>
              </div>
            </div>
          ))}

          {participants.map((p) => {
            const pCam = cameraTracks.find(
              (t) => t.participant.identity === p.identity
            );
            const initial = (p.name || p.identity || "?")[0].toUpperCase();
            const baseIdentity = /^[0-9a-f-]{36}/i.test(p.identity)
              ? p.identity.slice(0, 36)
              : p.identity;
            const avatarUrl =
              avatarMap?.[baseIdentity] ?? avatarMap?.[p.identity] ?? null;
            const speaking = !deafened && p.isSpeaking;
            return (
              <div
                key={p.identity}
                className={`relative overflow-hidden flex items-center justify-center transition-all ${
                  dmCall
                    ? `h-44 md:h-52 rounded-2xl border-2 bg-black ${
                        speaking
                          ? "border-emerald-400"
                          : "border-transparent"
                      }`
                    : `aspect-video rounded-2xl border-2 ${
                        speaking
                          ? "border-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.28)]"
                          : "border-white/[0.06]"
                      } bg-gradient-to-br from-[#23242e] to-[#171820]`
                }`}
              >
                {pCam ? (
                  <>
                    <VideoTrack
                      trackRef={pCam}
                      className="w-full h-full object-contain bg-black"
                    />
                    <button
                      onClick={(e) => {
                        const tile = e.currentTarget.parentElement;
                        if (tile && tile.requestFullscreen) {
                          tile.requestFullscreen().catch(() => {});
                        }
                      }}
                      title="На весь экран"
                      className="absolute right-3 top-3 px-2 py-1 rounded-lg bg-black/60 hover:bg-black/80 text-xs text-white"
                    >
                      ⛶
                    </button>
                  </>
                ) : (
                  <div
                    className={`${
                      dmCall ? "w-24 h-24 md:w-28 md:h-28 text-3xl" : "w-24 h-24 text-3xl"
                    } rounded-full flex items-center justify-center font-bold text-white shadow-xl bg-gradient-to-br from-indigo-500 to-violet-600 overflow-hidden transition-transform ${
                      speaking ? "scale-105 ring-4 ring-emerald-400/50" : ""
                    }`}
                  >
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      initial
                    )}
                  </div>
                )}

                <div className="absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur text-xs font-medium text-white flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      speaking ? "bg-emerald-400" : "bg-zinc-500"
                    }`}
                  />
                  <span>{p.name || p.identity}</span>
                  {!p.isMicrophoneEnabled && (
                    <span className="text-rose-400 text-[11px]" title="Микрофон выключен">
                      🔇
                    </span>
                  )}
                  {p.isLocal && deafened && (
                    <span className="text-rose-400 text-[11px]" title="Звук выключен">
                      🔕
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className={`shrink-0 flex justify-center px-4 ${dmCall ? "pb-4" : "pb-6"}`}>
        <div className="flex items-center gap-2 bg-[#1c1d24]/95 backdrop-blur-xl border border-white/10 rounded-2xl px-3 py-2 shadow-2xl">
          <button
            onClick={toggleMic}
            title={isMicrophoneEnabled ? "Выключить микрофон" : "Включить микрофон"}
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
              isMicrophoneEnabled
                ? "bg-white/[0.08] hover:bg-white/[0.15] text-white"
                : "bg-rose-500/20 text-rose-400 hover:bg-rose-500/30"
            }`}
          >
            {isMicrophoneEnabled ? "🎤" : "🔇"}
          </button>

          <button
            onClick={() => {
              if (deafened) {
                sounds.undeafen();
                setDeafened(false);
                setMicMuted(false);
              } else {
                sounds.deafen();
                setDeafened(true);
                setMicMuted(true);
              }
            }}
            title={deafened ? "Включить звук" : "Выключить звук"}
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
              deafened
                ? "bg-rose-500/20 text-rose-400 hover:bg-rose-500/30"
                : "bg-white/[0.08] hover:bg-white/[0.15] text-white"
            }`}
          >
            {deafened ? "🔕" : "🎧"}
          </button>

          <button
            onClick={toggleCam}
            title="Камера"
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
              isCameraEnabled
                ? "bg-emerald-500/25 text-emerald-300"
                : "bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300"
            }`}
          >
            📷
          </button>

          <button
            onClick={toggleScreen}
            title="Демонстрация экрана"
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
              isScreenShareEnabled
                ? "bg-emerald-500/25 text-emerald-300"
                : "bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300"
            }`}
          >
            🖥
          </button>

          <button
            onClick={onLeave}
            title={`Отключиться от ${channelTitle}`}
            className="w-14 h-11 rounded-xl flex items-center justify-center text-lg bg-rose-600 hover:bg-rose-500 text-white transition ml-1"
          >
            📞
          </button>
        </div>
      </div>

      <RoomAudioRenderer />
    </div>
  );
}

interface VoiceConnectionProps {
  roomName: string;
  displayName: string;
  userId: string;
  onLeave: () => void;
  children: React.ReactNode;
}

export function VoiceConnection({
  roomName,
  displayName,
  userId,
  onLeave,
  children,
}: VoiceConnectionProps) {
  const [token, setToken] = useState<string | null>(null);
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  // Уникальный suffix на каждое подключение: одинаковый identity у двух
  // подключений выбивает первое из комнаты (LiveKit заменяет участника).
  const connSuffixRef = useRef(Math.random().toString(36).slice(2, 10));
  const livekitIdentity = `${userId}_join_${connSuffixRef.current}`;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleDisconnected = () => {
    // Отключение при перемонтировании/размонтировании комнаты — не «выход»:
    // иначе повторный mount успевал сбросить активный звонок в родителе.
    if (mountedRef.current) onLeave();
  };

  useEffect(() => {
    let active = true;
    setError(null);
    setToken(null);
    setWsUrl(null);
    (async () => {
      try {
        const params = new URLSearchParams({
          room: roomName,
          username: displayName,
          identity: livekitIdentity,
        });
        const res = await fetch(`/api/livekit/token?${params.toString()}`);
        const data = await res.json();
        if (!res.ok)
          throw new Error(data.error || "Ошибка получения токена LiveKit");
        if (active) {
          setToken(data.token);
          setWsUrl(data.wsUrl);
        }
      } catch (e) {
        if (active)
          setError(e instanceof Error ? e.message : "Ошибка LiveKit");
      }
    })();
    return () => {
      active = false;
    };
  }, [roomName, displayName, userId]);

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0b0c10] text-rose-400 text-sm p-6">
        {error}
      </div>
    );
  }

  if (!token || !wsUrl) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0b0c10] text-zinc-400 text-sm">
        Подключение к голосовому каналу…
      </div>
    );
  }

  return (
    <LiveKitRoom
      key={`${roomName}:${livekitIdentity}`}
      token={token}
      serverUrl={wsUrl}
      connect={true}
      audio={{
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      }}
      video={false}
      options={{ adaptiveStream: false, dynacast: false }}
      connectOptions={{
        autoSubscribe: true,
        websocketTimeout: 30000,
        peerConnectionTimeout: 30000,
        maxRetries: 5,
        // Принудительно через TURN-relay: обходит NAT и сети, где UDP
        // заблокирован/режется провайдером (частая причина «у одного
        // работает, у другого вечное Подключение…» в разных сетях).
        rtcConfig: { iceTransportPolicy: "relay" },
      }}
      onError={(e) => {
        console.error("[LiveKit] connection error", roomName, e);
      }}
      onConnected={() => {
        console.info("[LiveKit] connected to room", roomName);
      }}
      onDisconnected={handleDisconnected}
      style={{ display: "contents" }}
    >
      {children}
    </LiveKitRoom>
  );
}
