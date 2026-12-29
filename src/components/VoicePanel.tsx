"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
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
  /** Действия из меню пользователя (пробрасывает CordlyApp) */
  onOpenDm?: (userId: string) => void;
  onStartDmCall?: (userId: string) => void;
  onRemoveFriend?: (userId: string) => void;
  onInviteToServer?: (userId: string) => void;
  isFriend?: (userId: string) => boolean;
}

// ============================================================
// WebRTC mesh: сигналинг через Supabase Realtime (presence+broadcast),
// медиа напрямую между браузерами (STUN/TURN). Никакого livekit.cloud —
// его домены провайдер друга может блокировать, а Supabase у него работает.
// ============================================================

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:openrelay.metered.ca:3478" },
  {
    urls: "turn:openrelay.metered.ca:80",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
  {
    urls: "turn:openrelay.metered.ca:443?transport=tcp",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
  {
    urls: "turn:openrelay.metered.ca:3389",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
  {
    urls: "turns:openrelay.metered.ca:5349",
    username: "openrelayproject",
    credential: "openrelayproject",
  },
];

interface MeshPeer {
  connId: string;
  userId: string;
  name: string;
  stream: MediaStream;
  screenStream: MediaStream;
  micOn: boolean;
  screenActive: boolean;
}

interface PeerRuntime extends MeshPeer {
  pc: RTCPeerConnection;
  senders: {
    mic?: RTCRtpSender;
    cam?: RTCRtpSender;
    screen?: RTCRtpSender;
  };
  makingOffer: boolean;
  polite: boolean;
  screenTrackId?: string;
  pendingCandidates: RTCIceCandidateInit[];
}

interface SignalPayload {
  to: string;
  from: string;
  userId?: string;
  name?: string;
  type: string;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  enabled?: boolean;
  active?: boolean;
  trackId?: string;
}

interface VoiceMeshContextValue {
  ready: boolean;
  peers: MeshPeer[];
  localUserId: string;
  localName: string;
  localMicTrack: MediaStreamTrack | null;
  localCamTrack: MediaStreamTrack | null;
  localScreenTrack: MediaStreamTrack | null;
  isMicOn: boolean;
  isCamOn: boolean;
  isScreenOn: boolean;
  micError: string | null;
  speakingByConn: Record<string, boolean>;
  /** Локальные настройки по собеседникам: громкость 0..2, мьют, скрыть видео */
  peerVolume: Record<string, number>;
  mutedPeers: Record<string, boolean>;
  hiddenVideoPeers: Record<string, boolean>;
  setPeerVolume: (connId: string, volume: number) => void;
  setPeerMuted: (connId: string, muted: boolean) => void;
  setHiddenVideo: (connId: string, hidden: boolean) => void;
  setMicEnabled: (on: boolean) => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreen: () => Promise<void>;
}

const VoiceMeshContext = createContext<VoiceMeshContextValue | null>(null);

function mediaErrorText(err: unknown) {
  return err instanceof Error && err.message
    ? err.message
    : "Нет доступа к устройству";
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
  onOpenDm,
  onStartDmCall,
  onRemoveFriend,
  onInviteToServer,
  isFriend,
}: VoiceStageProps) {
  const mesh = useContext(VoiceMeshContext);
  const containerRef = useRef<HTMLDivElement>(null);
  const autoCameraAppliedRef = useRef(false);
  const [userMenu, setUserMenu] = useState<{
    connId: string;
    x: number;
    y: number;
  } | null>(null);

  const localCamStream = useMemo(
    () => (mesh?.localCamTrack ? new MediaStream([mesh.localCamTrack]) : null),
    [mesh?.localCamTrack]
  );
  const localScreenStream = useMemo(
    () =>
      mesh?.localScreenTrack
        ? new MediaStream([mesh.localScreenTrack])
        : null,
    [mesh?.localScreenTrack]
  );

  const participants = useMemo(() => {
    if (!mesh) return [];
    return [
      {
        connId: "local",
        userId: mesh.localUserId,
        name: mesh.localName,
        isLocal: true,
        stream: localCamStream,
        micOn: mesh.isMicOn,
        speaking: !!mesh.speakingByConn.local,
      },
      ...mesh.peers.map((p) => ({
        connId: p.connId,
        userId: p.userId,
        name: p.name,
        isLocal: false,
        stream: p.stream,
        micOn: p.micOn,
        speaking: !!mesh.speakingByConn[p.connId],
      })),
    ];
  }, [mesh, localCamStream]);

  const screenTiles = useMemo(() => {
    if (!mesh) return [];
    const tiles: { id: string; name: string; stream: MediaStream }[] = [];
    if (mesh.isScreenOn && localScreenStream) {
      tiles.push({ id: "local", name: mesh.localName, stream: localScreenStream });
    }
    mesh.peers.forEach((p) => {
      if (p.screenActive && p.screenStream.getVideoTracks().length > 0) {
        tiles.push({ id: p.connId, name: p.name, stream: p.screenStream });
      }
    });
    return tiles;
  }, [mesh, localScreenStream]);

  // Синхронизация микрофона с пропсами (сайдбар/дефен)
  useEffect(() => {
    if (!mesh || !mesh.ready) return;
    const desired = !deafened && !micMuted;
    if (desired && (!mesh.isMicOn || !mesh.localMicTrack)) {
      void mesh.setMicEnabled(true);
    } else if (!desired && mesh.isMicOn) {
      void mesh.setMicEnabled(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesh?.ready, deafened, micMuted, mesh?.isMicOn, mesh?.localMicTrack]);

  // Видеозвонок в ЛС: камеру включаем сами один раз при входе
  useEffect(() => {
    if (autoCamera && mesh?.ready && !mesh.isCamOn && !autoCameraAppliedRef.current) {
      autoCameraAppliedRef.current = true;
      void mesh.toggleCamera();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCamera, mesh?.ready, mesh?.isCamOn]);

  // Дефен + персональная громкость/мьют каждого собеседника
  useEffect(() => {
    if (!mesh) return;
    containerRef.current
      ?.querySelectorAll<HTMLAudioElement>("audio[data-conn]")
      .forEach((el) => {
        const cid = el.dataset.conn || "";
        const muted = deafened || !!mesh.mutedPeers[cid];
        el.muted = muted;
        el.volume = muted ? 0 : (mesh.peerVolume[cid] ?? 1);
      });
  }, [deafened, mesh?.peers, mesh?.peerVolume, mesh?.mutedPeers]);

  // Участники наружу (для сайдбара в серверном режиме)
  const membersKey = participants
    .map((p) => `${p.userId}|${p.name}|${p.micOn}|${p.speaking}`)
    .join(";;") + String(deafened);
  useEffect(() => {
    if (!onMembersChange || !mesh) return;
    onMembersChange(
      participants.map((p) => ({
        identity: p.userId,
        name: p.name,
        isSpeaking: !deafened && p.speaking,
        isMuted: !p.micOn,
      }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membersKey]);

  const openUserMenuAt = (clientX: number, clientY: number, connId: string) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.min(
      Math.max(8, clientX - rect.left),
      Math.max(8, rect.width - 296)
    );
    const y = Math.min(
      Math.max(8, clientY - rect.top),
      Math.max(8, rect.height - 340)
    );
    setUserMenu({ connId, x, y });
  };

  if (!mesh) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0b0c10] text-zinc-400 text-sm">
        Подключение к голосовому каналу…
      </div>
    );
  }

  const toggleMic = () => {
    if (deafened) {
      sounds.undeafen();
      setDeafened(false);
      setMicMuted(false);
      return;
    }
    const next = !mesh.isMicOn;
    if (next) sounds.unmute();
    else sounds.mute();
    setMicMuted(!next);
    void mesh.setMicEnabled(next);
  };

  const toggleCam = () => {
    void mesh.toggleCamera();
  };

  const toggleScreen = () => {
    if (mesh.isScreenOn) sounds.screenShareStop();
    else sounds.screenShareStart();
    void mesh.toggleScreen();
  };

  const menuPeer = userMenu
    ? mesh.peers.find((p) => p.connId === userMenu.connId)
    : undefined;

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
      className="flex-1 flex flex-col min-h-0 bg-[#0b0c10] relative overflow-hidden"
    >
      {(mesh.micError ||
        !mesh.ready ||
        participants.length <= 1 ||
        (!deafened && !micMuted && !mesh.isMicOn)) && (
        <div className="shrink-0 px-4 pt-3 flex justify-center">
          <div className="max-w-3xl w-full rounded-xl border border-amber-400/25 bg-amber-500/10 text-amber-200 text-xs leading-relaxed px-3.5 py-2.5 text-center">
            {mesh.micError ? (
              <span className="flex flex-wrap items-center justify-center gap-2">
                <span>
                  Нет доступа к микрофону: {mesh.micError}. Разреши доступ к
                  микрофону в браузере (значок замка рядом с адресом) — иначе
                  тебя не будет слышно.
                </span>
                <button
                  onClick={() => void mesh.setMicEnabled(true)}
                  className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-semibold shrink-0"
                >
                  Разрешить микрофон
                </button>
              </span>
            ) : !mesh.ready ? (
              <>
                Подключение голосового канала через сервер… Если это висит
                дольше пары секунд — открой DevTools (F12 → Console) и пришли
                скриншот ошибок.
              </>
            ) : participants.length <= 1 ? (
              <>
                Пока в канале только вы. Второй человек должен зайти в этот же
                голосовой канал или принять DM-звонок.
                {roomName ? ` Комната: …${roomName.slice(-8)}.` : ""}
              </>
            ) : (
              <>Ваш микрофон сейчас выключен — собеседник вас не слышит.</>
            )}
          </div>
        </div>
      )}

      <div
        className={`flex-1 min-h-0 flex items-center justify-center overflow-y-auto ${
          dmCall ? "p-4" : "p-6"
        }`}
      >
        <div className={`grid ${gridCols} gap-4 w-full mx-auto`}>
          {screenTiles.map((st) => (
            <div
              key={`screen-${st.id}`}
              className="relative aspect-video rounded-2xl overflow-hidden flex items-center justify-center border-2 border-indigo-500/60 bg-black"
            >
              <video
                autoPlay
                playsInline
                muted
                className="w-full h-full object-contain bg-black"
                ref={(el) => {
                  if (el && el.srcObject !== st.stream) el.srcObject = st.stream;
                }}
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
              <div className="absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur text-xs font-medium text-white flex items-center gap-1.5">
                <span className="text-rose-400">●</span>
                <span>Экран: {st.name}</span>
              </div>
            </div>
          ))}

          {participants.map((p) => {
            const videoTrack = p.stream?.getVideoTracks()[0] ?? null;
            const initial = (p.name || "?")[0].toUpperCase();
            const avatarUrl = avatarMap?.[p.userId] ?? null;
            const speaking = !deafened && p.speaking;
            const hideVideo = !p.isLocal && !!mesh.hiddenVideoPeers[p.connId];
            return (
              <div
                key={p.connId}
                onContextMenu={(e) => {
                  if (!p.isLocal) {
                    e.preventDefault();
                    openUserMenuAt(e.clientX, e.clientY, p.connId);
                  }
                }}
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
                {!p.isLocal && p.stream && (
                  <audio
                    autoPlay
                    data-conn={p.connId}
                    className="hidden"
                    ref={(el) => {
                      if (el && el.srcObject !== p.stream) el.srcObject = p.stream;
                    }}
                  />
                )}
                {videoTrack && !hideVideo ? (
                  <>
                    <video
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-contain bg-black"
                      ref={(el) => {
                        if (el && el.srcObject !== p.stream) el.srcObject = p.stream;
                      }}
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
                  <span>{p.name}</span>
                  {!p.micOn && (
                    <span className="text-rose-400 text-[11px]" title="Микрофон выключен">
                      🔇
                    </span>
                  )}
                  {p.isLocal && deafened && (
                    <span className="text-rose-400 text-[11px]" title="Звук выключен">
                      🔕
                    </span>
                  )}
                  {!p.isLocal && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        openUserMenuAt(e.clientX, e.clientY, p.connId);
                      }}
                      onContextMenu={(e) => e.preventDefault()}
                      title="Настройки пользователя"
                      className="ml-1 px-1.5 rounded-md hover:bg-white/15 text-zinc-200 leading-none"
                    >
                      ⋯
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {userMenu && menuPeer && (
        <>
          <div
            className="absolute inset-0 z-40"
            onClick={() => setUserMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setUserMenu(null);
            }}
          />
          <div
            className="absolute z-50 w-72 max-w-[92%] rounded-xl bg-[#111214] border border-white/10 shadow-2xl p-2 text-sm text-zinc-200"
            style={{ left: userMenu.x, top: userMenu.y }}
          >
            <div className="flex items-center gap-2.5 px-2 py-1.5">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-xs font-bold text-white overflow-hidden shrink-0">
                {avatarMap?.[menuPeer.userId] ? (
                  <img
                    src={avatarMap[menuPeer.userId] || ""}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (menuPeer.name || "?")[0].toUpperCase()
                )}
              </div>
              <div className="font-semibold text-white truncate flex-1 min-w-0">
                {menuPeer.name}
              </div>
              <div className="text-xs text-zinc-400 shrink-0">
                {Math.round((mesh.peerVolume[menuPeer.connId] ?? 1) * 100)}%
              </div>
            </div>

            {onOpenDm && (
              <button
                onClick={() => {
                  setUserMenu(null);
                  onOpenDm(menuPeer.userId);
                }}
                className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/[0.07]"
              >
                Написать сообщение
              </button>
            )}
            {!dmCall && onStartDmCall && (
              <button
                onClick={() => {
                  setUserMenu(null);
                  onStartDmCall(menuPeer.userId);
                }}
                className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/[0.07]"
              >
                Начать звонок
              </button>
            )}

            <div className="px-2 pt-2 pb-1">
              <div className="text-xs font-semibold text-zinc-300 mb-1">
                Громкость пользователя
              </div>
              <input
                type="range"
                min={0}
                max={200}
                step={1}
                value={Math.round((mesh.peerVolume[menuPeer.connId] ?? 1) * 100)}
                onChange={(e) =>
                  mesh.setPeerVolume(menuPeer.connId, Number(e.target.value) / 100)
                }
                className="w-full accent-indigo-500"
              />
            </div>

            <button
              onClick={() =>
                mesh.setPeerMuted(
                  menuPeer.connId,
                  !mesh.mutedPeers[menuPeer.connId]
                )
              }
              className="w-full flex items-center px-2 py-1.5 rounded-lg hover:bg-white/[0.07]"
            >
              <span className="flex-1 text-left">Заглушить</span>
              <span
                className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] leading-none ${
                  mesh.mutedPeers[menuPeer.connId]
                    ? "bg-indigo-500 border-indigo-400 text-white"
                    : "border-zinc-500 text-transparent"
                }`}
              >
                ✓
              </span>
            </button>
            <button
              onClick={() =>
                mesh.setHiddenVideo(
                  menuPeer.connId,
                  !mesh.hiddenVideoPeers[menuPeer.connId]
                )
              }
              className="w-full flex items-center px-2 py-1.5 rounded-lg hover:bg-white/[0.07]"
            >
              <span className="flex-1 text-left">Отключить видео</span>
              <span
                className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] leading-none ${
                  mesh.hiddenVideoPeers[menuPeer.connId]
                    ? "bg-indigo-500 border-indigo-400 text-white"
                    : "border-zinc-500 text-transparent"
                }`}
              >
                ✓
              </span>
            </button>

            {!dmCall && onInviteToServer && isFriend?.(menuPeer.userId) && (
              <button
                onClick={() => {
                  setUserMenu(null);
                  onInviteToServer(menuPeer.userId);
                }}
                className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/[0.07]"
              >
                Пригласить на сервер
              </button>
            )}
            {onRemoveFriend && isFriend?.(menuPeer.userId) && (
              <button
                onClick={() => {
                  setUserMenu(null);
                  onRemoveFriend(menuPeer.userId);
                }}
                className="w-full text-left px-2 py-1.5 rounded-lg text-rose-300 hover:bg-rose-500/15"
              >
                Удалить из друзей
              </button>
            )}
          </div>
        </>
      )}

      <div className={`shrink-0 flex justify-center px-4 ${dmCall ? "pb-4" : "pb-6"}`}>
        <div className="flex items-center gap-2 bg-[#1c1d24]/95 backdrop-blur-xl border border-white/10 rounded-2xl px-3 py-2 shadow-2xl">
          <button
            onClick={toggleMic}
            title={mesh.isMicOn ? "Выключить микрофон" : "Включить микрофон"}
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
              mesh.isMicOn
                ? "bg-white/[0.08] hover:bg-white/[0.15] text-white"
                : "bg-rose-500/20 text-rose-400 hover:bg-rose-500/30"
            }`}
          >
            {mesh.isMicOn ? "🎤" : "🔇"}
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
              mesh.isCamOn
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
              mesh.isScreenOn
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
  const connIdRef = useRef(`${userId}_${Math.random().toString(36).slice(2, 10)}`);
  const joinedAtRef = useRef(Date.now());
  const channelRef = useRef<RealtimeChannel | null>(null);
  const peersRef = useRef<Map<string, PeerRuntime>>(new Map());
  const initiateOfferRef = useRef<(peer: PeerRuntime) => Promise<void>>(async () => {});

  const micTrackRef = useRef<MediaStreamTrack | null>(null);
  const camTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);

  const [ready, setReady] = useState(false);
  const [peers, setPeers] = useState<PeerRuntime[]>([]);
  const [localMicTrack, setLocalMicTrack] = useState<MediaStreamTrack | null>(null);
  const [localCamTrack, setLocalCamTrack] = useState<MediaStreamTrack | null>(null);
  const [localScreenTrack, setLocalScreenTrack] =
    useState<MediaStreamTrack | null>(null);
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCamOn, setIsCamOn] = useState(false);
  const [isScreenOn, setIsScreenOn] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [speakingByConn, setSpeakingByConn] = useState<Record<string, boolean>>({});
  const [peerVolumeMap, setPeerVolumeMap] = useState<Record<string, number>>({});
  const [mutedPeersMap, setMutedPeersMap] = useState<Record<string, boolean>>({});
  const [hiddenVideoMap, setHiddenVideoMap] = useState<Record<string, boolean>>({});

  const setPeerVolume = useCallback((connId: string, volume: number) => {
    setPeerVolumeMap((prev) => ({ ...prev, [connId]: volume }));
  }, []);
  const setPeerMuted = useCallback((connId: string, muted: boolean) => {
    setMutedPeersMap((prev) => ({ ...prev, [connId]: muted }));
  }, []);
  const setHiddenVideo = useCallback((connId: string, hidden: boolean) => {
    setHiddenVideoMap((prev) => ({ ...prev, [connId]: hidden }));
  }, []);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserCacheRef = useRef(new WeakMap<MediaStreamTrack, AnalyserNode>());

  const refreshPeers = useCallback(() => {
    setPeers(Array.from(peersRef.current.values()));
  }, []);

  const broadcast = useCallback((payload: SignalPayload) => {
    channelRef.current
      ?.send({ type: "broadcast", event: "signal", payload })
      .catch(() => {});
  }, []);

  const broadcastTo = useCallback(
    (to: string, payload: Partial<SignalPayload>) => {
      broadcast({
        to,
        from: connIdRef.current,
        userId,
        name: displayName,
        type: payload.type ?? "",
        ...payload,
      });
    },
    [broadcast, displayName, userId]
  );

  const syncPeerSenders = useCallback((peer: PeerRuntime) => {
    const sync = (
      kind: "mic" | "cam" | "screen",
      track: MediaStreamTrack | null
    ) => {
      let sender = peer.senders[kind];
      if (!sender) {
        if (!track) return;
        try {
          sender = peer.pc.addTrack(track);
          peer.senders[kind] = sender;
        } catch {
          return;
        }
      } else {
        sender.replaceTrack(track).catch(() => {});
      }
    };
    sync("mic", micTrackRef.current);
    sync("cam", camTrackRef.current);
    sync("screen", screenTrackRef.current);
  }, []);

  const syncAllSenders = useCallback(() => {
    peersRef.current.forEach((peer) => syncPeerSenders(peer));
  }, [syncPeerSenders]);

  const closePeer = useCallback(
    (connId: string) => {
      const peer = peersRef.current.get(connId);
      if (!peer) return;
      peersRef.current.delete(connId);
      try {
        peer.pc.close();
      } catch {}
      [micTrackRef, camTrackRef, screenTrackRef].forEach(() => {});
      refreshPeers();
    },
    [refreshPeers]
  );

  const createPeer = useCallback(
    (remoteConnId: string, remoteUserId: string, remoteName: string) => {
      const existing = peersRef.current.get(remoteConnId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const peer: PeerRuntime = {
        connId: remoteConnId,
        userId: remoteUserId,
        name: remoteName,
        stream: new MediaStream(),
        screenStream: new MediaStream(),
        micOn: true,
        screenActive: false,
        pc,
        senders: {},
        makingOffer: false,
        polite: connIdRef.current < remoteConnId,
        pendingCandidates: [],
      };

      pc.ontrack = (e) => {
        const track = e.track;
        const attach = (t: MediaStreamTrack) => {
          if (t.kind === "video" && peer.screenTrackId && t.id === peer.screenTrackId) {
            if (!peer.screenStream.getTracks().includes(t)) {
              peer.screenStream.addTrack(t);
            }
          } else if (!peer.stream.getTracks().includes(t)) {
            peer.stream.addTrack(t);
          }
        };
        attach(track);
        if (track.kind === "video") {
          track.onmute = () => {
            peer.stream.removeTrack(track);
            peer.screenStream.removeTrack(track);
            refreshPeers();
          };
          track.onunmute = () => {
            attach(track);
            refreshPeers();
          };
        }
        refreshPeers();
      };

      // Микрофон/камера/экран добавились уже после первого offer —
      // без повторного offer собеседник новый трек не получит.
      pc.onnegotiationneeded = () => {
        if (peer.makingOffer) return;
        if (pc.signalingState !== "stable") return;
        void initiateOfferRef.current(peer);
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          broadcastTo(remoteConnId, {
            type: "ice",
            candidate: e.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed") {
          try {
            pc.restartIce();
          } catch {}
        }
      };

      peersRef.current.set(remoteConnId, peer);
      syncPeerSenders(peer);
      refreshPeers();
      return peer;
    },
    [broadcastTo, refreshPeers, syncPeerSenders]
  );

  const initiateOffer = useCallback(
    async (peer: PeerRuntime) => {
      if (peer.makingOffer) return;
      peer.makingOffer = true;
      try {
        syncPeerSenders(peer);
        const offer = await peer.pc.createOffer();
        await peer.pc.setLocalDescription(offer);
        broadcastTo(peer.connId, {
          type: "offer",
          description: peer.pc.localDescription ?? offer,
        });
      } catch (e) {
        console.error("[VoiceMesh] offer failed", e);
      } finally {
        peer.makingOffer = false;
      }
    },
    [broadcastTo, syncPeerSenders]
  );

  initiateOfferRef.current = initiateOffer;

  const flushCandidates = useCallback(async (peer: PeerRuntime) => {
    if (!peer.pc.remoteDescription || peer.pendingCandidates.length === 0) return;
    const queued = peer.pendingCandidates.splice(0);
    for (const candidate of queued) {
      try {
        await peer.pc.addIceCandidate(candidate);
      } catch {}
    }
  }, []);

  const handleSignal = useCallback(
    async (payload: SignalPayload) => {
      if (!payload || payload.from === connIdRef.current) return;
      if (payload.to !== "*" && payload.to !== connIdRef.current) return;

      if (payload.type === "leave") {
        closePeer(payload.from);
        return;
      }
      if (payload.type === "mic") {
        const peer = peersRef.current.get(payload.from);
        if (peer) {
          peer.micOn = !!payload.enabled;
          refreshPeers();
        }
        return;
      }
      if (payload.type === "screen") {
        const peer = peersRef.current.get(payload.from);
        if (peer) {
          peer.screenActive = !!payload.active;
          peer.screenTrackId = payload.trackId;
          if (payload.active && payload.trackId) {
            const track = peer.stream
              .getTracks()
              .find((t) => t.id === payload.trackId);
            if (track) {
              peer.stream.removeTrack(track);
              if (!peer.screenStream.getTracks().includes(track)) {
                peer.screenStream.addTrack(track);
              }
            }
          }
          refreshPeers();
        }
        return;
      }

      const peer = createPeer(
        payload.from,
        payload.userId || payload.from,
        payload.name || payload.from
      );

      if (payload.type === "offer" && payload.description) {
        if (peer.makingOffer && !peer.polite) return;
        try {
          await peer.pc.setRemoteDescription(payload.description);
          syncPeerSenders(peer);
          await flushCandidates(peer);
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          broadcastTo(peer.connId, {
            type: "answer",
            description: peer.pc.localDescription ?? answer,
          });
        } catch (e) {
          console.error("[VoiceMesh] answer failed", e);
        }
      } else if (payload.type === "answer" && payload.description) {
        try {
          await peer.pc.setRemoteDescription(payload.description);
          await flushCandidates(peer);
        } catch {}
      } else if (payload.type === "ice" && payload.candidate) {
        if (peer.pc.remoteDescription) {
          try {
            await peer.pc.addIceCandidate(payload.candidate);
          } catch {}
        } else {
          peer.pendingCandidates.push(payload.candidate);
        }
      }
    },
    [broadcastTo, closePeer, createPeer, flushCandidates, refreshPeers, syncPeerSenders]
  );

  // Канал сигналинга: presence + broadcast через Supabase
  useEffect(() => {
    const connId = connIdRef.current;
    const channel = supabase.channel(`voice:${roomName}`, {
      config: { presence: { key: connId } },
    });
    channelRef.current = channel;

    const peersFromPresence = () => {
      const state = channel.presenceState() as unknown as Record<
        string,
        Array<Record<string, unknown>>
      >;
      const list: { connId: string; userId: string; name: string; joinedAt: number }[] = [];
      Object.entries(state).forEach(([key, vals]) => {
        if (key === connId) return;
        const first = vals?.[0];
        if (!first) return;
        list.push({
          connId: key,
          userId: String(first.userId ?? key),
          name: String(first.name ?? key),
          joinedAt: Number(first.joinedAt ?? 0),
        });
      });
      return list;
    };

    const discoverPeers = () => {
      peersFromPresence().forEach((remote) => {
        if (!peersRef.current.has(remote.connId)) {
          const peer = createPeer(remote.connId, remote.userId, remote.name);
          // Кто зашёл позже — тот и предлагает соединение (без дуэли офферов)
          if (remote.joinedAt && remote.joinedAt < joinedAtRef.current) {
            void initiateOffer(peer);
          }
        }
      });
    };

    channel.on("presence", { event: "sync" }, () => {
      discoverPeers();
    });
    channel.on("presence", { event: "join" }, ({ key, newPresences }) => {
      if (key === connId) return;
      const first = (newPresences as unknown as Array<Record<string, unknown>>)?.[0];
      createPeer(
        key,
        String(first?.userId ?? key),
        String(first?.name ?? key)
      );
    });
    channel.on("presence", { event: "leave" }, ({ key }) => {
      if (key !== connId) closePeer(key);
    });
    channel.on("broadcast", { event: "signal" }, ({ payload }) => {
      void handleSignal(payload as SignalPayload);
    });

    const subscription = channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        setReady(true);
        await channel.track({
          userId,
          name: displayName,
          connId,
          joinedAt: joinedAtRef.current,
        });
        discoverPeers();
      }
    });

    return () => {
      broadcast({
        to: "*",
        from: connId,
        userId,
        name: displayName,
        type: "leave",
      });
      peersRef.current.forEach((peer) => {
        try {
          peer.pc.close();
        } catch {}
      });
      peersRef.current.clear();
      setPeers([]);
      setReady(false);
      channelRef.current = null;
      void supabase.removeChannel(channel);
      void subscription;
    };
  }, [
    roomName,
    displayName,
    userId,
    broadcast,
    closePeer,
    createPeer,
    handleSignal,
    initiateOffer,
  ]);

  // Локальные треки
  const setMicEnabled = useCallback(
    async (on: boolean) => {
      if (on) {
        try {
          let track = micTrackRef.current;
          if (!track || track.readyState !== "live") {
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
            track = stream.getAudioTracks()[0];
            micTrackRef.current = track;
            setLocalMicTrack(track);
          }
          track.enabled = true;
          setIsMicOn(true);
          setMicError(null);
        } catch (e) {
          console.error("[VoiceMesh] mic failed", e);
          setMicError(mediaErrorText(e));
          setIsMicOn(false);
          return;
        }
      } else {
        if (micTrackRef.current) micTrackRef.current.enabled = false;
        setIsMicOn(false);
      }
      syncAllSenders();
      broadcast({
        to: "*",
        from: connIdRef.current,
        userId,
        name: displayName,
        type: "mic",
        enabled: on,
      });
    },
    [broadcast, displayName, syncAllSenders, userId]
  );

  const toggleCamera = useCallback(async () => {
    if (camTrackRef.current?.readyState === "live") {
      camTrackRef.current.stop();
      camTrackRef.current = null;
      setLocalCamTrack(null);
      setIsCamOn(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const track = stream.getVideoTracks()[0];
        camTrackRef.current = track;
        setLocalCamTrack(track);
        setIsCamOn(true);
        track.onended = () => {
          camTrackRef.current = null;
          setLocalCamTrack(null);
          setIsCamOn(false);
          syncAllSenders();
        };
      } catch (e) {
        console.error("[VoiceMesh] camera failed", e);
        return;
      }
    }
    syncAllSenders();
  }, [syncAllSenders]);

  const toggleScreen = useCallback(async () => {
    if (screenTrackRef.current?.readyState === "live") {
      const oldId = screenTrackRef.current.id;
      screenTrackRef.current.stop();
      screenTrackRef.current = null;
      setLocalScreenTrack(null);
      setIsScreenOn(false);
      syncAllSenders();
      broadcast({
        to: "*",
        from: connIdRef.current,
        userId,
        name: displayName,
        type: "screen",
        active: false,
        trackId: oldId,
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      screenTrackRef.current = track;
      setLocalScreenTrack(track);
      setIsScreenOn(true);
      track.onended = () => {
        screenTrackRef.current = null;
        setLocalScreenTrack(null);
        setIsScreenOn(false);
        syncAllSenders();
        broadcast({
          to: "*",
          from: connIdRef.current,
          userId,
          name: displayName,
          type: "screen",
          active: false,
          trackId: track.id,
        });
      };
      syncAllSenders();
      broadcast({
        to: "*",
        from: connIdRef.current,
        userId,
        name: displayName,
        type: "screen",
        active: true,
        trackId: track.id,
      });
    } catch (e) {
      console.error("[VoiceMesh] screen failed", e);
    }
  }, [broadcast, displayName, syncAllSenders, userId]);

  // Останавливаем локальные треки при размонтировании
  useEffect(() => {
    return () => {
      micTrackRef.current?.stop();
      camTrackRef.current?.stop();
      screenTrackRef.current?.stop();
      micTrackRef.current = null;
      camTrackRef.current = null;
      screenTrackRef.current = null;
    };
  }, []);

  // Индикатор речи (WebAudio-анализатор, без вывода в destination)
  useEffect(() => {
    const levelOf = (track: MediaStreamTrack | undefined) => {
      if (!track || track.readyState !== "live" || track.enabled === false) return 0;
      try {
        if (!audioCtxRef.current) {
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          audioCtxRef.current = new Ctx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") void ctx.resume();
        let analyser = analyserCacheRef.current.get(track);
        if (!analyser) {
          const source = ctx.createMediaStreamSource(new MediaStream([track]));
          analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);
          analyserCacheRef.current.set(track, analyser);
        }
        const data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        return Math.sqrt(sum / data.length);
      } catch {
        return 0;
      }
    };

    const id = setInterval(() => {
      const next: Record<string, boolean> = {};
      next.local = levelOf(micTrackRef.current ?? undefined) > 0.06;
      peersRef.current.forEach((peer) => {
        const track = peer.stream.getAudioTracks()[0];
        next[peer.connId] = track ? levelOf(track) > 0.06 : false;
      });
      setSpeakingByConn((prev) =>
        JSON.stringify(prev) === JSON.stringify(next) ? prev : next
      );
    }, 150);
    return () => clearInterval(id);
  }, []);

  const value: VoiceMeshContextValue = {
    ready,
    peers,
    localUserId: userId,
    localName: displayName,
    localMicTrack,
    localCamTrack,
    localScreenTrack,
    isMicOn,
    isCamOn,
    isScreenOn,
    micError,
    speakingByConn,
    peerVolume: peerVolumeMap,
    mutedPeers: mutedPeersMap,
    hiddenVideoPeers: hiddenVideoMap,
    setPeerVolume,
    setPeerMuted,
    setHiddenVideo,
    setMicEnabled,
    toggleCamera,
    toggleScreen,
  };

  return (
    <VoiceMeshContext.Provider value={value}>{children}</VoiceMeshContext.Provider>
  );
}
