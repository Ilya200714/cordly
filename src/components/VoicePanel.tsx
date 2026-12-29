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
import {
  sounds,
  SOUNDBOARD_PRESETS,
  playSoundboardSound as synthSoundboard,
} from "@/lib/sounds";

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
  /** Компактный мини-плеер звонка в углу экрана */
  mini?: boolean;
  onToggleMinimize?: () => void;
  /** Вызывается один раз, когда первый собеседник реально соединился (медиа пошло) */
  onFirstRemoteConnected?: () => void;
  /** Локальный статус «я говорю» — для voice-presence в сайдбаре */
  onSelfSpeaking?: (speaking: boolean) => void;
  /** Я показываю экран — для значка «в эфире» в сайдбаре */
  onSelfScreen?: (on: boolean) => void;
  /** Поднятая рука (своя) */
  handRaised?: boolean;
  onToggleHand?: () => void;
  /** Поднятые руки собеседников по userId (из voice-presence) */
  handByUser?: Record<string, boolean>;
}

export type ScreenQuality = "720" | "1080" | "fps";

// ============================================================
// WebRTC mesh: сигналинг через Supabase Realtime (presence+broadcast),
// медиа напрямую между браузерами (STUN/TURN). Никакого livekit.cloud —
// его домены провайдер друга может блокировать, а Supabase у него работает.
// ============================================================

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.services.mozilla.com" },
  { urls: "stun:stun.cloudflare.com:3478" },
  {
    urls: [
      "turn:turn.evan-brass.net:3478?transport=udp",
      "turn:turn.evan-brass.net:3478?transport=tcp",
      "turns:turn.evan-brass.net:443?transport=tcp",
    ],
    username: "guest",
    credential: "password",
  },
];

// Metered Open Relay (staticauth): публичный shared-secret доступ, который
// сам Metered публикует для сторонних сервисов (Nextcloud и т.п.).
// Логин вида "<exp>:<id>", пароль — base64(HMAC-SHA1(secret, username)).
async function meteredStaticAuthIceServers(): Promise<RTCIceServer[]> {
  try {
    const expiry = Math.floor(Date.now() / 1000) + 6 * 24 * 3600;
    const username = `${expiry}:cordly`;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode("openrelayprojectsecret"),
      { name: "HMAC", hash: "SHA-1" },
      false,
      ["sign"]
    );
    const sig = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(username)
    );
    const credential = btoa(String.fromCharCode(...new Uint8Array(sig)));
    return [
      {
        urls: [
          "turn:staticauth.openrelay.metered.ca:80",
          "turn:staticauth.openrelay.metered.ca:443?transport=tcp",
          "turns:staticauth.openrelay.metered.ca:5349?transport=tcp",
        ],
        username,
        credential,
      },
    ];
  } catch {
    return [];
  }
}

interface MeshPeer {
  connId: string;
  userId: string;
  name: string;
  stream: MediaStream;
  screenStream: MediaStream;
  sbStream: MediaStream;
  micOn: boolean;
  screenActive: boolean;
}

interface PeerRuntime extends MeshPeer {
  pc: RTCPeerConnection;
  senders: {
    mic?: RTCRtpSender;
    cam?: RTCRtpSender;
    screen?: RTCRtpSender;
    screenAudio?: RTCRtpSender;
    sb?: RTCRtpSender;
  };
  makingOffer: boolean;
  polite: boolean;
  screenTrackId?: string;
  screenAudioTrackId?: string;
  sbTrackId?: string;
  pendingCandidates: RTCIceCandidateInit[];
  restartAttempts: number;
  everConnected?: boolean;
  answeredInitial?: boolean;
  needsRenegotiation?: boolean;
  camTrackId?: string;
  disconnectTimer?: ReturnType<typeof setTimeout>;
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
  audioTrackId?: string;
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
  /** Эффективная громкость через WebAudio GainNode (0..2, >1 = усиление) */
  setPeerGain: (connId: string, gain: number) => void;
  /** Для каких собеседников звук уже идёт через GainNode (элемент <audio> тогда замьючен) */
  gainActive: Record<string, boolean>;
  /** Для каких собеседников звук доски уже идёт через свой GainNode */
  sbGainActive: Record<string, boolean>;
  /** WebAudio-контекст реально running (иначе GainNode молчит и нужен fallback в <audio>) */
  ctxRunning: boolean;
  resumeAudio: () => void;
  setMicEnabled: (on: boolean) => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreen: (quality?: ScreenQuality) => Promise<void>;
  /** Звуковая доска: мемный звук всем участникам */
  playSoundboardSound: (kind: string) => void;
  /** Качество связи по собеседникам (RTT/потери) + состояние соединения */
  peerStats: Record<
    string,
    { rttMs: number; packetLoss: number; jitterMs: number; state: string; ice?: string; pair?: string; loc?: string; rem?: string; relayIp?: string; scr?: string }
  >;
  anyPeerConnected: boolean;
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
  mini = false,
  onToggleMinimize,
  onFirstRemoteConnected,
  onSelfSpeaking,
  onSelfScreen,
  handRaised = false,
  onToggleHand,
  handByUser,
}: VoiceStageProps) {
  const mesh = useContext(VoiceMeshContext);
  const containerRef = useRef<HTMLDivElement>(null);
  const autoCameraAppliedRef = useRef(false);
  const [userMenu, setUserMenu] = useState<{
    connId: string;
    x: number;
    y: number;
  } | null>(null);
  const [spotlightConnId, setSpotlightConnId] = useState<string | null>(null);
  const [screenQuality, setScreenQuality] = useState<ScreenQuality>("1080");
  const [showSoundboard, setShowSoundboard] = useState(false);
  const [showWatchPanel, setShowWatchPanel] = useState(false);
  // Демо как в Discord: чужой экран не смотрим, пока не кликнем
  const [watchingScreens, setWatchingScreens] = useState<
    Record<string, boolean>
  >({});
  const [theaterScreenId, setTheaterScreenId] = useState<string | null>(null);
  const [screenVolumes, setScreenVolumes] = useState<Record<string, number>>(
    {}
  );
  const [watchUrlInput, setWatchUrlInput] = useState("");
  const [watchUrl, setWatchUrl] = useState<string | null>(null);
  const watchUrlRef = useRef<string | null>(null);
  const watchVideoRef = useRef<HTMLVideoElement | null>(null);
  const watchIframeRef = useRef<HTMLIFrameElement | null>(null);
  const watchChannelRef = useRef<RealtimeChannel | null>(null);
  const watchApplyRef = useRef(0);
  const watchConnRef = useRef(
    `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36)}`
  );

  const wtIsYoutube = (u: string | null) =>
    !!u && /(youtube\.com|youtu\.be)/.test(u);
  const wtYoutubeId = (u: string) => {
    const m =
      u.match(/[?&]v=([\w-]{6,})/) ||
      u.match(/youtu\.be\/([\w-]{6,})/) ||
      u.match(/embed\/([\w-]{6,})/);
    return m ? m[1] : null;
  };
  const wtBroadcast = useCallback((payload: Record<string, unknown>) => {
    watchChannelRef.current
      ?.send({ type: "broadcast", event: "wt", payload })
      .catch(() => {});
  }, []);
  const wtYtSend = useCallback((func: string, args?: unknown[]) => {
    watchIframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args: args ?? [] }),
      "*"
    );
  }, []);
  const wtApplyRemote = useCallback(
    (action: string, t?: number) => {
      watchApplyRef.current = Date.now();
      const v = watchVideoRef.current;
      if (wtIsYoutube(watchUrlRef.current)) {
        if (action === "play") wtYtSend("playVideo");
        else if (action === "pause") wtYtSend("pauseVideo");
        else if (action === "seek" && typeof t === "number")
          wtYtSend("seekTo", [t, true]);
        return;
      }
      if (!v) return;
      if (action === "play") void v.play().catch(() => {});
      else if (action === "pause") v.pause();
      else if (action === "seek" && typeof t === "number") v.currentTime = t;
    },
    [wtYtSend]
  );
  useEffect(() => {
    watchUrlRef.current = watchUrl;
    watchChannelRef.current
      ?.track({ watching: watchUrl })
      .catch(() => {});
  }, [watchUrl]);
  useEffect(() => {
    if (!roomName) return;
    const ch = supabase.channel(`watch:${roomName}`, {
      config: { presence: { key: watchConnRef.current } },
    });
    watchChannelRef.current = ch;
    const adoptFromPresence = () => {
      if (watchUrlRef.current) return;
      const state = ch.presenceState() as unknown as Record<
        string,
        Array<Record<string, unknown>>
      >;
      for (const vals of Object.values(state)) {
        const w = vals?.[0]?.watching;
        if (typeof w === "string" && w) {
          setWatchUrl(w);
          break;
        }
      }
    };
    ch.on("presence", { event: "sync" }, adoptFromPresence);
    ch.on("broadcast", { event: "wt" }, ({ payload }) => {
      const p = payload as {
        action?: string;
        url?: string;
        t?: number;
      };
      if (p.action === "start" && p.url) {
        setWatchUrl(p.url);
        watchApplyRef.current = Date.now();
      } else if (p.action === "stop") {
        setWatchUrl(null);
      } else if (p.action && ["play", "pause", "seek"].includes(p.action)) {
        wtApplyRemote(p.action, p.t);
      }
    });
    void ch.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await ch.track({ watching: watchUrlRef.current }).catch(() => {});
        adoptFromPresence();
      }
    });
    return () => {
      watchChannelRef.current = null;
      void supabase.removeChannel(ch);
    };
  }, [roomName, wtApplyRemote]);
  const wtLocalEvent = (action: "play" | "pause" | "seek") => {
    if (Date.now() - watchApplyRef.current < 700) return;
    const v = watchVideoRef.current;
    wtBroadcast({ action, t: v ? v.currentTime : 0 });
  };
  const wtStart = () => {
    const url = watchUrlInput.trim();
    if (!url) return;
    setWatchUrl(url);
    wtBroadcast({ action: "start", url });
    setShowWatchPanel(false);
  };
  const wtStop = () => {
    setWatchUrl(null);
    wtBroadcast({ action: "stop" });
  };
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!wtIsYoutube(watchUrlRef.current)) return;
      try {
        const data =
          typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (data?.event === "onStateChange") {
          if (data.info?.playerState === 1) wtLocalEvent("play");
          else if (data.info?.playerState === 2) wtLocalEvent("pause");
        }
      } catch {}
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [showScreenMenu, setShowScreenMenu] = useState(false);
  const [callStartedAt, setCallStartedAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const firstConnectedNotifiedRef = useRef(false);

  // Таймер звонка идёт с момента первого реального соединения
  useEffect(() => {
    if (mesh?.anyPeerConnected && !callStartedAt) {
      setCallStartedAt(Date.now());
    }
  }, [mesh?.anyPeerConnected, callStartedAt]);
  useEffect(() => {
    if (!callStartedAt) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [callStartedAt]);

  // Один раз сообщаем наружу: собеседник соединился (остановить гудки, таймаут)
  useEffect(() => {
    if (mesh?.anyPeerConnected && !firstConnectedNotifiedRef.current) {
      firstConnectedNotifiedRef.current = true;
      onFirstRemoteConnected?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesh?.anyPeerConnected]);

  // Не даём экрану уснуть во время долгого звонка
  useEffect(() => {
    if (!mesh?.anyPeerConnected) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> };
    };
    nav.wakeLock
      ?.request("screen")
      .then((l) => {
        lock = l;
      })
      .catch(() => {});
    return () => {
      lock?.release().catch(() => {});
    };
  }, [mesh?.anyPeerConnected]);

  const formatCallDuration = () => {
    if (!callStartedAt) return "";
    const sec = Math.max(0, Math.floor((nowTick - callStartedAt) / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(s).padStart(2, "0");
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  };

  const qualityBars = (connId: string) => {
    const st = mesh?.peerStats[connId];
    if (!st) return { bars: 0, title: "Нет данных о связи" };
    if (st.state === "failed" || st.state === "disconnected")
      return { bars: 1, title: `Переподключение… ${st.state}` };
    if (st.state !== "connected" && st.state !== "completed")
      return { bars: 2, title: "Подключение…" };
    const lossPct = Math.round(st.packetLoss * 100);
    const title = `Пинг ${Math.round(st.rttMs)} мс · потери ${lossPct}% · джиттер ${Math.round(st.jitterMs)} мс`;
    if (st.rttMs > 0 && st.rttMs < 180 && st.packetLoss < 0.03)
      return { bars: 4, title };
    if (st.rttMs < 350 && st.packetLoss < 0.08) return { bars: 3, title };
    return { bars: 2, title };
  };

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
        sbStream: null,
        micOn: mesh.isMicOn,
        speaking: !!mesh.speakingByConn.local,
      },
      ...mesh.peers.map((p) => ({
        connId: p.connId,
        userId: p.userId,
        name: p.name,
        isLocal: false,
        stream: p.stream,
        sbStream: p.sbStream,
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

  // Театр закрываем, если экран закончился; применяем watching/громкость к <video>
  useEffect(() => {
    if (
      theaterScreenId &&
      !screenTiles.some((t) => t.id === theaterScreenId)
    )
      setTheaterScreenId(null);
  }, [screenTiles, theaterScreenId]);
  useEffect(() => {
    containerRef.current
      ?.querySelectorAll<HTMLVideoElement>("video[data-screen]")
      .forEach((el) => {
        const id = el.dataset.screen || "";
        const watching = id !== "local" && !!watchingScreens[id];
        el.muted = id === "local" || !watching;
        el.volume = screenVolumes[id] ?? 1;
        if (watching && el.paused) void el.play().catch(() => {});
      });
  }, [watchingScreens, screenVolumes, screenTiles, theaterScreenId]);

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

  // Дефен + персональная громкость/мьют каждого собеседника + выбранные динамики.
  // ВНИМАНИЕ: HTMLMediaElement.volume допустим только в [0,1] — значение >1
  // бросает DOMException и роняет всё приложение. Поэтому громкость >100%
  // идёт через WebAudio GainNode (mesh.setPeerGain), а в элемент пишем clamp.
  useEffect(() => {
    if (!mesh) return;
    const speakerId = localStorage.getItem("cordly_speaker_id") || "";
    containerRef.current
      ?.querySelectorAll<HTMLAudioElement>("audio[data-conn], audio[data-conn-sb]")
      .forEach((el) => {
        const cid = el.dataset.conn || el.dataset.connSb || "";
        const isSb = !!el.dataset.connSb;
        const muted = deafened || !!mesh.mutedPeers[cid];
        const vol = mesh.peerVolume[cid] ?? 1;
        mesh.setPeerGain(cid, muted ? 0 : vol);
        if (
          (!isSb && mesh.gainActive[cid] && mesh.ctxRunning) ||
          (isSb && mesh.sbGainActive?.[cid] && mesh.ctxRunning)
        ) {
          // Звук уже идёт через GainNode — элемент глушим, иначе будет двойной вывод
          el.muted = true;
        } else {
          el.muted = muted;
          el.volume = muted ? 0 : Math.min(1, Math.max(0, vol));
          if (el.paused) void el.play().catch(() => {});
        }
        if (speakerId) {
          const withSink = el as HTMLAudioElement & {
            setSinkId?: (id: string) => Promise<void>;
          };
          withSink.setSinkId?.(speakerId).catch(() => {});
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    deafened,
    mesh?.peers,
    mesh?.peerVolume,
    mesh?.mutedPeers,
    mesh?.gainActive,
    mesh?.sbGainActive,
    mesh?.ctxRunning,
  ]);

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
    const selfParticipant = participants.find((p) => p.isLocal);
    onSelfSpeaking?.(
      !!selfParticipant && !deafened && selfParticipant.speaking
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membersKey]);

  useEffect(() => {
    onSelfScreen?.(!!mesh?.isScreenOn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesh?.isScreenOn]);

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
    if (mesh.isScreenOn) {
      sounds.screenShareStop();
      void mesh.toggleScreen(screenQuality);
    } else {
      // Качество выбирается в момент включения демки (меню у кнопки)
      setShowScreenMenu((v) => !v);
    }
  };

  const startScreenWithQuality = (q: ScreenQuality) => {
    setScreenQuality(q);
    setShowScreenMenu(false);
    sounds.screenShareStart();
    void mesh.toggleScreen(q);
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
      {callStartedAt && formatCallDuration() && (
        <div className="absolute left-3 top-3 z-20 px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur text-xs font-medium text-white tabular-nums">
          📞 {formatCallDuration()}
        </div>
      )}
      {mesh && (
        <div className="absolute right-3 top-3 z-20 max-w-[65%] px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur text-[10px] leading-relaxed font-mono text-zinc-300 truncate">
          ctx: {mesh.ctxRunning ? "running" : "suspended"} · мик:{" "}
          {mesh.isMicOn ? mesh.localMicTrack?.readyState ?? "?" : "выкл"} ·{" "}
          {participants
            .filter((pp) => !pp.isLocal)
            .map(
              (pp) =>
                `${pp.name}: ${mesh.peerStats[pp.connId]?.state ?? "?"}/${mesh.peerStats[pp.connId]?.ice ?? "?"} ${mesh.peerStats[pp.connId]?.pair ?? "-"} лок=${mesh.peerStats[pp.connId]?.loc ?? "-"} пришл=${mesh.peerStats[pp.connId]?.rem ?? "-"} relayIp=${mesh.peerStats[pp.connId]?.relayIp ?? "-"} ${mesh.peerStats[pp.connId]?.scr ? mesh.peerStats[pp.connId]!.scr + " " : ""}ауд=${pp.stream?.getAudioTracks().length ?? 0} доска=${pp.sbStream?.getAudioTracks().length ?? 0}`
            )
            .join(" · ") || "нет собеседников"}
        </div>
      )}
      {!mini &&
        (mesh.micError ||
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
            ) : Object.values(mesh.peerStats).some(
                (s) =>
                  s.state === "disconnected" || s.state === "failed"
              ) ? (
              <>
                Связь нестабильна — автоматически переподключаемся, звонок не
                оборвётся.
              </>
            ) : (
              <>Ваш микрофон сейчас выключен — собеседник вас не слышит.</>
            )}
          </div>
        </div>
      )}

      <div
        className={`flex-1 min-h-0 flex items-center justify-center overflow-y-auto ${
          mini ? "p-2" : dmCall ? "p-4" : "p-6"
        }`}
      >
        <div className={`grid ${gridCols} ${mini ? "gap-2" : "gap-4"} w-full mx-auto`}>
          {screenTiles.map((st) => {
            const isLocalScreen = st.id === "local";
            const watching =
              isLocalScreen || !!watchingScreens[st.id];
            const inTheater = theaterScreenId === st.id;
            const goFullscreen = (e: React.MouseEvent) => {
              e.stopPropagation();
              const tile = e.currentTarget.closest(
                "[data-screen-tile]"
              ) as HTMLElement | null;
              tile?.requestFullscreen?.().catch(() => {});
            };
            return (
              <div
                key={`screen-${st.id}`}
                data-screen-tile
                onClick={() => {
                  if (!isLocalScreen)
                    setWatchingScreens((prev) => ({
                      ...prev,
                      [st.id]: true,
                    }));
                  setTheaterScreenId(inTheater ? null : st.id);
                }}
                title={
                  isLocalScreen
                    ? "Ваш экран — клик для увеличения"
                    : watching
                      ? "Клик — крупный план, ещё клик — обратно"
                      : "Клик — смотреть экран"
                }
                className={`relative rounded-2xl overflow-hidden flex items-center justify-center border-2 bg-black cursor-pointer ${
                  inTheater
                    ? "col-span-full border-rose-500/70 aspect-video max-h-[62vh]"
                    : "aspect-video border-indigo-500/60"
                }`}
              >
                <video
                  data-screen={st.id}
                  autoPlay
                  playsInline
                  muted={isLocalScreen || !watching}
                  className={`w-full h-full object-contain bg-black ${
                    !watching ? "blur-[3px] brightness-75" : ""
                  }`}
                  ref={(el) => {
                    if (el && el.srcObject !== st.stream)
                      el.srcObject = st.stream;
                  }}
                />
                {!watching && !isLocalScreen && (
                  <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-1.5 pointer-events-none">
                    <span className="w-12 h-12 rounded-full bg-rose-500 flex items-center justify-center text-lg text-white shadow-lg shadow-rose-500/40">
                      ▶
                    </span>
                    <span className="text-xs font-bold text-white">
                      Смотреть экран
                    </span>
                    <span className="text-[10px] text-zinc-300">
                      {st.name} показывает экран
                    </span>
                  </div>
                )}
                <div className="absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur text-xs font-medium text-white flex items-center gap-1.5 pointer-events-none">
                  <span className="text-rose-400">●</span>
                  <span>Экран: {st.name}</span>
                  {watching && !isLocalScreen && (
                    <span className="text-emerald-300 text-[10px] font-bold">
                      вы смотрите
                    </span>
                  )}
                </div>
                {watching && !isLocalScreen && (
                  <div
                    className="absolute right-3 top-3 flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div
                      className="flex items-center gap-1.5 bg-black/70 backdrop-blur rounded-lg px-2 py-1.5"
                      title="Громкость демки — только у вас"
                    >
                      <span className="text-xs">🔊</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round((screenVolumes[st.id] ?? 1) * 100)}
                        onChange={(e) =>
                          setScreenVolumes((prev) => ({
                            ...prev,
                            [st.id]: Number(e.target.value) / 100,
                          }))
                        }
                        className="w-20 accent-rose-500 cursor-pointer"
                      />
                    </div>
                    <button
                      onClick={goFullscreen}
                      title="На весь экран"
                      className="px-2 py-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-xs text-white transition"
                    >
                      ⛶
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setWatchingScreens((prev) => ({
                          ...prev,
                          [st.id]: false,
                        }));
                        setTheaterScreenId(null);
                      }}
                      title="Перестать смотреть"
                      className="px-2 py-1.5 rounded-lg bg-black/70 hover:bg-rose-600/80 text-xs text-white transition"
                    >
                      ✕
                    </button>
                  </div>
                )}
                {isLocalScreen && (
                  <button
                    onClick={goFullscreen}
                    title="На весь экран"
                    className="absolute right-3 top-3 px-2 py-1 rounded-lg bg-black/60 hover:bg-black/80 text-xs text-white"
                  >
                    ⛶
                  </button>
                )}
              </div>
            );
          })}

          {participants.map((p) => {
            const videoTrack = p.stream?.getVideoTracks()[0] ?? null;
            const initial = (p.name || "?")[0].toUpperCase();
            const avatarUrl = avatarMap?.[p.userId] ?? null;
            const speaking = !deafened && p.speaking;
            const hideVideo = !p.isLocal && !!mesh.hiddenVideoPeers[p.connId];
            return (
              <div
                key={p.connId}
                onDoubleClick={() =>
                  setSpotlightConnId((cur) => (cur === p.connId ? null : p.connId))
                }
                onContextMenu={(e) => {
                  if (!p.isLocal) {
                    e.preventDefault();
                    openUserMenuAt(e.clientX, e.clientY, p.connId);
                  }
                }}
                className={`relative overflow-hidden flex items-center justify-center transition-all ${
                  spotlightConnId === p.connId
                    ? "col-span-2 row-span-2 ring-2 ring-indigo-400 "
                    : ""
                }${
                  dmCall
                    ? `rounded-2xl border-2 bg-black ${
                        mini ? "h-28" : "h-44 md:h-52"
                      } ${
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
                      if (!el) return;
                      if (el.srcObject !== p.stream) el.srcObject = p.stream;
                      if (el.paused) void el.play().catch(() => {});
                    }}
                  />
                )}
                {!p.isLocal && p.sbStream && (
                  <audio
                    autoPlay
                    data-conn-sb={p.connId}
                    className="hidden"
                    ref={(el) => {
                      if (!el) return;
                      if (el.srcObject !== p.sbStream)
                        el.srcObject = p.sbStream;
                      // autoPlay не всегда стартует, когда трек приходит позже
                      if (el.paused) void el.play().catch(() => {});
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
                      onClick={() =>
                        setSpotlightConnId((cur) =>
                          cur === p.connId ? null : p.connId
                        )
                      }
                      title={
                        spotlightConnId === p.connId
                          ? "Открепить участника"
                          : "Закрепить участника крупно (spotlight)"
                      }
                      className={`absolute right-12 top-3 px-2 py-1 rounded-lg text-xs text-white ${
                        spotlightConnId === p.connId
                          ? "bg-indigo-600/90 hover:bg-indigo-500/90"
                          : "bg-black/60 hover:bg-black/80"
                      }`}
                    >
                      📌
                    </button>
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
                  {(p.isLocal ? handRaised : handByUser?.[p.userId]) && (
                    <span className="text-sm leading-none" title="Поднятая рука">
                      ✋
                    </span>
                  )}
                  {p.isLocal && deafened && (
                    <span className="text-rose-400 text-[11px]" title="Звук выключен">
                      🔕
                    </span>
                  )}
                  {!p.isLocal &&
                    (() => {
                      const q = qualityBars(p.connId);
                      return (
                        <span
                          className="text-[10px] leading-none tracking-tighter"
                          title={q.title}
                        >
                          <span
                            className={
                              q.bars >= 3
                                ? "text-emerald-400"
                                : q.bars === 2
                                ? "text-amber-300"
                                : "text-rose-400"
                            }
                          >
                            {"▂▄"[0]}
                            {"▅▆▇".slice(0, Math.max(0, q.bars - 1))}
                          </span>
                        </span>
                      );
                    })()}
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

      {showScreenMenu && !mesh.isScreenOn && (
        <>
          <div
            className="absolute inset-0 z-40"
            onClick={() => setShowScreenMenu(false)}
          />
          <div className="absolute bottom-24 right-4 z-50 w-64 max-w-[90%] rounded-2xl bg-[#111214] border border-white/10 shadow-2xl p-2 text-sm text-zinc-200">
            <div className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
              🖥 Качество демонстрации экрана
            </div>
            {[
              { q: "720" as ScreenQuality, label: "720p", desc: "1280×720 · меньше трафик, для слабого интернета" },
              { q: "1080" as ScreenQuality, label: "1080p", desc: "1920×1080 · Full HD, баланс качества и скорости" },
              { q: "fps" as ScreenQuality, label: "1080p · 60 fps", desc: "Плавно для игр и видео, нужен хороший интернет" },
            ].map((opt) => (
              <button
                key={opt.q}
                onClick={() => startScreenWithQuality(opt.q)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition ${
                  screenQuality === opt.q
                    ? "bg-emerald-500/15 text-white"
                    : "hover:bg-white/[0.07]"
                }`}
              >
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-sm">{opt.label}</span>
                  <span className="block text-[11px] text-zinc-500">{opt.desc}</span>
                </span>
                {screenQuality === opt.q && (
                  <span className="text-emerald-300 text-xs shrink-0">✓</span>
                )}
              </button>
            ))}
            <button
              onClick={() => setShowScreenMenu(false)}
              className="w-full mt-1 px-2.5 py-2 rounded-xl text-rose-300 hover:bg-rose-500/15 text-xs font-semibold transition"
            >
              Отмена
            </button>
          </div>
        </>
      )}

      {showSoundboard && (
        <div className="shrink-0 px-4 pb-2 flex justify-center">
          <div className="flex flex-wrap items-center justify-center gap-1.5 bg-[#1c1d24]/95 border border-white/10 rounded-2xl px-3 py-2 shadow-2xl max-w-full">
            <span className="text-[11px] font-bold text-zinc-400 mr-1">
              🎵 Звуковая доска:
            </span>
            {SOUNDBOARD_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => mesh.playSoundboardSound(p.id)}
                title={`${p.label} — услышат все в канале`}
                className="px-2.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-indigo-500/30 text-xs font-semibold transition active:scale-95"
              >
                {p.icon} {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {showWatchPanel && (
        <div className="shrink-0 px-4 pb-2 flex justify-center">
          <div className="flex flex-wrap items-center justify-center gap-2 bg-[#1c1d24]/95 border border-white/10 rounded-2xl px-3 py-2 shadow-2xl w-full max-w-2xl">
            <span className="text-[11px] font-bold text-zinc-400">
              🎬 Совместный просмотр:
            </span>
            <input
              value={watchUrlInput}
              onChange={(e) => setWatchUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") wtStart();
              }}
              placeholder="Ссылка на видео (mp4/webm) или YouTube…"
              className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl bg-black/40 border border-white/10 text-xs outline-none focus:border-rose-400"
            />
            <button
              onClick={wtStart}
              className="px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition active:scale-95"
            >
              Запустить у всех
            </button>
          </div>
        </div>
      )}

      {watchUrl && (
        <div className="shrink-0 px-4 pb-2 flex justify-center">
          <div className="relative w-full max-w-3xl aspect-video rounded-2xl overflow-hidden bg-black border border-white/10">
            {wtIsYoutube(watchUrl) ? (
              <iframe
                key={watchUrl}
                ref={watchIframeRef}
                src={`https://www.youtube.com/embed/${wtYoutubeId(watchUrl)}?autoplay=1&enablejsapi=1&rel=0`}
                className="w-full h-full"
                allow="autoplay; encrypted-media; fullscreen"
                allowFullScreen
                title="Совместный просмотр"
              />
            ) : (
              <video
                ref={watchVideoRef}
                src={watchUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full"
                onPlay={() => wtLocalEvent("play")}
                onPause={() => wtLocalEvent("pause")}
                onSeeked={() => wtLocalEvent("seek")}
              />
            )}
            <button
              onClick={wtStop}
              title="Остановить просмотр у всех"
              className="absolute right-2 top-2 px-2 py-1 rounded-lg bg-black/70 hover:bg-rose-600/80 text-xs text-white transition"
            >
              ✕ Закрыть у всех
            </button>
          </div>
        </div>
      )}

      <div className={`shrink-0 flex justify-center px-4 ${dmCall ? "pb-4" : "pb-6"}`}>
        <div className="flex flex-wrap items-center justify-center gap-2 bg-[#1c1d24]/95 backdrop-blur-xl border border-white/10 rounded-2xl px-3 py-2 shadow-2xl max-w-full">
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
            title="Демонстрация экрана (выбрать качество)"
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
              mesh.isScreenOn
                ? "bg-emerald-500/25 text-emerald-300"
                : "bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300"
            }`}
          >
            🖥
          </button>

          {onToggleHand && (
            <button
              onClick={onToggleHand}
              title={handRaised ? "Опустить руку" : "Поднять руку"}
              className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
                handRaised
                  ? "bg-amber-500/25 text-amber-300"
                  : "bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300"
              }`}
            >
              ✋
            </button>
          )}

          <button
            onClick={() => setShowSoundboard((v) => !v)}
            title="Звуковая доска — мемные звуки всем в канале"
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
              showSoundboard
                ? "bg-indigo-500/25 text-indigo-300"
                : "bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300"
            }`}
          >
            🎵
          </button>

          <button
            onClick={() => setShowWatchPanel((v) => !v)}
            title="Совместный просмотр видео"
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg transition ${
              showWatchPanel || watchUrl
                ? "bg-rose-500/25 text-rose-300"
                : "bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300"
            }`}
          >
            🎬
          </button>

          {!mini && (
            <button
              onClick={() =>
                containerRef.current?.requestFullscreen?.().catch(() => {})
              }
              title="Сцена на весь экран"
              className="w-11 h-11 rounded-xl flex items-center justify-center text-lg transition bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300"
            >
              ⛶
            </button>
          )}

          {onToggleMinimize && (
            <button
              onClick={onToggleMinimize}
              title={mini ? "Развернуть звонок" : "Свернуть звонок в мини-плеер"}
              className="w-11 h-11 rounded-xl flex items-center justify-center text-lg transition bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300"
            >
              {mini ? "⤢" : "⤓"}
            </button>
          )}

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
  const iceServersRef = useRef<RTCIceServer[]>(ICE_SERVERS);
  useEffect(() => {
    let cancelled = false;
    meteredStaticAuthIceServers()
      .then((dyn) => {
        if (!cancelled && dyn.length > 0)
          iceServersRef.current = [...ICE_SERVERS, ...dyn];
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const initiateOfferRef = useRef<
    (peer: PeerRuntime, iceRestart?: boolean) => Promise<void>
  >(async () => {});

  const micTrackRef = useRef<MediaStreamTrack | null>(null);
  const camTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenQualityRef = useRef<ScreenQuality>("1080");
  const adaptRef = useRef<
    Map<
      string,
      { maxBitrate: number; maxFramerate: number; scale: number; lastChange: number }
    >
  >(new Map());
  const screenAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const sbDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const sbTrackRef = useRef<MediaStreamTrack | null>(null);
  const sbBusRef = useRef<GainNode | null>(null);
  const [localMicTrack, setLocalMicTrack] =
    useState<MediaStreamTrack | null>(null);
  const [peers, setPeers] = useState<PeerRuntime[]>([]);
  const [ready, setReady] = useState(false);
  const [localCamTrack, setLocalCamTrack] = useState<MediaStreamTrack | null>(null);
  const [localScreenTrack, setLocalScreenTrack] =
    useState<MediaStreamTrack | null>(null);
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCamOn, setIsCamOn] = useState(false);
  const [isScreenOn, setIsScreenOn] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [peerStats, setPeerStats] = useState<
    Record<
      string,
      { rttMs: number; packetLoss: number; jitterMs: number; state: string; ice?: string; pair?: string; loc?: string; rem?: string; relayIp?: string; scr?: string }
    >
  >({});
  const [anyPeerConnected, setAnyPeerConnected] = useState(false);
  const [speakingByConn, setSpeakingByConn] = useState<Record<string, boolean>>({});
  const [peerVolumeMap, setPeerVolumeMap] = useState<Record<string, number>>({});
  const [mutedPeersMap, setMutedPeersMap] = useState<Record<string, boolean>>({});
  const [hiddenVideoMap, setHiddenVideoMap] = useState<Record<string, boolean>>({});
  // WebAudio GainNode на собеседника: честная громкость 0..200% (усиление >100%)
  const gainNodesRef = useRef<
    Map<
      string,
      { source: MediaStreamAudioSourceNode; gain: GainNode; trackId: string }
    >
  >(new Map());
  const effectiveGainRef = useRef<Record<string, number>>({});
  const [gainActive, setGainActive] = useState<Record<string, boolean>>({});
  // Отдельный GainNode на звуковую доску: <audio>-элемент иногда не стартует
  const sbGainNodesRef = useRef<
    Map<
      string,
      { source: MediaStreamAudioSourceNode; gain: GainNode; trackId: string }
    >
  >(new Map());
  const [sbGainActive, setSbGainActive] = useState<Record<string, boolean>>(
    {}
  );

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
  const [ctxRunning, setCtxRunning] = useState(false);
  const analyserCacheRef = useRef(new WeakMap<MediaStreamTrack, AnalyserNode>());

  const getAudioCtx = useCallback((): AudioContext | null => {
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return null;
      audioCtxRef.current = new Ctx();
      audioCtxRef.current.onstatechange = () => {
        setCtxRunning(audioCtxRef.current?.state === "running");
      };
      setCtxRunning(audioCtxRef.current.state === "running");
    }
    if (audioCtxRef.current.state === "suspended") {
      void audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const resumeAudio = useCallback(() => {
    const ctx = getAudioCtx();
    if (ctx && ctx.state === "suspended")
      void ctx.resume().catch(() => {});
  }, [getAudioCtx]);

  // Любой клик/клавиша в звонке — оживляем AudioContext (политика автоплея Chrome)
  useEffect(() => {
    const wake = () => resumeAudio();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [resumeAudio]);

  const disconnectGainNode = useCallback((connId: string) => {
    const node = gainNodesRef.current.get(connId);
    if (!node) return;
    try {
      node.source.disconnect();
    } catch {}
    try {
      node.gain.disconnect();
    } catch {}
    gainNodesRef.current.delete(connId);
    setGainActive((prev) => {
      if (!prev[connId]) return prev;
      const next = { ...prev };
      delete next[connId];
      return next;
    });
  }, []);

  const ensureGainForTrack = useCallback(
    (connId: string, track: MediaStreamTrack): boolean => {
      const existing = gainNodesRef.current.get(connId);
      if (existing && existing.trackId === track.id) return true;
      if (existing) disconnectGainNode(connId);
      try {
        const ctx = getAudioCtx();
        if (!ctx) return false;
        const source = ctx.createMediaStreamSource(
          new MediaStream([track])
        );
        const gain = ctx.createGain();
        const initial = Math.min(
          2,
          Math.max(0, effectiveGainRef.current[connId] ?? 1)
        );
        gain.gain.setValueAtTime(initial, ctx.currentTime);
        source.connect(gain);
        gain.connect(ctx.destination);
        gainNodesRef.current.set(connId, {
          source,
          gain,
          trackId: track.id,
        });
        setGainActive((prev) =>
          prev[connId] ? prev : { ...prev, [connId]: true }
        );
        return true;
      } catch (e) {
        console.warn("[VoiceMesh] gain node failed, fallback to <audio>", e);
        return false;
      }
    },
    [disconnectGainNode, getAudioCtx]
  );

  const setPeerGain = useCallback(
    (connId: string, gainValue: number) => {
      const clamped = Math.min(2, Math.max(0, gainValue));
      effectiveGainRef.current[connId] = clamped;
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      const node = gainNodesRef.current.get(connId);
      if (node) node.gain.gain.setTargetAtTime(clamped, ctx.currentTime, 0.03);
      // Громкость/мьют собеседника применяются и к его звуковой доске
      const sbNode = sbGainNodesRef.current.get(connId);
      if (sbNode)
        sbNode.gain.gain.setTargetAtTime(clamped, ctx.currentTime, 0.03);
    },
    []
  );

  const disconnectSbGainNode = useCallback((connId: string) => {
    const node = sbGainNodesRef.current.get(connId);
    if (!node) return;
    try {
      node.source.disconnect();
    } catch {}
    try {
      node.gain.disconnect();
    } catch {}
    sbGainNodesRef.current.delete(connId);
    setSbGainActive((prev) => {
      if (!prev[connId]) return prev;
      const next = { ...prev };
      delete next[connId];
      return next;
    });
  }, []);

  const ensureSbGainForTrack = useCallback(
    (connId: string, track: MediaStreamTrack): boolean => {
      const existing = sbGainNodesRef.current.get(connId);
      if (existing && existing.trackId === track.id) return true;
      if (existing) disconnectSbGainNode(connId);
      try {
        const ctx = getAudioCtx();
        if (!ctx) return false;
        const source = ctx.createMediaStreamSource(
          new MediaStream([track])
        );
        const gain = ctx.createGain();
        const initial = Math.min(
          2,
          Math.max(0, effectiveGainRef.current[connId] ?? 1)
        );
        gain.gain.setValueAtTime(initial, ctx.currentTime);
        source.connect(gain);
        gain.connect(ctx.destination);
        sbGainNodesRef.current.set(connId, {
          source,
          gain,
          trackId: track.id,
        });
        setSbGainActive((prev) =>
          prev[connId] ? prev : { ...prev, [connId]: true }
        );
        return true;
      } catch (e) {
        console.warn("[VoiceMesh] sb gain node failed, fallback to <audio>", e);
        return false;
      }
    },
    [disconnectSbGainNode, getAudioCtx]
  );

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
      kind: "mic" | "cam" | "screen" | "screenAudio" | "sb",
      track: MediaStreamTrack | null
    ) => {
      let sender = peer.senders[kind];
      if (!sender) {
        if (!track) return;
        try {
          sender = peer.pc.addTrack(track);
          peer.senders[kind] = sender;
          peer.needsRenegotiation = true;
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
    sync("screenAudio", screenAudioTrackRef.current);
    sync("sb", sbTrackRef.current);
    // Лимиты битрейта: без них экран (1080p/60fps) забивает relay
    // на 5-10+ Мбит/с и звук тонет в очереди на ~20 секунд
    const tuneSender = (
      sender: RTCRtpSender | undefined,
      patch: Partial<RTCRtpEncodingParameters>
    ) => {
      if (!sender) return;
      try {
        const params = sender.getParameters();
        const enc = params.encodings?.[0] ?? {};
        const merged = { ...enc, ...patch };
        if (JSON.stringify(enc) === JSON.stringify(merged)) return;
        params.encodings = [merged];
        sender.setParameters(params).catch(() => {});
      } catch {}
    };
    if (screenTrackRef.current) {
      const q = screenQualityRef.current;
      const ad = adaptRef.current.get(peer.connId);
      tuneSender(peer.senders.screen, {
        maxBitrate:
          ad?.maxBitrate ??
          (q === "720" ? 800000 : q === "fps" ? 2500000 : 1500000),
        maxFramerate: ad?.maxFramerate ?? (q === "fps" ? 60 : 30),
        scaleResolutionDownBy: ad?.scale ?? 1,
      });
    }
    if (camTrackRef.current)
      tuneSender(peer.senders.cam, { maxBitrate: 1500000 });
    if (micTrackRef.current)
      tuneSender(peer.senders.mic, { priority: "high", maxBitrate: 48000 });
    if (screenAudioTrackRef.current)
      tuneSender(peer.senders.screenAudio, { maxBitrate: 128000 });
    if (sbTrackRef.current)
      tuneSender(peer.senders.sb, { maxBitrate: 128000 });
  }, []);

  const syncAllSenders = useCallback(() => {
    peersRef.current.forEach((peer) => syncPeerSenders(peer));
  }, [syncPeerSenders]);

  const closePeer = useCallback(
    (connId: string) => {
      const peer = peersRef.current.get(connId);
      if (!peer) return;
      peersRef.current.delete(connId);
      if (peer.disconnectTimer) clearTimeout(peer.disconnectTimer);
      disconnectGainNode(connId);
      disconnectSbGainNode(connId);
      try {
        peer.pc.close();
      } catch {}
      [micTrackRef, camTrackRef, screenTrackRef].forEach(() => {});
      refreshPeers();
    },
    [refreshPeers, disconnectGainNode, disconnectSbGainNode]
  );

  const createPeer = useCallback(
    (remoteConnId: string, remoteUserId: string, remoteName: string) => {
      const existing = peersRef.current.get(remoteConnId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      const peer: PeerRuntime = {
        connId: remoteConnId,
        userId: remoteUserId,
        name: remoteName,
        stream: new MediaStream(),
        screenStream: new MediaStream(),
        sbStream: new MediaStream(),
        micOn: true,
        screenActive: false,
        pc,
        senders: {},
        makingOffer: false,
        polite: connIdRef.current < remoteConnId,
        pendingCandidates: [],
        restartAttempts: 0,
      };

      pc.ontrack = (e) => {
        const track = e.track;
        const isScreenAudio =
          track.kind === "audio" &&
          !!peer.screenAudioTrackId &&
          track.id === peer.screenAudioTrackId;
        // Звуковая доска: по id из сигналинга, а если он ещё не дошёл —
        // это уже второй аудиотрек собеседника (первый — его микрофон)
        const hasExistingAudio = peer.stream.getAudioTracks().length > 0;
        const isSb =
          track.kind === "audio" &&
          !isScreenAudio &&
          ((!!peer.sbTrackId && track.id === peer.sbTrackId) ||
            (hasExistingAudio && track.id !== peer.screenAudioTrackId));
        if (isSb && !peer.sbTrackId) peer.sbTrackId = track.id;
        const attach = (t: MediaStreamTrack) => {
          const isScreenVid =
            t.kind === "video" &&
            ((!!peer.screenTrackId && t.id === peer.screenTrackId) ||
              (peer.screenActive && t.id !== peer.camTrackId));
          if (isScreenVid) {
            if (!peer.screenStream.getTracks().includes(t)) {
              peer.screenStream.addTrack(t);
            }
          } else if (
            t.kind === "audio" &&
            peer.screenAudioTrackId &&
            t.id === peer.screenAudioTrackId
          ) {
            if (!peer.screenStream.getTracks().includes(t)) {
              peer.screenStream.addTrack(t);
            }
          } else if (
            t.kind === "audio" &&
            (isSb || (peer.sbTrackId && t.id === peer.sbTrackId))
          ) {
            if (!peer.sbStream.getTracks().includes(t)) {
              peer.sbStream.addTrack(t);
            }
          } else if (!peer.stream.getTracks().includes(t)) {
            peer.stream.addTrack(t);
            if (t.kind === "video") peer.camTrackId = t.id;
          }
        };
        attach(track);
        if (track.kind === "audio" && !isScreenAudio && !isSb) {
          // Звук собеседника — через GainNode (громкость до 200% без краша)
          ensureGainForTrack(remoteConnId, track);
          track.onended = () => {
            const node = gainNodesRef.current.get(remoteConnId);
            if (node && node.trackId === track.id) {
              disconnectGainNode(remoteConnId);
            }
          };
        }
        if (track.kind === "audio" && isSb) {
          // Доска — своим GainNode: <audio>-элемент мог молчать
          ensureSbGainForTrack(remoteConnId, track);
          track.onended = () => {
            const swnode = sbGainNodesRef.current.get(remoteConnId);
            if (swnode && swnode.trackId === track.id) {
              disconnectSbGainNode(remoteConnId);
            }
          };
        }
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
        // Ответивший на первый оффер не предлагает второй, если после
        // answer ничего нового не добавилось (без дуэлей офферов)
        if (peer.answeredInitial && !peer.needsRenegotiation) return;
        peer.needsRenegotiation = false;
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

      pc.oniceconnectionstatechange = () => {
        const ice = pc.iceConnectionState;
        setPeerStats((prev) => ({
          ...prev,
          [remoteConnId]: {
            rttMs: prev[remoteConnId]?.rttMs ?? 0,
            packetLoss: prev[remoteConnId]?.packetLoss ?? 0,
            jitterMs: prev[remoteConnId]?.jitterMs ?? 0,
            state: prev[remoteConnId]?.state ?? pc.connectionState,
            ice,
            pair: prev[remoteConnId]?.pair,
            loc: prev[remoteConnId]?.loc,
            rem: prev[remoteConnId]?.rem,
            relayIp: prev[remoteConnId]?.relayIp,
            scr: prev[remoteConnId]?.scr,
          },
        }));
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        setPeerStats((prev) => ({
          ...prev,
          [remoteConnId]: {
            rttMs: prev[remoteConnId]?.rttMs ?? 0,
            packetLoss: prev[remoteConnId]?.packetLoss ?? 0,
            jitterMs: prev[remoteConnId]?.jitterMs ?? 0,
            state,
            ice: prev[remoteConnId]?.ice,
            pair: prev[remoteConnId]?.pair,
            loc: prev[remoteConnId]?.loc,
            rem: prev[remoteConnId]?.rem,
            relayIp: prev[remoteConnId]?.relayIp,
            scr: prev[remoteConnId]?.scr,
          },
        }));
        if (state === "connected") {
          peer.everConnected = true;
          peer.restartAttempts = 0;
          if (peer.disconnectTimer) {
            clearTimeout(peer.disconnectTimer);
            peer.disconnectTimer = undefined;
          }
          setAnyPeerConnected(true);
          return;
        }
        // Долгий стабильный звонок: при обрыве сети пробуем ICE-restart
        // с нарастающей задержкой, а не умираем сразу.
        const scheduleRestart = (delayMs: number) => {
          if (peer.disconnectTimer) clearTimeout(peer.disconnectTimer);
          peer.disconnectTimer = setTimeout(() => {
            if (pc.connectionState === "closed") return;
            if (pc.connectionState === "connected") return;
            if (peer.restartAttempts >= 6) {
              console.warn(
                "[VoiceMesh] ICE restart exhausted, recreating peer",
                remoteConnId
              );
              try {
                const info = { userId: peer.userId, name: peer.name };
                closePeer(remoteConnId);
                const fresh = createPeer(
                  remoteConnId,
                  info.userId,
                  info.name
                );
                void initiateOfferRef.current(fresh);
              } catch {}
              return;
            }
            peer.restartAttempts += 1;
            try {
              pc.restartIce();
            } catch {}
            void initiateOfferRef.current(peer, true);
          }, delayMs);
        };
        if (state === "disconnected")
          scheduleRestart(
            peer.everConnected ? 2500 + peer.restartAttempts * 2000 : 8000
          );
        if (state === "failed")
          scheduleRestart(3000 + peer.restartAttempts * 3000);
      };

      peersRef.current.set(remoteConnId, peer);
      syncPeerSenders(peer);
      refreshPeers();
      return peer;
    },
    [
      broadcastTo,
      refreshPeers,
      syncPeerSenders,
      ensureGainForTrack,
      disconnectGainNode,
      ensureSbGainForTrack,
      disconnectSbGainNode,
    ]
  );

  const initiateOffer = useCallback(
    async (peer: PeerRuntime, iceRestart = false) => {
      if (peer.makingOffer) return;
      peer.makingOffer = true;
      try {
        syncPeerSenders(peer);
        const offer = await peer.pc.createOffer(
          iceRestart ? { iceRestart: true } : undefined
        );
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
          peer.screenAudioTrackId = payload.audioTrackId;
          if (!payload.active) {
            // Если видео камеры ошибочно попало в screenStream — вернуть
            peer.screenStream
              .getVideoTracks()
              .slice()
              .forEach((vt) => {
                if (vt.id !== payload.trackId) {
                  peer.screenStream.removeTrack(vt);
                  if (!peer.stream.getTracks().includes(vt))
                    peer.stream.addTrack(vt);
                  peer.camTrackId = vt.id;
                }
              });
          }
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
          if (payload.active && payload.audioTrackId) {
            let atrack = peer.stream
              .getTracks()
              .find((t) => t.id === payload.audioTrackId);
            if (!atrack) {
              // Могли ошибочно принять аудио экрана за доску — забираем оттуда
              atrack = peer.sbStream
                .getTracks()
                .find((t) => t.id === payload.audioTrackId);
              if (atrack) disconnectSbGainNode(payload.from);
            }
            if (atrack) {
              peer.stream.removeTrack(atrack);
              peer.sbStream.removeTrack(atrack);
              if (!peer.screenStream.getTracks().includes(atrack)) {
                peer.screenStream.addTrack(atrack);
              }
            }
          }
          refreshPeers();
        }
        return;
      }
      if (payload.type === "sb") {
        const peer = peersRef.current.get(payload.from);
        if (peer) {
          peer.sbTrackId = payload.trackId;
          if (payload.trackId) {
            // Если трек успели подключить как микрофон через GainNode — снимаем
            const node = gainNodesRef.current.get(payload.from);
            if (node && node.trackId === payload.trackId)
              disconnectGainNode(payload.from);
            const track = peer.stream
              .getTracks()
              .find((t) => t.id === payload.trackId);
            if (track) {
              peer.stream.removeTrack(track);
              if (!peer.sbStream.getTracks().includes(track)) {
                peer.sbStream.addTrack(track);
              }
              ensureSbGainForTrack(payload.from, track);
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
          peer.answeredInitial = true;
          peer.needsRenegotiation = false;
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
          // Предлагает всегда один и тот же — у кого connId меньше.
          // (Раньше сравнивали joinedAt — время загрузки приложения: если
          // зашедший позже открыл приложение раньше, оффер не слал никто.)
          if (connIdRef.current < remote.connId) {
            void initiateOffer(peer);
          }
        }
      });
    };

    channel.on("presence", { event: "sync" }, () => {
      discoverPeers();
      // Подхватываем id треков экрана/звука доски из presence (для поздно зашедших)
      const state = channel.presenceState() as unknown as Record<
        string,
        Array<Record<string, unknown>>
      >;
      Object.entries(state).forEach(([key, vals]) => {
        const peer = peersRef.current.get(key);
        const first = vals?.[0];
        if (!peer || !first) return;
        peer.sbTrackId = (first.sbTrackId as string) || undefined;
        peer.screenAudioTrackId =
          (first.screenAudioTrackId as string) || undefined;
        if (first.screenTrackId)
          peer.screenTrackId = first.screenTrackId as string;
        const move = (tid: string | undefined, target: MediaStream) => {
          if (!tid) return;
          const node = gainNodesRef.current.get(key);
          if (node && node.trackId === tid) disconnectGainNode(key);
          const snode = sbGainNodesRef.current.get(key);
          if (snode && snode.trackId === tid && target !== peer.sbStream)
            disconnectSbGainNode(key);
          let t = peer.stream.getTracks().find((x) => x.id === tid);
          if (!t)
            t = peer.sbStream.getTracks().find((x) => x.id === tid);
          if (t && !target.getTracks().includes(t)) {
            peer.stream.removeTrack(t);
            peer.sbStream.removeTrack(t);
            target.addTrack(t);
          }
          if (target === peer.sbStream && t) ensureSbGainForTrack(key, t);
        };
        move(peer.sbTrackId, peer.sbStream);
        move(peer.screenAudioTrackId, peer.screenStream);
        move(peer.screenTrackId, peer.screenStream);
      });
    });
    channel.on("presence", { event: "join" }, ({ key, newPresences }) => {
      if (key === connId) return;
      const first = (newPresences as unknown as Array<Record<string, unknown>>)?.[0];
      const peer = createPeer(
        key,
        String(first?.userId ?? key),
        String(first?.name ?? key)
      );
      if (connId < key) void initiateOffer(peer);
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
          sbTrackId: sbTrackRef.current?.id,
          screenTrackId: screenTrackRef.current?.id,
          screenAudioTrackId: screenAudioTrackRef.current?.id,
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
        disconnectGainNode(peer.connId);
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
        resumeAudio();
        try {
          let track = micTrackRef.current;
          if (!track || track.readyState !== "live") {
            const micId = localStorage.getItem("cordly_mic_id") || "";
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: localStorage.getItem("cordly_echo") !== "off",
                noiseSuppression: localStorage.getItem("cordly_noise") !== "off",
                autoGainControl: true,
                ...(micId ? { deviceId: { exact: micId } } : {}),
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
    [broadcast, displayName, resumeAudio, syncAllSenders, userId]
  );

  const toggleCamera = useCallback(async () => {
    if (camTrackRef.current?.readyState === "live") {
      camTrackRef.current.stop();
      camTrackRef.current = null;
      setLocalCamTrack(null);
      setIsCamOn(false);
    } else {
      try {
        const camId = localStorage.getItem("cordly_cam_id") || "";
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            ...(camId ? { deviceId: { exact: camId } } : {}),
          },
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

  const updatePresenceIds = useCallback(() => {
    channelRef.current
      ?.track({
        userId,
        name: displayName,
        connId: connIdRef.current,
        joinedAt: joinedAtRef.current,
        sbTrackId: sbTrackRef.current?.id,
        screenTrackId: screenTrackRef.current?.id,
        screenAudioTrackId: screenAudioTrackRef.current?.id,
      })
      .catch(() => {});
  }, [displayName, userId]);

  const toggleScreen = useCallback(
    async (quality: ScreenQuality = "1080") => {
      screenQualityRef.current = quality;
      const stopScreen = () => {
        const oldId = screenTrackRef.current?.id;
        screenTrackRef.current?.stop();
        screenTrackRef.current = null;
        screenAudioTrackRef.current?.stop();
        screenAudioTrackRef.current = null;
        setLocalScreenTrack(null);
        setIsScreenOn(false);
        adaptRef.current.clear();
        syncAllSenders();
        updatePresenceIds();
        broadcast({
          to: "*",
          from: connIdRef.current,
          userId,
          name: displayName,
          type: "screen",
          active: false,
          trackId: oldId,
        });
      };
      if (screenTrackRef.current?.readyState === "live") {
        stopScreen();
        return;
      }
      try {
        const videoConstraints: DisplayMediaStreamOptions["video"] =
          quality === "720"
            ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
            : quality === "fps"
            ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } }
            : { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
        // audio: true — Chrome даст чекбокс «звук с экрана» для вкладки/окна.
        // Если браузер не умеет аудио в getDisplayMedia — пробуем просто видео.
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: videoConstraints,
            audio: true,
          });
        } catch (err) {
          if (err instanceof DOMException && err.name === "NotAllowedError")
            throw err;
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: videoConstraints,
          });
        }
        const track = stream.getVideoTracks()[0];
        try {
          (track as MediaStreamTrack & { contentHint?: string }).contentHint =
            "detail";
        } catch {}
        const audioTrack = stream.getAudioTracks()[0] ?? null;
        screenTrackRef.current = track;
        screenAudioTrackRef.current = audioTrack;
        setLocalScreenTrack(track);
        setIsScreenOn(true);
        const onEnd = () => stopScreen();
        track.onended = onEnd;
        if (audioTrack) audioTrack.onended = onEnd;
        syncAllSenders();
        updatePresenceIds();
        broadcast({
          to: "*",
          from: connIdRef.current,
          userId,
          name: displayName,
          type: "screen",
          active: true,
          trackId: track.id,
          audioTrackId: audioTrack?.id,
        });
      } catch (e) {
        console.error("[VoiceMesh] screen failed", e);
      }
    },
    [broadcast, displayName, syncAllSenders, updatePresenceIds, userId]
  );

  const playSoundboardSound = useCallback(
    (kind: string) => {
      const ctx = getAudioCtx();
      if (!ctx) return;
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      if (!sbDestRef.current) {
        sbDestRef.current = ctx.createMediaStreamDestination();
        // Шина звука доски: один вход — и в WebRTC-трек, и напрямую
        // в локальный мониторинг. Раньше звук шёл только через
        // MediaStreamDestination, и Chrome мог отдавать в него тишину.
        sbBusRef.current = ctx.createGain();
        sbBusRef.current.gain.value = 1;
        sbBusRef.current.connect(sbDestRef.current);
        const monitor = ctx.createGain();
        monitor.gain.value = 0.7;
        sbBusRef.current.connect(monitor);
        monitor.connect(ctx.destination);
        sbTrackRef.current =
          sbDestRef.current.stream.getAudioTracks()[0] ?? null;
      }
      // Каждый клик: доска могла ещё не уйти новым собеседникам,
      // а сигнал с id трека дошёл не ко всем — повторяем для надёжности
      syncAllSenders();
      updatePresenceIds();
      broadcast({
        to: "*",
        from: connIdRef.current,
        userId,
        name: displayName,
        type: "sb",
        trackId: sbTrackRef.current?.id,
      });
      const sbOut = sbBusRef.current ?? sbDestRef.current;
      if (sbOut) synthSoundboard(kind, ctx, sbOut);
    },
    [broadcast, displayName, getAudioCtx, syncAllSenders, updatePresenceIds, userId]
  );

  // Останавливаем локальные треки при размонтировании
  useEffect(() => {
    return () => {
      micTrackRef.current?.stop();
      camTrackRef.current?.stop();
      screenTrackRef.current?.stop();
      screenAudioTrackRef.current?.stop();
      micTrackRef.current = null;
      camTrackRef.current = null;
      screenTrackRef.current = null;
      screenAudioTrackRef.current = null;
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
        let lvl = 0;
        const all = [
          ...peer.stream.getAudioTracks(),
          ...peer.sbStream.getAudioTracks(),
          ...peer.screenStream.getAudioTracks(),
        ];
        for (const tr of all) lvl = Math.max(lvl, levelOf(tr));
        next[peer.connId] = lvl > 0.06;
      });
      setSpeakingByConn((prev) =>
        JSON.stringify(prev) === JSON.stringify(next) ? prev : next
      );
    }, 150);
    return () => clearInterval(id);
  }, []);

  // Адаптация демки под реальный канал: каждые 2с читаем availableOutgoingBitrate
  // из RTCP/TWCC и режем битрейт/FPS/разрешение экрана (вниз быстро, вверх медленно).
  // На слабом инете демка плавно упрощается вместо того, чтобы вешать звонок.
  useEffect(() => {
    const id = setInterval(async () => {
      const peers = Array.from(peersRef.current.values());
      for (const peer of peers) {
        const sender = peer.senders.screen;
        if (!sender || !screenTrackRef.current) continue;
        try {
          const report = await peer.pc.getStats();
          let avail: number | undefined;
          report.forEach((s) => {
            const st = s as unknown as {
              type?: string;
              availableOutgoingBitrate?: number;
            };
            if (
              st.type === "remote-inbound-rtp" &&
              typeof st.availableOutgoingBitrate === "number"
            )
              avail = st.availableOutgoingBitrate;
          });
          const q = screenQualityRef.current;
          const presetCap =
            q === "720" ? 800000 : q === "fps" ? 2500000 : 1500000;
          const presetFps = q === "fps" ? 60 : 30;
          const cur = adaptRef.current.get(peer.connId) ?? {
            maxBitrate: presetCap,
            maxFramerate: presetFps,
            scale: 1,
            lastChange: 0,
          };
          let targetBitrate = cur.maxBitrate;
          if (avail && avail > 0) {
            const budget = Math.min(
              presetCap,
              Math.max(300000, Math.floor(avail * 0.8))
            );
            targetBitrate =
              budget < cur.maxBitrate
                ? Math.max(budget, Math.floor(cur.maxBitrate * 0.6))
                : Math.min(
                    budget,
                    Math.floor(cur.maxBitrate * 1.2) + 50000
                  );
          }
          let targetFps = presetFps;
          if (targetBitrate < 450000) targetFps = 10;
          else if (targetBitrate < 700000) targetFps = 15;
          else if (targetBitrate < 1000000 && presetFps > 20) targetFps = 20;
          const targetScale =
            targetBitrate < 600000 ? 2 : targetBitrate < 900000 ? 1.5 : 1;
          const nowTs = Date.now();
          const changed =
            targetBitrate !== cur.maxBitrate ||
            targetFps !== cur.maxFramerate ||
            targetScale !== cur.scale;
          adaptRef.current.set(peer.connId, {
            maxBitrate: targetBitrate,
            maxFramerate: targetFps,
            scale: targetScale,
            lastChange: changed ? nowTs : cur.lastChange,
          });
          if (changed && nowTs - cur.lastChange >= 3000) {
            const params = sender.getParameters();
            const enc = params.encodings?.[0] ?? {};
            params.encodings = [
              {
                ...enc,
                maxBitrate: targetBitrate,
                maxFramerate: targetFps,
                scaleResolutionDownBy: targetScale,
              },
            ];
            await sender.setParameters(params).catch(() => {});
          }
          const scrTxt = `экран=${Math.round(targetBitrate / 1000)}k/${targetFps}fps${targetScale > 1 ? `/x${targetScale}` : ""}`;
          setPeerStats((prev) =>
            prev[peer.connId]
              ? {
                  ...prev,
                  [peer.connId]: { ...prev[peer.connId], scr: scrTxt },
                }
              : prev
          );
        } catch {}
      }
    }, 2000);
    return () => clearInterval(id);
  }, []);

  // Страховка: если соединение висит в "new" (оффер не ушёл по гонкам событий),
  // назначенный предлагающий стартует его сам
  useEffect(() => {
    const checkingSince = new Map<string, number>();
    const id = setInterval(() => {
      peersRef.current.forEach((peer) => {
        if (
          peer.pc.connectionState === "new" &&
          connIdRef.current < peer.connId &&
          !peer.makingOffer
        ) {
          void initiateOfferRef.current(peer);
          return;
        }
        if (peer.makingOffer || peer.everConnected) {
          checkingSince.delete(peer.connId);
          return;
        }
        if (peer.pc.iceConnectionState === "checking") {
          const nowTs = Date.now();
          const since = checkingSince.get(peer.connId);
          if (!since) {
            checkingSince.set(peer.connId, nowTs);
            return;
          }
          const elapsed = nowTs - since;
          if (connIdRef.current >= peer.connId) return; // только предлагающий
          if (!peer.pc.remoteDescription && elapsed > 12000) {
            // Ответ потерян — пересылаем оффер
            checkingSince.set(peer.connId, nowTs);
            void initiateOfferRef.current(peer);
          } else if (peer.pc.remoteDescription && elapsed > 25000) {
            // Кандидаты не встречаются — полный ICE-рестарт
            checkingSince.delete(peer.connId);
            try {
              peer.pc.restartIce();
            } catch {}
            void initiateOfferRef.current(peer, true);
          }
        } else {
          checkingSince.delete(peer.connId);
        }
      });
    }, 3000);
    return () => clearInterval(id);
  }, []);

  // Статистика связи каждые 2 секунды (RTT/потери/джиттер) для индикатора качества
  useEffect(() => {
    const id = setInterval(async () => {
      const entries = Array.from(peersRef.current.values());
      if (entries.length === 0) return;
      for (const peer of entries) {
        try {
          const report = await peer.pc.getStats();
          let rttMs = peerStats[peer.connId]?.rttMs ?? 0;
          let packetLoss = peerStats[peer.connId]?.packetLoss ?? 0;
          let jitterMs = peerStats[peer.connId]?.jitterMs ?? 0;
          let pair = peerStats[peer.connId]?.pair;
          const candById: Record<string, { candidateType?: string }> = {};
          const tally = { lh: 0, ls: 0, lr: 0, rh: 0, rs: 0, rr: 0 };
          report.forEach((s) => {
            if (s.type === "local-candidate" || s.type === "remote-candidate") {
              candById[s.id] = s as { candidateType?: string };
              const ct = (s as { candidateType?: string }).candidateType ?? "";
              if (s.type === "local-candidate") {
                if (ct === "host") tally.lh++;
                else if (ct === "srflx") tally.ls++;
                else if (ct === "relay") tally.lr++;
              } else {
                if (ct === "host") tally.rh++;
                else if (ct === "srflx") tally.rs++;
                else if (ct === "relay") tally.rr++;
              }
            }
          });
          let relayIp = peerStats[peer.connId]?.relayIp;
          if (!relayIp) {
            report.forEach((s) => {
              const sc = s as unknown as { candidateType?: string; ip?: string; address?: string };
              if (
                !relayIp &&
                s.type === "local-candidate" &&
                sc.candidateType === "relay"
              )
                relayIp = sc.ip ?? sc.address;
            });
          }
          const locStr = `h${tally.lh}s${tally.ls}r${tally.lr}`;
          const remStr = `h${tally.rh}s${tally.rs}r${tally.rr}`;
          report.forEach((s) => {
            if (s.type === "remote-inbound-rtp") {
              if (typeof s.roundTripTime === "number")
                rttMs = s.roundTripTime * 1000;
              if (typeof s.fractionPacketsLost === "number")
                packetLoss = s.fractionPacketsLost;
              if (typeof s.jitter === "number") jitterMs = s.jitter * 1000;
            }
            if (
              s.type === "candidate-pair" &&
              (s.nominated || s.state === "succeeded")
            ) {
              const lc = candById[s.localCandidateId as string];
              const rc = candById[s.remoteCandidateId as string];
              const pp2 = `${lc?.candidateType ?? "?"}-${rc?.candidateType ?? "?"}`;
              if (s.nominated || !pair || pair.includes("?")) pair = pp2;
              if (
                !rttMs &&
                typeof s.currentRoundTripTime === "number"
              ) {
                rttMs = s.currentRoundTripTime * 1000;
              }
            }
          });
          setPeerStats((prev) => ({
            ...prev,
            [peer.connId]: {
              rttMs,
              packetLoss,
              jitterMs,
              state: peer.pc.connectionState,
              ice: peer.pc.iceConnectionState,
              pair,
              loc: locStr,
              rem: remStr,
              relayIp,
              scr: prev[peer.connId]?.scr,
            },
          }));
        } catch {}
      }
    }, 2000);
    return () => clearInterval(id);
    // peerStats намеренно не в deps — читаем только для фолбэка значений
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    setPeerGain,
    gainActive,
    sbGainActive,
    ctxRunning,
    resumeAudio,
    setPeerVolume,
    setPeerMuted,
    setHiddenVideo,
    setMicEnabled,
    toggleCamera,
    toggleScreen,
    playSoundboardSound,
    peerStats,
    anyPeerConnected,
  };

  return (
    <VoiceMeshContext.Provider value={value}>{children}</VoiceMeshContext.Provider>
  );
}
