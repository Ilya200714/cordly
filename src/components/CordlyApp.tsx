"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type {
  AuditLog,
  CallSignal,
  Channel,
  DirectMessage,
  Friendship,
  Message,
  MessageReminder,
  PollData,
  Profile,
  ReactionsMap,
  SavedItem,
  ScheduledMessage,
  Server,
  ServerBan,
  ServerEmoji,
  ServerEvent,
  ServerMember,
  ServerRole,
  Sticker,
  UserBlock,
  UserNote,
  UserStatus,
  WebhookRow,
} from "@/types/db";
import {
  VoiceConnection,
  VoiceStage,
  type VoiceMemberInfo,
} from "@/components/VoicePanel";
import { SettingsModal } from "@/components/SettingsModal";
import {
  sounds,
  startIncomingRing,
  startOutgoingRing,
  stopAllRings,
  stopIncomingRing,
  stopOutgoingRing,
} from "@/lib/sounds";

const EMOJIS = ["😀", "😂", "🔥", "❤️", "🚀", "👍", "👀", "🎉", "😮", "😢", "💯", "✅", "⚡", "🤝", "😎", "🤔", "🧠", "🎮"];
const QUICK_REACTIONS = ["👍", "❤️", "🔥", "😂", "🚀"];
const AVATAR_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899"];

const STATUS_DOT: Record<UserStatus, string> = {
  online: "bg-emerald-400",
  idle: "bg-amber-400",
  dnd: "bg-rose-500",
  invisible: "bg-zinc-500",
};

const STATUS_LABEL: Record<UserStatus, string> = {
  online: "В сети",
  idle: "Нет на месте",
  dnd: "Не беспокоить",
  invisible: "Невидимый",
};

const GIFS = [
  "https://media.giphy.com/media/v1.Y2lkPTc5MGI3NjExaG5tYnQ4Zm9tZGd5YnQ5a3h4b2R5eG5xY2x4b2R5eG5xY2x4b2R5/JIX9t2j0ZTN9S/giphy.gif",
  "https://media.giphy.com/media/3o7aD2saalBwwftBIY/giphy.gif",
  "https://media.giphy.com/media/l0HlBO7eyXzSZkJri/giphy.gif",
  "https://media.giphy.com/media/26tn33aiTi1jkl6H6/giphy.gif",
  "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
  "https://media.giphy.com/media/3oriO0OEd9QIDdllqo/giphy.gif",
];

const ROLE_PERMISSIONS: { id: string; label: string; desc: string }[] = [
  { id: "administrator", label: "Администратор", desc: "Все права сразу" },
  { id: "manage_server", label: "Управление сервером", desc: "Баннер, правила, эмодзи" },
  { id: "manage_channels", label: "Управление каналами", desc: "Создание каналов" },
  { id: "manage_roles", label: "Управление ролями", desc: "Выдача ролей и мутов" },
  { id: "kick_members", label: "Кикать участников", desc: "Выгонять с сервера" },
  { id: "ban_members", label: "Банить участников", desc: "Бан навсегда + разбан" },
  { id: "mute_members", label: "Замьютить участников", desc: "Тайм-аут на время" },
  { id: "pin_messages", label: "Закреплять сообщения", desc: "Pin чужих сообщений" },
  { id: "delete_messages", label: "Удалять сообщения", desc: "Модерация чата" },
];

function extractFirstUrl(content: string): string | null {
  const m = content.match(/https?:\/\/[^\s<]+/);
  return m ? m[0] : null;
}

function LinkPreview({ url }: { url: string }) {
  const yt = url.match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,20})/
  );
  const isDirectImage = /\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i.test(url);
  const isDirectVideo = /\.(mp4|webm|mov)(\?.*)?$/i.test(url);
  if (isDirectVideo) {
    return (
      <video
        src={url}
        controls
        className="mt-2 max-w-sm max-h-72 rounded-xl border border-white/10 bg-black"
      />
    );
  }
  if (yt) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="mt-2 flex max-w-sm items-center gap-3 rounded-xl border border-white/10 bg-black/30 p-2.5 hover:border-red-400/40 transition"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`}
          alt=""
          className="w-28 h-16 object-cover rounded-lg shrink-0 bg-black"
        />
        <span className="min-w-0">
          <span className="block text-xs font-bold text-red-400">
            ▶ YouTube
          </span>
          <span className="block text-[11px] text-zinc-400 truncate">
            {url.replace(/^https?:\/\//, "")}
          </span>
        </span>
      </a>
    );
  }
  if (isDirectImage) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block mt-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt=""
          className="max-w-sm max-h-72 rounded-xl border border-white/10"
        />
      </a>
    );
  }
  let host = url;
  try {
    host = new URL(url).hostname;
  } catch {}
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="mt-2 flex max-w-sm items-center gap-3 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 hover:border-sky-400/40 transition"
    >
      <span className="text-lg shrink-0">🔗</span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-sky-300 truncate">
          {host}
        </span>
        <span className="block text-[11px] text-zinc-500 truncate">
          {url.replace(/^https?:\/\//, "")}
        </span>
      </span>
    </a>
  );
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDate(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function sameDay(a?: string | null, b?: string | null) {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

function pluralServers(n: number) {
  if (n === 1) return "общий сервер";
  if (n >= 2 && n <= 4) return "общих сервера";
  return "общих серверов";
}

function escapeHtml(str: string) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMarkdown(
  raw: string,
  highlightName?: string | null,
  emojiMap?: Record<string, string>
) {
  let s = escapeHtml(raw);
  // Упоминание меня — прячем за плейсхолдер, вернём яркой подсветкой ниже
  const mentionToken = "MENTIONME";
  if (highlightName) {
    const esc = highlightName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(
      new RegExp("@" + esc + "(?![A-Za-zА-Яа-я0-9_])", "gi"),
      mentionToken
    );
  }
  s = s.replace(
    /`([^`]+)`/g,
    '<code class="bg-white/10 px-1.5 py-0.5 rounded-md font-mono text-[13px]">$1</code>'
  );
  // Спойлер ||текст|| — размыт, открывается при наведении
  s = s.replace(
    /\|\|([^|\n]+)\|\|/g,
    '<span class="bg-zinc-500/60 text-transparent px-1 rounded blur-[3px] hover:text-inherit hover:blur-0 transition-all select-none">$1</span>'
  );
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  s = s.replace(
    /@([A-Za-zА-Яа-я0-9_]+)/g,
    '<span class="bg-indigo-500/25 text-indigo-200 px-1 rounded font-medium">@$1</span>'
  );
  if (highlightName) {
    s = s.split(mentionToken).join(
      `<span class="bg-amber-400/40 text-amber-100 px-1 rounded font-bold">@${escapeHtml(highlightName)}</span>`
    );
  }
  // Кастомные эмодзи сервера :name:
  if (emojiMap) {
    s = s.replace(/:([a-z0-9_]+):/gi, (m, name) => {
      const url = emojiMap[String(name).toLowerCase()];
      return url
        ? `<img src="${url}" alt="${m}" class="inline-block w-5 h-5 align-[-4px] rounded mx-0.5" />`
        : m;
    });
  }
  s = s.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noreferrer" class="text-sky-400 hover:underline">$1</a>'
  );
  return s;
}

export function CordlyApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Auth form
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Theme & UI
  const [dark, setDark] = useState(true);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [showMembers, setShowMembers] = useState(true);
  const [showEmoji, setShowEmoji] = useState(false);
  const [emojiTab, setEmojiTab] = useState<"emoji" | "stickers">("emoji");
  const [stickersList, setStickersList] = useState<Sticker[]>([]);
  const [uploadingSticker, setUploadingSticker] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduleWhen, setScheduleWhen] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [toast, setToast] = useState<{ msg: string; kind: "error" | "ok" } | null>(null);

  // App data
  const [me, setMe] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [servers, setServers] = useState<Server[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [dms, setDms] = useState<DirectMessage[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [serverMembers, setServerMembers] = useState<ServerMember[]>([]);
  const [membershipRows, setMembershipRows] = useState<ServerMember[]>([]);

  // Mode: server vs DM vs Friends home (default to DM/Friends on login)
  const [mode, setMode] = useState<"server" | "dm">("dm");
  const [friendsTab, setFriendsTab] = useState<"online" | "all" | "pending" | "add">("online");
  const [friendSearch, setFriendSearch] = useState("");
  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [activeDmUserId, setActiveDmUserId] = useState<string | null>(null);
  const [activeVoiceChannel, setActiveVoiceChannel] = useState<Channel | null>(null);
  const [voiceMembers, setVoiceMembers] = useState<VoiceMemberInfo[]>([]);
  const [voiceDeafened, setVoiceDeafened] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceSpeakingSelf, setVoiceSpeakingSelf] = useState(false);
  const [voiceScreenSelf, setVoiceScreenSelf] = useState(false);
  const [voiceHandRaised, setVoiceHandRaised] = useState(false);
  // Voice presence: кто сейчас в голосовом канале на сервере или в ЛС-звонке
  type VoicePresenceInfo = {
    userId: string;
    name: string;
    serverId: string | null;
    channelId: string | null;
    channelName: string | null;
    dmRoom: string | null;
    speaking: boolean;
    muted: boolean;
    screen: boolean;
    hand: boolean;
  };
  const [voicePresence, setVoicePresence] = useState<
    Record<string, VoicePresenceInfo>
  >({});
  const [viewVoiceStage, setViewVoiceStage] = useState(false);
  // DM-звонки (личные сообщения)
  const [dmCallUserId, setDmCallUserId] = useState<string | null>(null);
  const [dmCallWithVideo, setDmCallWithVideo] = useState(false);
  const [incomingCall, setIncomingCall] = useState<CallSignal | null>(null);
  // v6: обобщённый звонок (1-на-1 или групповой), мини-плеер
  const [dmCallRoom, setDmCallRoom] = useState<string | null>(null);
  const [dmCallTitle, setDmCallTitle] = useState("");
  const [dmCallMinimized, setDmCallMinimized] = useState(false);
  const [showGroupCall, setShowGroupCall] = useState(false);
  const [groupSelected, setGroupSelected] = useState<string[]>([]);

  // v6: профиль-попап, заметки, блокировки, сохранённое
  const [popoutUserId, setPopoutUserId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [savedItems, setSavedItems] = useState<SavedItem[]>([]);
  const [viewSaved, setViewSaved] = useState(false);

  // v6: статус-меню, typing, непрочитанное
  const [showStatusMenu, setShowStatusMenu] = useState(false);
  const [quickCustomStatus, setQuickCustomStatus] = useState("");
  const [typingUsers, setTypingUsers] = useState<
    Record<string, { name: string; exp: number }>
  >({});
  const [unreadChannels, setUnreadChannels] = useState<Record<string, number>>(
    {}
  );
  const [unreadDms, setUnreadDms] = useState<Record<string, number>>({});
  const [allChannelMeta, setAllChannelMeta] = useState<
    { id: string; server_id: string; type: string; name: string }[]
  >([]);

  // v6: роли сервера, баны, эмодзи
  const [serverRoles, setServerRoles] = useState<ServerRole[]>([]);
  const [serverBans, setServerBans] = useState<ServerBan[]>([]);
  const [serverEmojis, setServerEmojis] = useState<ServerEmoji[]>([]);
  const [showServerManage, setShowServerManage] = useState(false);
  const [memberManageUserId, setMemberManageUserId] = useState<string | null>(
    null
  );
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleColor, setNewRoleColor] = useState("#6366f1");
  const [newRolePerms, setNewRolePerms] = useState<string[]>([]);
  const [srvBannerUrl, setSrvBannerUrl] = useState("");
  const [srvWelcome, setSrvWelcome] = useState("");
  const [srvRules, setSrvRules] = useState("");
  const [srvInviteMax, setSrvInviteMax] = useState("");
  const [srvInviteDays, setSrvInviteDays] = useState("");
  const [srvVerification, setSrvVerification] = useState("0");
  const [auditList, setAuditList] = useState<AuditLog[]>([]);
  const [serverEvents, setServerEvents] = useState<ServerEvent[]>([]);
  const [webhooksList, setWebhooksList] = useState<WebhookRow[]>([]);
  const [eventTitle, setEventTitle] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [eventWhen, setEventWhen] = useState("");
  const [webhookName, setWebhookName] = useState("");
  const [webhookChannelId, setWebhookChannelId] = useState("");
  const [lastWebhookUrl, setLastWebhookUrl] = useState("");
  const [emojiNameInput, setEmojiNameInput] = useState("");
  const [emojiUrlInput, setEmojiUrlInput] = useState("");
  const [newChannelCategory, setNewChannelCategory] = useState("");
  const [newChannelSlowmode, setNewChannelSlowmode] = useState("0");

  // v6: опросы, треды, закрепы, drag&drop, быстрый переход
  const [pollMode, setPollMode] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [threadRootId, setThreadRootId] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<Message[]>([]);
  const [threadText, setThreadText] = useState("");
  const [showPinned, setShowPinned] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showGif, setShowGif] = useState(false);
  const [showQuickSwitch, setShowQuickSwitch] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );

  // Composer
  const [msgText, setMsgText] = useState("");
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Modals
  const [showServerModal, setShowServerModal] = useState(false);
  const [showChannelModal, setShowChannelModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showAddFriendsModal, setShowAddFriendsModal] = useState(false);
  const [inviteInput, setInviteInput] = useState("");
  const [newServerName, setNewServerName] = useState("");
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelType, setNewChannelType] = useState<"text" | "voice">("text");
  const [profName, setProfName] = useState("");
  const [profStatus, setProfStatus] = useState<UserStatus>("online");
  const [profCustom, setProfCustom] = useState("");
  const [profColor, setProfColor] = useState("#6366f1");

  const bottomRef = useRef<HTMLDivElement>(null);

  // Оптимистичная отправка: temp-сообщения ждут подтверждения от БД/Realtime
  const pendingTempsRef = useRef<Set<string>>(new Set());
  const currentCallSignalRef = useRef<string | null>(null);
  const profilesRef = useRef<Profile[]>([]);
  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);

  // v6 refs (для Realtime-обработчиков без устаревших замыканий)
  const activeChannelRef = useRef<string | null>(null);
  const activeDmRef = useRef<string | null>(null);
  const modeRef = useRef(mode);
  const blockedRef = useRef<string[]>([]);
  const dmCallRoomRef = useRef<string | null>(null);
  const dmCallConnectedRef = useRef(false);
  const outgoingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingChannelRef = useRef<import("@supabase/supabase-js").RealtimeChannel | null>(null);
  // --- Voice presence: анонсируем себя в общем канале, чтобы другие видели
  // нас в голосовом канале сервера / в ЛС-звонке ещё до входа ---
  const vpChannelRef = useRef<import("@supabase/supabase-js").RealtimeChannel | null>(null);
  const vpSubscribedRef = useRef(false);
  const vpLastSentRef = useRef(0);
  const vpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vpStateRef = useRef<Omit<VoicePresenceInfo, "userId">>({
    name: "",
    serverId: null,
    channelId: null,
    channelName: null,
    dmRoom: null,
    speaking: false,
    muted: false,
    screen: false,
    hand: false,
  });
  const publishVoicePresence = useCallback(
    (force = false) => {
      const ch = vpChannelRef.current;
      const uid = session?.user?.id;
      if (!ch || !vpSubscribedRef.current || !uid) return;
      const send = () => {
        vpLastSentRef.current = Date.now();
        void ch.track({ userId: uid, ...vpStateRef.current }).catch(() => {});
      };
      if (!force && Date.now() - vpLastSentRef.current < 350) {
        if (!vpTimerRef.current) {
          vpTimerRef.current = setTimeout(() => {
            vpTimerRef.current = null;
            send();
          }, 360);
        }
        return;
      }
      send();
    },
    [session?.user?.id]
  );
  useEffect(() => {
    if (!me) return;
    vpStateRef.current = {
      name: me.display_name,
      serverId: activeVoiceChannel ? activeServerId : null,
      channelId: activeVoiceChannel?.id ?? null,
      channelName: activeVoiceChannel?.name ?? null,
      dmRoom: dmCallRoom,
      speaking: voiceSpeakingSelf && (!!activeVoiceChannel || !!dmCallRoom),
      muted: voiceMuted || voiceDeafened,
      screen: voiceScreenSelf && (!!activeVoiceChannel || !!dmCallRoom),
      hand: voiceHandRaised && (!!activeVoiceChannel || !!dmCallRoom),
    };
    publishVoicePresence();
  }, [
    me,
    activeVoiceChannel,
    activeServerId,
    dmCallRoom,
    voiceSpeakingSelf,
    voiceScreenSelf,
    voiceHandRaised,
    voiceMuted,
    voiceDeafened,
    publishVoicePresence,
  ]);
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    const channel = supabase.channel("voice-presence:all", {
      config: { presence: { key: uid } },
    });
    vpChannelRef.current = channel;
    const syncPresence = () => {
      const state = channel.presenceState() as unknown as Record<
        string,
        Array<Record<string, unknown>>
      >;
      const map: Record<string, VoicePresenceInfo> = {};
      Object.values(state).forEach((vals) => {
        const v = vals?.[0];
        if (!v || !v.userId) return;
        map[String(v.userId)] = {
          userId: String(v.userId),
          name: String(v.name ?? ""),
          serverId: (v.serverId as string | null) ?? null,
          channelId: (v.channelId as string | null) ?? null,
          channelName: (v.channelName as string | null) ?? null,
          dmRoom: (v.dmRoom as string | null) ?? null,
          speaking: !!v.speaking,
          muted: !!v.muted,
          screen: !!v.screen,
          hand: !!v.hand,
        };
      });
      setVoicePresence(map);
    };
    channel.on("presence", { event: "sync" }, syncPresence);
    channel.on("presence", { event: "join" }, syncPresence);
    channel.on("presence", { event: "leave" }, syncPresence);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        vpSubscribedRef.current = true;
        publishVoicePresence(true);
      } else if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        vpSubscribedRef.current = false;
      }
    });
    return () => {
      vpSubscribedRef.current = false;
      vpChannelRef.current = null;
      if (vpTimerRef.current) {
        clearTimeout(vpTimerRef.current);
        vpTimerRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id, publishVoicePresence]);

  // --- v7: черновики сообщений по каналам/ЛС (localStorage) ---
  const msgTextRef = useRef("");
  useEffect(() => {
    msgTextRef.current = msgText;
  }, [msgText]);
  const draftKey =
    mode === "dm"
      ? activeDmUserId && !viewSaved
        ? `dm:${activeDmUserId}`
        : null
      : activeChannelId
      ? `ch:${activeChannelId}`
      : null;
  const prevDraftKeyRef = useRef<string | null>(null);
  const editingMsgRef = useRef<string | null>(null);
  useEffect(() => {
    editingMsgRef.current = editingMsgId;
  }, [editingMsgId]);
  useEffect(() => {
    const prev = prevDraftKeyRef.current;
    if (draftKey === prev) return;
    if (prev && !editingMsgRef.current) {
      const t = msgTextRef.current;
      if (t) localStorage.setItem(`cordly_draft:${prev}`, t);
      else localStorage.removeItem(`cordly_draft:${prev}`);
    }
    prevDraftKeyRef.current = draftKey;
    if (draftKey && !editingMsgRef.current) {
      setMsgText(localStorage.getItem(`cordly_draft:${draftKey}`) ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // --- v7: уровни уведомлений по каналам/ЛС (all | mentions | none) ---
  const notifLevelFor = (key: string): "all" | "mentions" | "none" => {
    const v = localStorage.getItem(`cordly_notif:${key}`);
    return v === "mentions" || v === "none" ? v : "all";
  };
  const cycleNotifLevel = (key: string) => {
    const cur = notifLevelFor(key);
    const next = cur === "all" ? "mentions" : cur === "mentions" ? "none" : "all";
    localStorage.setItem(`cordly_notif:${key}`, next);
    notify(
      `Уведомления: ${
        next === "all" ? "все" : next === "mentions" ? "только упоминания" : "выключены"
      }`,
      "ok"
    );
  };

  // --- v7: напоминания и запланированные сообщения (поллер раз в 30 сек) ---
  const scheduleReminder = async (title: string, body: string, delayMs: number) => {
    if (!session?.user) return;
    const { error } = await supabase.from("message_reminders").insert({
      user_id: session.user.id,
      remind_at: new Date(Date.now() + delayMs).toISOString(),
      title,
      body: body.slice(0, 160),
      url: "/",
    });
    if (error)
      notify(`Напоминание не создалось (выполни upgrade_v7.sql): ${error.message}`);
    else notify("Напоминание установлено ⏰", "ok");
  };
  const toLocalInput = (d: Date) => {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(
      d.getHours()
    )}:${p(d.getMinutes())}`;
  };
  const scheduleSend = async () => {
    if (!session?.user || !msgText.trim() || !scheduleWhen) return;
    const when = new Date(scheduleWhen);
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now()) {
      notify("Выбери время в будущем");
      return;
    }
    const { error } = await supabase.from("scheduled_messages").insert({
      user_id: session.user.id,
      server_id: mode === "server" ? activeServerId : null,
      channel_id: mode === "server" ? activeChannelId : null,
      receiver_id: mode === "dm" ? activeDmUserId : null,
      content: msgText.trim(),
      send_at: when.toISOString(),
    });
    if (error)
      notify(`Не запланировалось (выполни upgrade_v7.sql): ${error.message}`);
    else {
      setMsgText("");
      setShowSchedule(false);
      notify(
        `Сообщение запланировано на ${when.toLocaleString("ru-RU")}`,
        "ok"
      );
    }
  };
  const uploadSticker = async (file: File) => {
    if (!session?.user) return;
    setUploadingSticker(true);
    try {
      const ext =
        (file.name.split(".").pop() || "png")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "") || "png";
      const path = `stickers/${session.user.id}_${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("chat-images")
        .upload(path, file, { contentType: file.type || undefined });
      if (error) throw error;
      const { data: pub } = supabase.storage
        .from("chat-images")
        .getPublicUrl(path);
      const name = file.name.replace(/\.[^.]+$/, "").slice(0, 40) || "Стикер";
      const { data, error: insErr } = await supabase
        .from("stickers")
        .insert({ user_id: session.user.id, name, url: pub.publicUrl })
        .select()
        .single();
      if (insErr) throw insErr;
      if (data) setStickersList((prev) => [data as Sticker, ...prev]);
      notify("Стикер добавлен! 🏷", "ok");
    } catch (e) {
      notify(
        `Стикер не загрузился (выполни upgrade_v7.sql): ${
          e instanceof Error ? e.message : "ошибка"
        }`
      );
    } finally {
      setUploadingSticker(false);
    }
  };
  const deleteSticker = async (id: string) => {
    setStickersList((prev) => prev.filter((s) => s.id !== id));
    await supabase.from("stickers").delete().eq("id", id);
  };
  useEffect(() => {
    if (!session?.user) return;
    void supabase
      .from("stickers")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(120)
      .then(({ data }) => setStickersList((data ?? []) as Sticker[]));
  }, [session?.user?.id]);
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    const tick = async () => {
      const nowIso = new Date().toISOString();
      const { data: rems } = await supabase
        .from("message_reminders")
        .select("*")
        .eq("user_id", uid)
        .eq("done", false)
        .lte("remind_at", nowIso)
        .limit(10);
      for (const r of (rems ?? []) as MessageReminder[]) {
        notifyBrowser(r.title, r.body, { force: true, url: r.url || "/" });
        sounds.mention();
        await supabase
          .from("message_reminders")
          .update({ done: true })
          .eq("id", r.id);
      }
      const { data: sched } = await supabase
        .from("scheduled_messages")
        .select("*")
        .eq("user_id", uid)
        .lte("send_at", nowIso)
        .limit(10);
      for (const s of (sched ?? []) as ScheduledMessage[]) {
        if (s.channel_id) {
          await supabase.from("messages").insert({
            channel_id: s.channel_id,
            author_id: uid,
            content: s.content,
          });
        } else if (s.receiver_id) {
          await supabase.from("direct_messages").insert({
            sender_id: uid,
            receiver_id: s.receiver_id,
            content: s.content,
          });
        }
        await supabase.from("scheduled_messages").delete().eq("id", s.id);
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  // --- v7: авто-статус «нет на месте» при простое 5 минут ---
  const lastActivityRef = useRef(Date.now());
  const autoIdleRef = useRef(false);
  const meStatusRef = useRef<UserStatus>("online");
  useEffect(() => {
    meStatusRef.current = me?.status ?? "online";
  }, [me?.status]);
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    const mark = () => {
      lastActivityRef.current = Date.now();
      if (autoIdleRef.current) {
        autoIdleRef.current = false;
        void supabase
          .from("profiles")
          .update({ status: "online" })
          .eq("id", uid);
      }
    };
    const evs = ["mousemove", "keydown", "mousedown", "touchstart"] as const;
    evs.forEach((ev) => window.addEventListener(ev, mark, { passive: true }));
    const id = setInterval(() => {
      if (
        !autoIdleRef.current &&
        meStatusRef.current === "online" &&
        Date.now() - lastActivityRef.current > 5 * 60 * 1000
      ) {
        autoIdleRef.current = true;
        void supabase
          .from("profiles")
          .update({ status: "idle" })
          .eq("id", uid);
      }
    }, 30000);
    return () => {
      evs.forEach((ev) => window.removeEventListener(ev, mark));
      clearInterval(id);
    };
  }, [session?.user?.id]);
  const lastTypingSentRef = useRef(0);
  const threadRootRef = useRef<string | null>(null);
  useEffect(() => {
    activeChannelRef.current = activeChannelId;
  }, [activeChannelId]);
  useEffect(() => {
    activeDmRef.current = activeDmUserId;
  }, [activeDmUserId]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    blockedRef.current = blockedIds;
  }, [blockedIds]);
  useEffect(() => {
    threadRootRef.current = threadRootId;
  }, [threadRootId]);

  // v6: отметки о прочтении хранятся локально (localStorage)
  const lastReadRef = useRef<Record<string, string>>(
    (() => {
      try {
        return JSON.parse(
          localStorage.getItem("cordly_lastread_v6") || "{}"
        ) as Record<string, string>;
      } catch {
        return {};
      }
    })()
  );
  const lastReadInitializedRef = useRef(
    typeof window !== "undefined" &&
      !!localStorage.getItem("cordly_lastread_v6")
  );
  const persistLastRead = useCallback(() => {
    try {
      localStorage.setItem(
        "cordly_lastread_v6",
        JSON.stringify(lastReadRef.current)
      );
    } catch {}
  }, []);
  const markRead = useCallback(
    (key: string) => {
      lastReadRef.current[key] = new Date().toISOString();
      persistLastRead();
    },
    [persistLastRead]
  );

  // v6: браузерное уведомление (работает, когда вкладка в фоне)
  // opts.key — ключ канала/ЛС для уровней уведомлений (cordly_notif:<key> = all|mentions|none)
  const notifyBrowser = useCallback(
    (
      title: string,
      body: string,
      opts?: { force?: boolean; url?: string; key?: string; mention?: boolean }
    ) => {
    if (typeof window === "undefined") return;
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    if (!document.hidden && !opts?.force) return;
    if (opts?.key) {
      const level = localStorage.getItem(`cordly_notif:${opts.key}`);
      if (level === "none") return;
      if (level === "mentions" && !opts.mention) return;
    }
    const show = () =>
      navigator.serviceWorker?.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            tag: `cordly-${Date.now()}`,
            data: { url: opts?.url || "/" },
          } as NotificationOptions)
        )
        .catch(() => {
          try {
            new Notification(title, { body });
          } catch {}
        });
    if ("serviceWorker" in navigator) void show();
    else {
      try {
        new Notification(title, { body });
      } catch {}
    }
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  const makeTempId = () =>
    "temp-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

  const notify = (msg: string, kind: "error" | "ok" = "error") => {
    setToast({ msg, kind });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 4500);
  };

  const ensureProfile = async (s: Session) => {
    const user = s.user;
    const { data: existing } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();
    if (existing) return existing as Profile;

    const fallbackName =
      (user.user_metadata?.display_name as string) ||
      user.email?.split("@")[0] ||
      "User";
    const username =
      fallbackName.toLowerCase().replace(/[^a-z0-9_]/g, "") +
      "_" +
      user.id.slice(0, 6);

    const { data: created, error } = await supabase
      .from("profiles")
      .upsert({
        id: user.id,
        username,
        display_name: fallbackName,
        avatar_color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
        status: "online",
      })
      .select()
      .single();

    if (error) {
      notify(`Ошибка профиля: ${error.message}`);
      return null;
    }
    return created as Profile;
  };

  // --- Вступление на сервер по инвайту (ссылка целиком или один код) ---
  const extractInviteCode = (raw: string) => {
    const value = raw.trim();
    if (!value) return "";
    const param = value.match(/[?&]invite=([^&\s#]+)/);
    if (param) return decodeURIComponent(param[1]);
    try {
      const url = new URL(value);
      const parts = url.pathname.split("/").filter(Boolean);
      return parts[parts.length - 1] || value;
    } catch {
      return value.split(/\s+/)[0];
    }
  };

  const joinServerByInvite = async (
    raw: string,
    userId: string
  ): Promise<Server | null> => {
    const code = extractInviteCode(raw);
    if (!code) {
      notify("Вставьте ссылку-приглашение или код сервера");
      return null;
    }
    let target: Server | null = null;
    // v6: RPC с проверкой лимита/ срока инвайта и бана (если функция есть)
    let inviteCheckedByRpc = false;
    const { data: limitedData } = await supabase.rpc("use_server_invite", {
      code,
    });
    if (limitedData && (limitedData as Server[]).length > 0) {
      target = (limitedData as Server[])[0];
      inviteCheckedByRpc = true;
    }
    if (!target) {
      const { data: rpcData } = await supabase.rpc("server_by_invite", {
        code,
      });
      target = (rpcData?.[0] as Server | undefined) ?? null;
    }
    if (!target) {
      const { data } = await supabase
        .from("servers")
        .select("*")
        .eq("invite_code", code)
        .maybeSingle();
      target = (data as Server | null) ?? null;
    }
    if (!target) {
      notify(
        "Сервер по этой ссылке не найден, инвайт истёк/исчерпан или ты забанен на этом сервере. Проверь ссылку или выполни upgrade_v6.sql"
      );
      return null;
    }
    if (!inviteCheckedByRpc) {
      // Страховка до v6-RPC: забанен?
      const { data: banRow } = await supabase
        .from("server_bans")
        .select("id")
        .eq("server_id", target.id)
        .eq("user_id", userId)
        .maybeSingle();
      if (banRow) {
        notify("Ты забанен на этом сервере — вступление невозможно");
        return null;
      }
    }

    const { data: existingMember } = await supabase
      .from("server_members")
      .select("id")
      .eq("server_id", target.id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!existingMember) {
      const { error } = await supabase
        .from("server_members")
        .insert({ server_id: target.id, user_id: userId });
      if (error) {
        const errCode = (error as unknown as { code?: string }).code;
        if (errCode !== "23505") {
          notify(
            `Не удалось вступить на сервер (выполни upgrade_v5.sql): ${error.message}`
          );
          return null;
        }
      }
    }

    setServers((prev) =>
      prev.some((s) => s.id === target!.id) ? prev : [...prev, target!]
    );
    setMode("server");
    setActiveServerId(target.id);
    notify(
      existingMember
        ? `Сервер «${target.name}» открыт`
        : `Вы вступили на сервер «${target.name}»`,
      "ok"
    );
    return target;
  };

  // --- DM-звонки (и групповые) ---
  const dmRoomName = (a: string, b: string) =>
    `dm-${[a, b].sort().join("-")}`;

  const clearOutgoingTimeout = () => {
    if (outgoingTimeoutRef.current) {
      clearTimeout(outgoingTimeoutRef.current);
      outgoingTimeoutRef.current = null;
    }
  };

  const endDmCall = async () => {
    const room = dmCallRoomRef.current;
    const wasConnected = dmCallConnectedRef.current;
    dmCallRoomRef.current = null;
    dmCallConnectedRef.current = false;
    currentCallSignalRef.current = null;
    clearOutgoingTimeout();
    stopAllRings();
    setDmCallRoom(null);
    setDmCallUserId(null);
    setDmCallTitle("");
    setDmCallWithVideo(false);
    setDmCallMinimized(false);
    setVoiceDeafened(false);
    setVoiceMuted(false);
    if (wasConnected) sounds.callEnded();
    if (room && session?.user) {
      const myId = session.user.id;
      await supabase
        .from("call_signals")
        .delete()
        .eq("room_name", room)
        .eq("caller_id", myId);
      await supabase
        .from("call_signals")
        .delete()
        .eq("room_name", room)
        .eq("callee_id", myId);
    }
  };

  const scheduleOutgoingTimeout = () => {
    clearOutgoingTimeout();
    // Долгий «дискордовый» звонок: гудки идут до 90 секунд, пока не ответят
    outgoingTimeoutRef.current = setTimeout(() => {
      if (!dmCallConnectedRef.current) {
        stopOutgoingRing();
        sounds.declined();
        notify("Собеседник не ответил за 90 секунд — звонок завершён");
        void endDmCall();
      }
    }, 90000);
  };

  const beginCallLocal = (room: string, otherId: string | null, title: string, withVideo: boolean) => {
    dmCallRoomRef.current = room;
    dmCallConnectedRef.current = false;
    setActiveVoiceChannel(null);
    setVoiceMembers([]);
    setViewVoiceStage(false);
    setMode("dm");
    setViewSaved(false);
    if (otherId) setActiveDmUserId(otherId);
    setDmCallRoom(room);
    setDmCallUserId(otherId);
    setDmCallTitle(title);
    setDmCallWithVideo(withVideo);
    setDmCallMinimized(false);
    setVoiceDeafened(false);
    setVoiceMuted(false);
    startOutgoingRing();
    scheduleOutgoingTimeout();
  };

  const startDmCall = async (withVideo = false, targetUserId?: string) => {
    const otherId = targetUserId ?? activeDmUserId;
    if (!session?.user || !otherId) return;
    if (otherId === session.user.id) return;
    if (blockedRef.current.includes(otherId)) {
      notify("Этот пользователь заблокирован тобой — сначала разблокируй его");
      return;
    }
    if (currentCallSignalRef.current || dmCallRoomRef.current) await endDmCall();
    if (incomingCall?.caller_id === otherId) {
      stopIncomingRing();
      await supabase
        .from("call_signals")
        .update({ status: "declined" })
        .eq("id", incomingCall.id);
      setIncomingCall(null);
    }
    const roomName = dmRoomName(session.user.id, otherId);
    const { data, error } = await supabase
      .from("call_signals")
      .upsert(
        {
          caller_id: session.user.id,
          callee_id: otherId,
          room_name: roomName,
          status: "calling",
        },
        { onConflict: "caller_id,callee_id" }
      )
      .select()
      .single();
    if (data) currentCallSignalRef.current = data.id;
    if (error) {
      notify(
        `Звонок начнётся у тебя, но собеседник его не увидит (выполни upgrade_v5.sql): ${error.message}`
      );
    }
    const other = profilesRef.current.find((p) => p.id === otherId);
    beginCallLocal(roomName, otherId, other?.display_name ?? "Личный звонок", withVideo);
  };

  // Групповой звонок: одна комната на всех участников (mesh)
  const startGroupCall = async (otherIds: string[]) => {
    if (!session?.user || otherIds.length === 0) return;
    const others = otherIds.filter(
      (id) =>
        id !== session.user.id && !blockedRef.current.includes(id)
    );
    if (others.length === 0) return;
    if (currentCallSignalRef.current || dmCallRoomRef.current) await endDmCall();
    const allIds = [session.user.id, ...others].sort();
    const roomName = `grp-${allIds.join("-")}`;
    const rows = others.map((calleeId) => ({
      caller_id: session.user.id,
      callee_id: calleeId,
      room_name: roomName,
      status: "calling" as const,
    }));
    const { data, error } = await supabase
      .from("call_signals")
      .upsert(rows, { onConflict: "caller_id,callee_id" })
      .select();
    if (data && data.length > 0) currentCallSignalRef.current = data[0].id;
    if (error) {
      notify(`Групповой звонок не ушёл (выполни upgrade_v5.sql): ${error.message}`);
      return;
    }
    const title =
      others
        .map((id) => profilesRef.current.find((p) => p.id === id)?.display_name ?? "Друг")
        .join(", ") || "Групповой звонок";
    setShowGroupCall(false);
    setGroupSelected([]);
    beginCallLocal(roomName, null, title, false);
  };

  const acceptIncomingCall = async () => {
    if (!incomingCall || !session?.user) return;
    if (
      currentCallSignalRef.current &&
      currentCallSignalRef.current !== incomingCall.id
    ) {
      await endDmCall();
    }
    const callerId = incomingCall.caller_id;
    const room = incomingCall.room_name;
    const { data, error } = await supabase
      .from("call_signals")
      .update({ status: "accepted" })
      .eq("id", incomingCall.id)
      .eq("callee_id", session.user.id)
      .select()
      .single();
    if (data) currentCallSignalRef.current = data.id;
    if (error) {
      notify(`Не удалось принять звонок: ${error.message}`);
      return;
    }
    stopIncomingRing();
    clearOutgoingTimeout();
    dmCallRoomRef.current = room;
    const isGroup = room.startsWith("grp-");
    const caller = profilesRef.current.find((p) => p.id === callerId);
    setIncomingCall(null);
    setActiveVoiceChannel(null);
    setVoiceMembers([]);
    setViewVoiceStage(false);
    setMode("dm");
    setViewSaved(false);
    if (!isGroup) setActiveDmUserId(callerId);
    setDmCallRoom(room);
    setDmCallUserId(isGroup ? null : callerId);
    setDmCallTitle(
      isGroup ? "Групповой звонок" : caller?.display_name ?? "Личный звонок"
    );
    setDmCallWithVideo(false);
    setDmCallMinimized(false);
    setVoiceDeafened(false);
    setVoiceMuted(false);
  };

  const declineIncomingCall = async () => {
    if (!incomingCall) return;
    const signalId = incomingCall.id;
    stopIncomingRing();
    setIncomingCall(null);
    const { error } = await supabase
      .from("call_signals")
      .update({ status: "declined" })
      .eq("id", signalId);
    if (error) {
      await supabase.from("call_signals").delete().eq("id", signalId);
    }
  };

  // Длинный входящий рингтон: играет, пока звонок висит на экране
  useEffect(() => {
    if (incomingCall) startIncomingRing();
    else stopIncomingRing();
  }, [incomingCall]);

  useEffect(() => {
    return () => {
      stopAllRings();
      clearOutgoingTimeout();
    };
  }, []);

  // Первый собеседник реально соединился: стоп гудки, таймаут не нужен
  const handleFirstRemoteConnected = useCallback(() => {
    dmCallConnectedRef.current = true;
    stopOutgoingRing();
    clearOutgoingTimeout();
    sounds.callConnected();
  }, []);

  // 1. Auth
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_e, next) => {
      setSession(next);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  // 2. Load initial workspace
  useEffect(() => {
    if (!session?.user) {
      setMe(null);
      setServers([]);
      setChannels([]);
      setMessages([]);
      setDms([]);
      setFriendships([]);
      setServerMembers([]);
      setMembershipRows([]);
      setDmCallUserId(null);
      setDmCallRoom(null);
      setDmCallTitle("");
      setDmCallMinimized(false);
      setIncomingCall(null);
      setPopoutUserId(null);
      setNotesMap({});
      setBlockedIds([]);
      setSavedItems([]);
      setUnreadChannels({});
      setUnreadDms({});
      dmCallRoomRef.current = null;
      dmCallConnectedRef.current = false;
      currentCallSignalRef.current = null;
      stopAllRings();
      return;
    }

    (async () => {
      const myProf = await ensureProfile(session);
      if (myProf) setMe(myProf);

      const myId = session.user.id;
      const [
        { data: allProfiles, error: pErr },
        { data: srvList, error: sErr },
        { data: friendRows, error: fErr },
      ] = await Promise.all([
        supabase.from("profiles").select("*").order("display_name"),
        supabase.from("servers").select("*").order("created_at"),
        supabase
          .from("friendships")
          .select("*")
          .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`),
      ]);

      if (pErr) notify(`Ошибка профилей: ${pErr.message}`);
      if (sErr) notify(`Ошибка серверов: ${sErr.message}`);
      if (fErr) {
        notify(`Друзья недоступны (выполните supabase/upgrade_v4.sql): ${fErr.message}`);
      }

      if (allProfiles) setProfiles(allProfiles as Profile[]);
      if (friendRows) setFriendships(friendRows as Friendship[]);

      // v6: мои заметки, блокировки и сохранённые сообщения (если v6 не выполнена — тихо пусто)
      const [notesRes, blocksRes, savedRes] = await Promise.all([
        supabase.from("user_notes").select("*").eq("user_id", myId),
        supabase.from("user_blocks").select("*").eq("blocker_id", myId),
        supabase
          .from("saved_items")
          .select("*")
          .eq("user_id", myId)
          .order("created_at", { ascending: false })
          .limit(200),
      ]);
      if (notesRes.data) {
        const map: Record<string, string> = {};
        (notesRes.data as UserNote[]).forEach((n) => {
          map[n.target_id] = n.note;
        });
        setNotesMap(map);
      }
      if (blocksRes.data) {
        setBlockedIds(
          (blocksRes.data as UserBlock[]).map((b) => b.blocked_id)
        );
      }
      if (savedRes.data) setSavedItems(savedRes.data as SavedItem[]);

      const list = (srvList ?? []) as Server[];
      setServers(list);

      // Вступление по ?invite=CODE — работает даже если у пользователя
      // ещё нет ни одного сервера (раньше инвайт терялся в этом случае)
      const params = new URLSearchParams(window.location.search);
      const invite = params.get("invite");
      if (invite) {
        window.history.replaceState({}, "", window.location.pathname);
        const joined = await joinServerByInvite(invite, session.user.id);
        if (joined) return;
      }
      if (list.length > 0) {
        setActiveServerId((prev) => prev ?? list[0].id);
      }
    })();
  }, [session]);

  // 3. Load channels
  useEffect(() => {
    if (!session?.user || !activeServerId || mode !== "server") return;
    (async () => {
      const { data, error } = await supabase
        .from("channels")
        .select("*")
        .eq("server_id", activeServerId)
        .order("position")
        .order("created_at");
      if (error) notify(`Ошибка каналов: ${error.message}`);
      const list = (data ?? []) as Channel[];
      setChannels(list);
      const firstText = list.find((c) => c.type === "text");
      setActiveChannelId(firstText ? firstText.id : null);
    })();
  }, [session, activeServerId, mode]);

  // Загрузка участников активного сервера
  useEffect(() => {
    if (!session?.user || !activeServerId) {
      setServerMembers([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("server_members")
        .select("*")
        .eq("server_id", activeServerId);
      if (cancelled) return;
      if (error) {
        notify(`Участники сервера (выполните upgrade_v5.sql): ${error.message}`);
        setServerMembers([]);
      } else {
        setServerMembers((data ?? []) as ServerMember[]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, activeServerId]);

  // Участники всех моих серверов (нужно для «общие серверы» в ЛС)
  useEffect(() => {
    if (!session?.user || servers.length === 0) {
      setMembershipRows([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const ids = servers.map((s) => s.id);
      const { data } = await supabase
        .from("server_members")
        .select("*")
        .in("server_id", ids);
      if (!cancelled && data) setMembershipRows(data as ServerMember[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [session, servers]);

  // Входящие DM-звонки (Realtime по call_signals)
  useEffect(() => {
    if (!session?.user) return;
    const myId = session.user.id;
    let cancelled = false;

    (async () => {
      const { data } = await supabase
        .from("call_signals")
        .select("*")
        .eq("callee_id", myId)
        .eq("status", "calling")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!cancelled && data) {
        const row = data as CallSignal;
        const fresh =
          !row.created_at ||
          Date.now() - new Date(row.created_at).getTime() < 2 * 60 * 1000;
        if (fresh && !blockedRef.current.includes(row.caller_id)) {
          setIncomingCall(row);
        }
      }
    })();

    const sub = supabase
      .channel(`calls:${myId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "call_signals" },
        (p) => {
          const row = p.new as CallSignal;
          if (row.callee_id === myId && row.status === "calling") {
            if (blockedRef.current.includes(row.caller_id)) {
              void supabase
                .from("call_signals")
                .update({ status: "declined" })
                .eq("id", row.id);
              return;
            }
            setIncomingCall(row);
            const callerName =
              profilesRef.current.find((pr) => pr.id === row.caller_id)
                ?.display_name ?? "Пользователь";
            notifyBrowser(
              "📞 Входящий звонок",
              `${callerName} звонит вам в Cordly`
            );
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "call_signals" },
        (p) => {
          const row = p.new as CallSignal;
          if (row.caller_id === myId && row.status === "declined") {
            const isGroup = (row.room_name || "").startsWith("grp-");
            if (isGroup) {
              if (dmCallRoomRef.current === row.room_name) {
                const who =
                  profilesRef.current.find((pr) => pr.id === row.callee_id)
                    ?.display_name ?? "Участник";
                notify(`${who} отклонил групповой звонок`);
              }
              return;
            }
            if (currentCallSignalRef.current === row.id) {
              stopOutgoingRing();
              sounds.declined();
              notify("Собеседник отклонил звонок");
              void endDmCall();
            }
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "call_signals" },
        (p) => {
          const row = p.old as CallSignal;
          if (row.callee_id === myId) {
            setIncomingCall((cur) => (cur?.id === row.id ? null : cur));
          }
          if (currentCallSignalRef.current === row.id) {
            void endDmCall();
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(sub);
    };
  }, [session]);

  // 4. Channel Messages + Realtime
  useEffect(() => {
    if (!session?.user || !activeChannelId || mode !== "server") {
      setMessages([]);
      return;
    }

    (async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*, profiles(*)")
        .eq("channel_id", activeChannelId)
        .order("created_at", { ascending: true })
        .limit(150);
      if (error) notify(`Ошибка сообщений: ${error.message}`);
      setMessages((data ?? []) as Message[]);
    })();

    const sub = supabase
      .channel(`room:${activeChannelId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `channel_id=eq.${activeChannelId}`,
        },
        (payload) => {
          const newRow = payload.new as Message;
          if (newRow.author_id !== session.user.id) sounds.message();
          setMessages((prev) => {
            if (prev.some((m) => m.id === newRow.id)) return prev;
            // Моё оптимистичное temp-сообщение → заменяем на настоящее
            const tempIdx = prev.findIndex(
              (m) =>
                pendingTempsRef.current.has(m.id) &&
                m.author_id === newRow.author_id &&
                m.content === newRow.content &&
                (m.image_url ?? null) === (newRow.image_url ?? null)
            );
            if (tempIdx >= 0) {
              pendingTempsRef.current.delete(prev[tempIdx].id);
              const copy = [...prev];
              copy[tempIdx] = {
                ...newRow,
                profiles: prev[tempIdx].profiles ?? null,
              };
              return copy;
            }
            const author =
              profilesRef.current.find((pr) => pr.id === newRow.author_id) ??
              null;
            if (
              newRow.thread_root_id &&
              threadRootRef.current === newRow.thread_root_id
            ) {
              setThreadMessages((prevT) => {
                if (prevT.some((m) => m.id === newRow.id)) return prevT;
                const tIdx = prevT.findIndex(
                  (m) =>
                    pendingTempsRef.current.has(m.id) &&
                    m.author_id === newRow.author_id &&
                    m.content === newRow.content
                );
                const withAuthor = { ...newRow, profiles: author };
                if (tIdx >= 0) {
                  pendingTempsRef.current.delete(prevT[tIdx].id);
                  const copy = [...prevT];
                  copy[tIdx] = withAuthor;
                  return copy;
                }
                return [...prevT, withAuthor];
              });
            }
            return [...prev, { ...newRow, profiles: author }];
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `channel_id=eq.${activeChannelId}`,
        },
        (payload) => {
          const u = payload.new as Message;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === u.id
                ? {
                    ...m,
                    content: u.content,
                    edited: u.edited,
                    reactions: u.reactions,
                    pinned: u.pinned ?? m.pinned,
                    poll: u.poll ?? m.poll,
                    thread_root_id: u.thread_root_id ?? m.thread_root_id,
                  }
                : m
            )
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "messages",
          filter: `channel_id=eq.${activeChannelId}`,
        },
        (payload) => {
          const oldId = (payload.old as { id: string }).id;
          setMessages((prev) => prev.filter((m) => m.id !== oldId));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, [session, activeChannelId, mode]);

  // 5. Direct Messages + Realtime
  useEffect(() => {
    if (!session?.user || mode !== "dm" || !activeDmUserId) {
      setDms([]);
      return;
    }
    const myId = session.user.id;

    (async () => {
      const { data, error } = await supabase
        .from("direct_messages")
        .select("*")
        .or(
          `and(sender_id.eq.${myId},receiver_id.eq.${activeDmUserId}),and(sender_id.eq.${activeDmUserId},receiver_id.eq.${myId})`
        )
        .order("created_at", { ascending: true })
        .limit(150);
      if (error) {
        notify(`DM (выполните supabase/upgrade_v2.sql): ${error.message}`);
        return;
      }
      setDms((data ?? []) as DirectMessage[]);
    })();

    const sub = supabase
      .channel(`dm:${myId}:${activeDmUserId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "direct_messages" },
        (p) => {
          const row = p.new as DirectMessage;
          const isPair =
            (row.sender_id === myId && row.receiver_id === activeDmUserId) ||
            (row.sender_id === activeDmUserId && row.receiver_id === myId);
          if (isPair) {
            setDms((prev) => {
              if (prev.some((m) => m.id === row.id)) return prev;
              const tempIdx = prev.findIndex(
                (m) =>
                  pendingTempsRef.current.has(m.id) &&
                  m.sender_id === row.sender_id &&
                  m.content === row.content &&
                  (m.image_url ?? null) === (row.image_url ?? null)
              );
              if (tempIdx >= 0) {
                pendingTempsRef.current.delete(prev[tempIdx].id);
                const copy = [...prev];
                copy[tempIdx] = row;
                return copy;
              }
              return [...prev, row];
            });
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "direct_messages" },
        (p) => {
          const row = p.new as DirectMessage;
          setDms((prev) =>
            prev.map((m) =>
              m.id === row.id
                ? { ...m, reactions: row.reactions, pinned: row.pinned ?? m.pinned, poll: row.poll ?? m.poll }
                : m
            )
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, [session, mode, activeDmUserId]);

  // 5b. Friendships realtime (заявки приходят/принимаются без перезагрузки)
  useEffect(() => {
    if (!session?.user) return;
    const myId = session.user.id;
    const sub = supabase
      .channel(`friendships:${myId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "friendships" },
        (p) => {
          const row = p.new as Friendship;
          if (row.requester_id !== myId && row.addressee_id !== myId) return;
          setFriendships((prev) =>
            prev.some((f) => f.id === row.id) ? prev : [...prev, row]
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "friendships" },
        (p) => {
          const row = p.new as Friendship;
          setFriendships((prev) =>
            prev.map((f) => (f.id === row.id ? row : f))
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "friendships" },
        (p) => {
          const oldId = (p.old as { id: string }).id;
          setFriendships((prev) => prev.filter((f) => f.id !== oldId));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, [session]);

  // v6: живые профили (статусы/кастом-статусы/био обновляются у всех без перезагрузки)
  useEffect(() => {
    if (!session?.user) return;
    const myId = session.user.id;
    const sub = supabase
      .channel(`profiles-live:${myId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles" },
        (p) => {
          const row = p.new as Profile;
          setProfiles((prev) =>
            prev.map((pr) => (pr.id === row.id ? { ...pr, ...row } : pr))
          );
          setMe((cur) => (cur && cur.id === row.id ? { ...cur, ...row } : cur));
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "profiles" },
        (p) => {
          const row = p.new as Profile;
          setProfiles((prev) =>
            prev.some((pr) => pr.id === row.id) ? prev : [...prev, row]
          );
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(sub);
    };
  }, [session]);

  // v6: метаданные всех моих каналов (для бейджей непрочитанного)
  useEffect(() => {
    if (!session?.user || servers.length === 0) {
      setAllChannelMeta([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("channels")
        .select("id,server_id,type,name")
        .in(
          "server_id",
          servers.map((s) => s.id)
        );
      if (!cancelled && data) setAllChannelMeta(data as typeof allChannelMeta);
    })();
    return () => {
      cancelled = true;
    };
  }, [session, servers]);

  // v6: первичный подсчёт непрочитанных + отметка активного как прочитанного
  useEffect(() => {
    if (!session?.user) return;
    const myId = session.user.id;
    let cancelled = false;
    (async () => {
      const textIds = allChannelMeta
        .filter((c) => c.type === "text")
        .map((c) => c.id);
      const firstRun = !lastReadInitializedRef.current;
      if (firstRun) {
        textIds.concat(myId);
        textIds.forEach((id) => {
          lastReadRef.current[`ch:${id}`] = new Date().toISOString();
        });
        lastReadRef.current[`dm-all`] = new Date().toISOString();
        persistLastRead();
        lastReadInitializedRef.current = true;
      }
      if (textIds.length > 0) {
        const { data } = await supabase
          .from("messages")
          .select("channel_id,created_at,author_id")
          .in("channel_id", textIds)
          .neq("author_id", myId)
          .order("created_at", { ascending: false })
          .limit(800);
        if (!cancelled && data) {
          const counts: Record<string, number> = {};
          (data as { channel_id: string; created_at: string }[]).forEach(
            (m) => {
              const since = lastReadRef.current[`ch:${m.channel_id}`];
              if (!since || m.created_at > since) {
                counts[m.channel_id] = (counts[m.channel_id] ?? 0) + 1;
              }
            }
          );
          setUnreadChannels(counts);
        }
      }
      const { data: dmData } = await supabase
        .from("direct_messages")
        .select("sender_id,created_at")
        .eq("receiver_id", myId)
        .order("created_at", { ascending: false })
        .limit(300);
      if (!cancelled && dmData) {
        const counts: Record<string, number> = {};
        (dmData as { sender_id: string; created_at: string }[]).forEach((m) => {
          const since = lastReadRef.current[`dm:${m.sender_id}`];
          if (!since || m.created_at > since) {
            counts[m.sender_id] = (counts[m.sender_id] ?? 0) + 1;
          }
        });
        setUnreadDms(counts);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, allChannelMeta, persistLastRead]);

  // v6: текущий разговор помечаем прочитанным
  useEffect(() => {
    if (mode === "server" && activeChannelId) {
      markRead(`ch:${activeChannelId}`);
      setUnreadChannels((prev) => {
        if (!prev[activeChannelId]) return prev;
        const next = { ...prev };
        delete next[activeChannelId];
        return next;
      });
    }
    if (mode === "dm" && activeDmUserId) {
      markRead(`dm:${activeDmUserId}`);
      setUnreadDms((prev) => {
        if (!prev[activeDmUserId]) return prev;
        const next = { ...prev };
        delete next[activeDmUserId];
        return next;
      });
    }
  }, [mode, activeChannelId, activeDmUserId, markRead]);

  // v6: глобальный realtime непрочитанных (сообщения вне текущего экрана)
  useEffect(() => {
    if (!session?.user) return;
    const myId = session.user.id;
    const sub = supabase
      .channel(`unread-live:${myId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (p) => {
          const row = p.new as Message;
          if (row.author_id === myId) return;
          if (blockedRef.current.includes(row.author_id)) return;
          const viewing =
            modeRef.current === "server" &&
            activeChannelRef.current === row.channel_id;
          if (viewing) {
            markRead(`ch:${row.channel_id}`);
            return;
          }
          setUnreadChannels((prev) => ({
            ...prev,
            [row.channel_id]: (prev[row.channel_id] ?? 0) + 1,
          }));
          const authorName =
            profilesRef.current.find((pr) => pr.id === row.author_id)
              ?.display_name ?? "Пользователь";
          const myName =
            profilesRef.current.find((pr) => pr.id === myId)?.display_name ?? "";
          const mentionsMe =
            (myName &&
              row.content.toLowerCase().includes(`@${myName.toLowerCase()}`)) ||
            row.content.includes("@everyone");
          if (mentionsMe) sounds.mention();
          notifyBrowser(
            mentionsMe ? "💬 Вас упомянули" : "💬 Новое сообщение",
            `${authorName}: ${row.content.slice(0, 80)}`,
            { key: `ch:${row.channel_id}`, mention: mentionsMe }
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "direct_messages" },
        (p) => {
          const row = p.new as DirectMessage;
          if (row.sender_id === myId) return;
          if (blockedRef.current.includes(row.sender_id)) return;
          const viewing =
            modeRef.current === "dm" &&
            activeDmRef.current === row.sender_id;
          if (viewing) {
            markRead(`dm:${row.sender_id}`);
            return;
          }
          setUnreadDms((prev) => ({
            ...prev,
            [row.sender_id]: (prev[row.sender_id] ?? 0) + 1,
          }));
          const authorName =
            profilesRef.current.find((pr) => pr.id === row.sender_id)
              ?.display_name ?? "Пользователь";
          notifyBrowser(
            "💬 Личное сообщение",
            `${authorName}: ${row.content.slice(0, 80)}`,
            { key: `dm:${row.sender_id}` }
          );
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(sub);
    };
  }, [session, markRead, notifyBrowser]);

  // v6: typing-индикатор (Realtime broadcast по каналу разговора)
  useEffect(() => {
    if (!session?.user) {
      setTypingUsers({});
      return;
    }
    const myId = session.user.id;
    let key: string | null = null;
    if (mode === "dm" && activeDmUserId) {
      key = dmRoomName(myId, activeDmUserId);
    } else if (mode === "server" && activeChannelId) {
      key = activeChannelId;
    }
    setTypingUsers({});
    if (!key) return;
    const ch = supabase.channel(`typing:${key}`, {
      config: { broadcast: { self: false } },
    });
    typingChannelRef.current = ch;
    ch.on("broadcast", { event: "typing" }, ({ payload }) => {
      const pl = payload as {
        userId?: string;
        name?: string;
        typing?: boolean;
      };
      if (!pl.userId || pl.userId === myId) return;
      if (pl.typing) {
        setTypingUsers((prev) => ({
          ...prev,
          [pl.userId as string]: {
            name: pl.name ?? "Пользователь",
            exp: Date.now() + 4000,
          },
        }));
      } else {
        setTypingUsers((prev) => {
          const next = { ...prev };
          delete next[pl.userId as string];
          return next;
        });
      }
    }).subscribe();
    return () => {
      typingChannelRef.current = null;
      void supabase.removeChannel(ch);
    };
  }, [session, mode, activeChannelId, activeDmUserId]);

  // v6: чистка истёкших typing
  useEffect(() => {
    const id = setInterval(() => {
      setTypingUsers((prev) => {
        const now = Date.now();
        const next: typeof prev = {};
        let changed = false;
        Object.entries(prev).forEach(([k, v]) => {
          if (v.exp > now) next[k] = v;
          else changed = true;
        });
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const broadcastTyping = useCallback(
    (typing: boolean) => {
      if (!session?.user || !typingChannelRef.current) return;
      const now = Date.now();
      if (typing && now - lastTypingSentRef.current < 1800) return;
      lastTypingSentRef.current = now;
      void typingChannelRef.current.send({
        type: "broadcast",
        event: "typing",
        payload: {
          userId: session.user.id,
          name: me?.display_name ?? "Пользователь",
          typing,
        },
      });
    },
    [session, me]
  );

  // v6: роли/баны/эмодзи активного сервера + живые обновления прав
  useEffect(() => {
    if (!session?.user || !activeServerId) {
      setServerRoles([]);
      setServerBans([]);
      setServerEmojis([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const [rolesRes, bansRes, emojisRes] = await Promise.all([
        supabase
          .from("server_roles")
          .select("*")
          .eq("server_id", activeServerId)
          .order("position"),
        supabase.from("server_bans").select("*").eq("server_id", activeServerId),
        supabase
          .from("server_emojis")
          .select("*")
          .eq("server_id", activeServerId)
          .order("created_at"),
      ]);
      if (cancelled) return;
      if (rolesRes.data) setServerRoles(rolesRes.data as ServerRole[]);
      if (bansRes.data) setServerBans(bansRes.data as ServerBan[]);
      if (emojisRes.data) setServerEmojis(emojisRes.data as ServerEmoji[]);
    })();
    const applyMember = (row: ServerMember) => {
      setServerMembers((prev) =>
        prev.map((m) => (m.id === row.id ? { ...m, ...row } : m))
      );
      setMembershipRows((prev) =>
        prev.map((m) => (m.id === row.id ? { ...m, ...row } : m))
      );
    };
    const sub = supabase
      .channel(`srvmod:${activeServerId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "server_members", filter: `server_id=eq.${activeServerId}` },
        (p) => applyMember(p.new as ServerMember)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "server_roles", filter: `server_id=eq.${activeServerId}` },
        (p) => {
          if (p.eventType === "DELETE") {
            const id = (p.old as { id: string }).id;
            setServerRoles((prev) => prev.filter((r) => r.id !== id));
          } else {
            const row = p.new as ServerRole;
            setServerRoles((prev) =>
              prev.some((r) => r.id === row.id)
                ? prev.map((r) => (r.id === row.id ? row : r))
                : [...prev, row]
            );
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "server_bans", filter: `server_id=eq.${activeServerId}` },
        (p) => {
          if (p.eventType === "DELETE") {
            const id = (p.old as { id: string }).id;
            setServerBans((prev) => prev.filter((b) => b.id !== id));
          } else {
            const row = p.new as ServerBan;
            setServerBans((prev) =>
              prev.some((b) => b.id === row.id)
                ? prev.map((b) => (b.id === row.id ? row : b))
                : [...prev, row]
            );
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "server_emojis", filter: `server_id=eq.${activeServerId}` },
        (p) => {
          if (p.eventType === "DELETE") {
            const id = (p.old as { id: string }).id;
            setServerEmojis((prev) => prev.filter((e) => e.id !== id));
          } else {
            const row = p.new as ServerEmoji;
            setServerEmojis((prev) =>
              prev.some((e) => e.id === row.id)
                ? prev.map((e) => (e.id === row.id ? row : e))
                : [...prev, row]
            );
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "channels", filter: `server_id=eq.${activeServerId}` },
        (p) => {
          const row = p.new as Channel;
          setChannels((prev) =>
            prev.map((c) => (c.id === row.id ? { ...c, ...row } : c))
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "servers" },
        (p) => {
          const row = p.new as Server;
          setServers((prev) =>
            prev.map((s) => (s.id === row.id ? { ...s, ...row } : s))
          );
        }
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(sub);
    };
  }, [session, activeServerId]);

  // v6: Ctrl+K — быстрый переход
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowQuickSwitch(true);
      }
      if (e.key === "Escape") {
        setShowQuickSwitch(false);
        setPopoutUserId(null);
        setShowStatusMenu(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // 6. Realtime servers & channels
  useEffect(() => {
    if (!session?.user) return;
    const sub = supabase
      .channel("workspace:meta")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "servers" },
        (p) => {
          const srv = p.new as Server;
          setServers((prev) =>
            prev.some((s) => s.id === srv.id) ? prev : [...prev, srv]
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "servers" },
        (p) => {
          const id = (p.old as { id: string }).id;
          setServers((prev) => prev.filter((s) => s.id !== id));
          setActiveServerId((cur) => (cur === id ? null : cur));
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "channels" },
        (p) => {
          const ch = p.new as Channel;
          if (ch.server_id === activeServerId) {
            setChannels((prev) =>
              prev.some((c) => c.id === ch.id) ? prev : [...prev, ch]
            );
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "server_members" },
        async (p) => {
          const row = p.new as ServerMember;
          setServerMembers((prev) =>
            row.server_id === activeServerId && !prev.some((m) => m.id === row.id)
              ? [...prev, row]
              : prev
          );
          setMembershipRows((prev) =>
            prev.some((m) => m.id === row.id) ? prev : [...prev, row]
          );
          if (row.user_id !== session.user.id) return;
          const { data } = await supabase
            .from("servers")
            .select("*")
            .eq("id", row.server_id)
            .maybeSingle();
          if (data) {
            setServers((prev) =>
              prev.some((s) => s.id === data.id)
                ? prev
                : [...prev, data as Server]
            );
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "server_members" },
        (p) => {
          const row = p.old as ServerMember;
          setServerMembers((prev) =>
            prev.filter(
              (m) =>
                m.id !== row.id &&
                !(m.server_id === row.server_id && m.user_id === row.user_id)
            )
          );
          setMembershipRows((prev) =>
            prev.filter(
              (m) =>
                m.id !== row.id &&
                !(m.server_id === row.server_id && m.user_id === row.user_id)
            )
          );
          if (row.user_id !== session.user.id) return;
          setServers((prev) => prev.filter((s) => s.id !== row.server_id));
          setActiveServerId((cur) => (cur === row.server_id ? null : cur));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, [session, activeServerId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, dms.length]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setAuthLoading(true);
    try {
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: displayName || email.split("@")[0] },
            emailRedirectTo: `${getPublicOrigin()}/auth/confirm`,
          },
        });
        if (error) throw error;
        setAuthInfo(
          "Аккаунт создан! 📩 Проверь почту и перейди по ссылке из письма — так ты подтвердишь email и активируешь аккаунт."
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Ошибка авторизации");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCreateServer = async () => {
    const name = newServerName.trim();
    if (!name || !session?.user) return;
    const myProf = me ?? (await ensureProfile(session));
    if (!myProf) return;

    const code = Math.random().toString(36).slice(2, 10);
    const { data: srv, error } = await supabase
      .from("servers")
      .insert({
        name,
        short: name.slice(0, 2).toUpperCase(),
        owner_id: session.user.id,
        invite_code: code,
      })
      .select()
      .single();

    if (error) {
      notify(`Не удалось создать сервер: ${error.message}`);
      return;
    }

    if (srv) {
      // Создатель сразу становится участником (иначе сервер не виден по RLS)
      await supabase.from("server_members").insert({
        server_id: srv.id,
        user_id: session.user.id,
      });
      await supabase.from("channels").insert([
        { server_id: srv.id, name: "general", type: "text", topic: "Общий чат", position: 0 },
        { server_id: srv.id, name: "Общий голосовой", type: "voice", position: 1 },
      ]);
      setServers((prev) =>
        prev.some((s) => s.id === srv.id) ? prev : [...prev, srv as Server]
      );
      setMode("server");
      setActiveServerId(srv.id);
    }
    setNewServerName("");
    setShowServerModal(false);
  };

  const handleDeleteServer = async () => {
    if (!activeServer || !session?.user) return;
    if (activeServer.owner_id !== session.user.id) return;
    if (!confirm(`Удалить сервер «${activeServer.name}»?`)) return;
    const { error } = await supabase.from("servers").delete().eq("id", activeServer.id);
    if (error) notify(`Ошибка удаления: ${error.message}`);
  };

  const handleCreateChannel = async () => {
    if (!newChannelName.trim() || !activeServerId) return;
    const { data: ch, error } = await supabase
      .from("channels")
      .insert({
        server_id: activeServerId,
        name: newChannelName.trim(),
        type: newChannelType,
        position: channels.length,
        category: newChannelCategory.trim(),
        slowmode: newChannelType === "text" ? parseInt(newChannelSlowmode, 10) || 0 : 0,
      })
      .select()
      .single();
    if (error) {
      notify(`Ошибка создания канала: ${error.message}`);
      return;
    }
    if (ch) {
      setChannels((prev) =>
        prev.some((c) => c.id === ch.id) ? prev : [...prev, ch as Channel]
      );
      if (ch.type === "text") setActiveChannelId(ch.id);
    }
    setNewChannelName("");
    setNewChannelCategory("");
    setNewChannelSlowmode("0");
    setShowChannelModal(false);
  };

  const uploadChatImage = async (file: File): Promise<string | null> => {
    if (!session?.user) return null;
    setUploadingImage(true);
    try {
      const ext = file.name.split(".").pop() || "png";
      const path = `${session.user.id}/${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("chat-images")
        .upload(path, file, { upsert: false });
      if (error) {
        notify(`Ошибка загрузки фото (выполните upgrade_v2.sql): ${error.message}`);
        return null;
      }
      const { data } = supabase.storage.from("chat-images").getPublicUrl(path);
      return data.publicUrl;
    } finally {
      setUploadingImage(false);
    }
  };

  // Отправка уже загруженного изображения/гифки в текущий разговор
  const sendImageUrl = async (url: string) => {
    if (!session?.user) return;
    if (mode === "dm" && activeDmUserId) {
      if (blockedRef.current.includes(activeDmUserId)) {
        notify("Этот пользователь заблокирован тобой");
        return;
      }
      const tempId = makeTempId();
      pendingTempsRef.current.add(tempId);
      setDms((prev) => [
        ...prev,
        {
          id: tempId,
          sender_id: session.user.id,
          receiver_id: activeDmUserId,
          content: "",
          image_url: url,
          reactions: {},
          created_at: new Date().toISOString(),
        },
      ]);
      const { data, error } = await supabase
        .from("direct_messages")
        .insert({
          sender_id: session.user.id,
          receiver_id: activeDmUserId,
          content: "",
          image_url: url,
        })
        .select()
        .single();
      pendingTempsRef.current.delete(tempId);
      if (error) {
        setDms((prev) => prev.filter((m) => m.id !== tempId));
        notify(`Ошибка DM: ${error.message}`);
      } else if (data) {
        setDms((prev) => {
          if (prev.some((m) => m.id === data.id)) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) =>
            m.id === tempId ? (data as DirectMessage) : m
          );
        });
      }
    } else if (activeChannelId) {
      const tempId = makeTempId();
      pendingTempsRef.current.add(tempId);
      setMessages((prev) => [
        ...prev,
        {
          id: tempId,
          channel_id: activeChannelId,
          author_id: session.user.id,
          content: "",
          image_url: url,
          reactions: {},
          edited: false,
          created_at: new Date().toISOString(),
          profiles: me,
        },
      ]);
      const { data, error } = await supabase
        .from("messages")
        .insert({
          channel_id: activeChannelId,
          author_id: session.user.id,
          content: "",
          image_url: url,
        })
        .select("*, profiles(*)")
        .single();
      pendingTempsRef.current.delete(tempId);
      if (error) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        notify(`Ошибка отправки фото: ${error.message}`);
      } else if (data) {
        const real = data as Message;
        setMessages((prev) => {
          if (prev.some((m) => m.id === real.id)) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) => (m.id === tempId ? real : m));
        });
      }
    }
  };

  const sendImageFile = async (file: File) => {
    if (!session?.user) return;
    const url = await uploadChatImage(file);
    if (!url) return;
    await sendImageUrl(url);
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !session?.user) return;
    e.target.value = "";
    await sendImageFile(file);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    let text = msgText.trim();
    if (!text || !session?.user) return;
    broadcastTyping(false);
    if (mode === "dm" && activeDmUserId && blockedIds.includes(activeDmUserId)) {
      notify("Этот пользователь заблокирован тобой — сначала разблокируй его");
      return;
    }
    if (mode === "server" && activeChannelId) {
      const myRow = serverMembers.find((m) => m.user_id === session.user.id);
      if (myRow?.muted_until && new Date(myRow.muted_until).getTime() > Date.now()) {
        notify(
          `Ты замьючен до ${new Date(myRow.muted_until).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })} — писать нельзя`
        );
        return;
      }
      const chObj = channels.find((c) => c.id === activeChannelId);
      const slowSec = chObj?.slowmode ?? 0;
      if (chObj && slowSec > 0 && !editingMsgId) {
        const last = Number(localStorage.getItem(`cordly_slow:${activeChannelId}`) || 0);
        const waitSec = Math.ceil(slowSec - (Date.now() - last) / 1000);
        if (last && waitSec > 0) {
          notify(`Slowmode: подожди ${waitSec} сек. перед следующим сообщением`);
          return;
        }
      }
    }

    if (mode === "dm") {
      if (!activeDmUserId) return;
      // Оптимистично: сообщение появляется СРАЗУ, без ожидания сети/Realtime
      const tempId = makeTempId();
      pendingTempsRef.current.add(tempId);
      const receiverId = activeDmUserId;
      const optimistic: DirectMessage = {
        id: tempId,
        sender_id: session.user.id,
        receiver_id: receiverId,
        content: text,
        image_url: null,
        reactions: {},
        created_at: new Date().toISOString(),
      };
      setDms((prev) => [...prev, optimistic]);
      setMsgText("");
      const { data, error } = await supabase
        .from("direct_messages")
        .insert({
          sender_id: session.user.id,
          receiver_id: receiverId,
          content: text,
        })
        .select()
        .single();
      if (error) {
        pendingTempsRef.current.delete(tempId);
        setDms((prev) => prev.filter((m) => m.id !== tempId));
        setMsgText(text);
        notify(`Ошибка DM: ${error.message}`);
      } else if (data) {
        pendingTempsRef.current.delete(tempId);
        setDms((prev) => {
          if (prev.some((m) => m.id === data.id)) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) =>
            m.id === tempId ? (data as DirectMessage) : m
          );
        });
      }
      return;
    }

    if (!activeChannelId) return;
    if (editingMsgId) {
      const editId = editingMsgId;
      const prevContent =
        messages.find((m) => m.id === editId)?.content ?? text;
      // Оптимистичное редактирование
      setMessages((prev) =>
        prev.map((m) =>
          m.id === editId ? { ...m, content: text, edited: true } : m
        )
      );
      setEditingMsgId(null);
      setMsgText("");
      const { error } = await supabase
        .from("messages")
        .update({ content: text, edited: true })
        .eq("id", editId);
      if (error) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === editId ? { ...m, content: prevContent } : m
          )
        );
        notify(`Ошибка редактирования: ${error.message}`);
      }
      return;
    }

    if (replyText) {
      text = `> ${replyText}\n${text}`;
      setReplyText(null);
    }
    // Оптимистично: сообщение видно мгновенно, не ждём эхо Realtime
    const tempId = makeTempId();
    pendingTempsRef.current.add(tempId);
    const optimistic: Message = {
      id: tempId,
      channel_id: activeChannelId,
      author_id: session.user.id,
      content: text,
      image_url: null,
      reactions: {},
      edited: false,
      created_at: new Date().toISOString(),
      profiles: me,
    };
    setMessages((prev) => [...prev, optimistic]);
    setMsgText("");
    const { data, error } = await supabase
      .from("messages")
      .insert({
        channel_id: activeChannelId,
        author_id: session.user.id,
        content: text,
      })
      .select("*, profiles(*)")
      .single();
    if (error) {
      pendingTempsRef.current.delete(tempId);
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setMsgText(text);
      notify(`Ошибка отправки: ${error.message}`);
    } else if (data) {
      pendingTempsRef.current.delete(tempId);
      try {
        localStorage.setItem(`cordly_slow:${activeChannelId}`, String(Date.now()));
      } catch {}
      const real = data as Message;
      setMessages((prev) => {
        if (prev.some((m) => m.id === real.id)) {
          return prev.filter((m) => m.id !== tempId);
        }
        return prev.map((m) => (m.id === tempId ? real : m));
      });
    }
  };

  const toggleReaction = async (
    target: "message" | "dm",
    id: string,
    current: ReactionsMap | undefined,
    emoji: string
  ) => {
    if (!session?.user) return;
    const myId = session.user.id;
    const next: ReactionsMap = { ...(current ?? {}) };
    const arr = [...(next[emoji] ?? [])];
    const idx = arr.indexOf(myId);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(myId);
    if (arr.length) next[emoji] = arr;
    else delete next[emoji];

    // Оптимистично обновляем UI, потом пишем в БД
    if (target === "dm") {
      setDms((prev) =>
        prev.map((m) => (m.id === id ? { ...m, reactions: next } : m))
      );
    } else {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, reactions: next } : m))
      );
    }
    const table = target === "dm" ? "direct_messages" : "messages";
    const { error } = await supabase.from(table).update({ reactions: next }).eq("id", id);
    if (error) {
      notify(`Реакции (выполните upgrade_v2.sql): ${error.message}`);
      if (target === "dm") {
        setDms((prev) =>
          prev.map((m) => (m.id === id ? { ...m, reactions: current } : m))
        );
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, reactions: current } : m))
        );
      }
    }
  };

  const handleDeleteMessage = async (id: string) => {
    const idx = messages.findIndex((m) => m.id === id);
    const removed = idx >= 0 ? messages[idx] : null;
    setMessages((prev) => prev.filter((m) => m.id !== id));
    const { error } = await supabase.from("messages").delete().eq("id", id);
    if (error) {
      if (removed) {
        setMessages((prev) => {
          const copy = [...prev];
          copy.splice(Math.min(idx, copy.length), 0, removed);
          return copy;
        });
      }
      notify(`Ошибка удаления: ${error.message}`);
    } else if (removed) {
      void logAudit(
        "delete_message",
        removed.id,
        getProfile(removed.author_id)?.display_name ?? null,
        (removed.content || "").slice(0, 80) || null
      );
    }
  };

  // Публичный адрес сайта: NEXT_PUBLIC_APP_URL (Vercel) или текущий origin.
  // С localhost ссылка другу не подойдёт — он откроет свой компьютер, а не твой.
  const getPublicOrigin = () => {
    const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
    if (configured) return configured;
    return typeof window !== "undefined" ? window.location.origin : "";
  };

  const getInviteUrl = () => {
    if (!activeServer) return "";
    const code = activeServer.invite_code || activeServer.id.slice(0, 8);
    return `${getPublicOrigin()}/?invite=${code}`;
  };

  const copyInviteLink = async () => {
    if (!activeServer) return;
    const origin = getPublicOrigin();
    if (origin.includes("localhost") || origin.includes("127.0.0.1")) {
      notify(
        "Сейчас открыт localhost — такая ссылка у друга не загрузится. Открой Cordly по публичному адресу (Vercel: твой-домен.vercel.app) и скопируй ссылку оттуда."
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(getInviteUrl());
      notify("Ссылка-приглашение скопирована!", "ok");
    } catch {
      notify(`Не удалось скопировать. Ссылка: ${getInviteUrl()}`);
    }
  };

  const friendshipWith = (otherId: string) =>
    friendships.find(
      (f) =>
        (f.requester_id === session?.user.id && f.addressee_id === otherId) ||
        (f.addressee_id === session?.user.id && f.requester_id === otherId)
    );

  const removeFriendship = async (friendshipId: string) => {
    if (!session?.user) return;
    const prev = friendships;
    setFriendships((cur) => cur.filter((f) => f.id !== friendshipId));
    const { error } = await supabase
      .from("friendships")
      .delete()
      .eq("id", friendshipId);
    if (error) {
      setFriendships(prev);
      notify(`Не удалось удалить: ${error.message}`);
    }
  };

  // «Помахать пользователю» (как в Discord): первое сообщение пустого ЛС
  const waveDmUser = async () => {
    if (!session?.user || !activeDmUserId) return;
    if (blockedIds.includes(activeDmUserId)) return;
    const { data, error } = await supabase
      .from("direct_messages")
      .insert({
        sender_id: session.user.id,
        receiver_id: activeDmUserId,
        content: "👋",
      })
      .select()
      .single();
    if (!error && data) {
      const row = data as DirectMessage;
      setDms((prev) =>
        prev.some((m) => m.id === row.id) ? prev : [...prev, row]
      );
    } else if (error) {
      notify(`Не удалось помахать: ${error.message}`);
    }
  };

  const respondFriendRequest = async (friendshipId: string, accept: boolean) => {
    if (!session?.user) return;
    if (!accept) {
      await removeFriendship(friendshipId);
      notify("Заявка отклонена", "ok");
      return;
    }
    const prev = friendships;
    setFriendships((cur) =>
      cur.map((f) => (f.id === friendshipId ? { ...f, status: "accepted" as const } : f))
    );
    const { data, error } = await supabase
      .from("friendships")
      .update({ status: "accepted" })
      .eq("id", friendshipId)
      .eq("addressee_id", session.user.id)
      .select()
      .single();
    if (error) {
      setFriendships(prev);
      notify(`Не удалось принять заявку: ${error.message}`);
    } else if (data) {
      setFriendships((cur) =>
        cur.map((f) => (f.id === friendshipId ? (data as Friendship) : f))
      );
      notify("Теперь вы друзья!", "ok");
      setFriendsTab("all");
    }
  };

  const sendFriendRequest = async (otherId: string) => {
    if (!session?.user || otherId === session.user.id) return;
    const existing = friendshipWith(otherId);
    if (existing?.status === "accepted") {
      notify("Этот пользователь уже у тебя в друзьях", "ok");
      return;
    }
    if (existing?.requester_id === session.user.id) {
      notify("Заявка уже отправлена — жди, пока примут", "ok");
      return;
    }
    if (existing) {
      // Пользователь сам прислал заявку — просто принимаем её
      await respondFriendRequest(existing.id, true);
      return;
    }
    const { data, error } = await supabase
      .from("friendships")
      .insert({
        requester_id: session.user.id,
        addressee_id: otherId,
        status: "pending",
      })
      .select()
      .single();
    if (error) {
      notify(`Не удалось отправить заявку (выполните upgrade_v4.sql): ${error.message}`);
      return;
    }
    if (data) {
      setFriendships((prev) =>
        prev.some((f) => f.id === data.id) ? prev : [...prev, data as Friendship]
      );
    }
    notify("Заявка в друзья отправлена!", "ok");
  };

  const addFriendToServer = async (friendId: string) => {
    if (!activeServer || !session?.user) return;
    if (friendId === activeServer.owner_id) {
      notify("Этот пользователь уже владелец сервера", "ok");
      return;
    }
    if (serverMembers.some((m) => m.user_id === friendId)) {
      notify("Пользователь уже на этом сервере", "ok");
      return;
    }
    const { data, error } = await supabase
      .from("server_members")
      .insert({ server_id: activeServer.id, user_id: friendId })
      .select()
      .single();
    if (error) {
      const errCode = (error as unknown as { code?: string }).code;
      if (errCode === "23505") {
        notify("Пользователь уже на этом сервере", "ok");
        return;
      }
      notify(
        `Не удалось добавить друга на сервер (выполни upgrade_v5.sql): ${error.message}`
      );
      return;
    }
    if (data) {
      const row = data as ServerMember;
      setServerMembers((prev) =>
        prev.some((m) => m.id === row.id) ? prev : [...prev, row]
      );
      setMembershipRows((prev) =>
        prev.some((m) => m.id === row.id) ? prev : [...prev, row]
      );
    }
    const friend = profiles.find((p) => p.id === friendId);
    notify(
      `${friend?.display_name ?? "Пользователь"} теперь на сервере «${activeServer.name}»`,
      "ok"
    );
  };

  const openProfile = () => {
    if (!me) return;
    setProfName(me.display_name);
    setProfStatus(me.status);
    setProfCustom(me.custom_status || "");
    setProfColor(me.avatar_color);
    setShowProfileModal(true);
  };

  const saveProfile = async () => {
    if (!me) return;
    const { data, error } = await supabase
      .from("profiles")
      .update({
        display_name: profName.trim() || me.display_name,
        status: profStatus,
        custom_status: profCustom.trim(),
        avatar_color: profColor,
      })
      .eq("id", me.id)
      .select()
      .single();
    if (error) {
      notify(`Ошибка профиля: ${error.message}`);
      return;
    }
    if (data) {
      setMe(data as Profile);
      setProfiles((prev) =>
        prev.map((p) => (p.id === data.id ? (data as Profile) : p))
      );
    }
    setShowProfileModal(false);
  };

  const handleSignOut = async () => {
    if (!confirm("Точно ли вы хотите выйти из аккаунта?")) return;
    setActiveVoiceChannel(null);
    stopAllRings();
    clearOutgoingTimeout();
    if (dmCallRoomRef.current || currentCallSignalRef.current) {
      await endDmCall();
    }
    const signalId = currentCallSignalRef.current;
    currentCallSignalRef.current = null;
    setDmCallUserId(null);
    setDmCallRoom(null);
    setIncomingCall(null);
    if (signalId) {
      await supabase.from("call_signals").delete().eq("id", signalId);
    }
    await supabase.auth.signOut();
  };

  // ---------- v6: профиль-попап, заметки, блокировки ----------
  const openPopout = (userId: string) => {
    setPopoutUserId(userId);
    setNoteDraft(notesMap[userId] ?? "");
    setShowStatusMenu(false);
  };

  const setMyStatus = async (status: UserStatus, custom?: string) => {
    if (!session?.user) return;
    const nextCustom = custom ?? me?.custom_status ?? "";
    setMe((cur) =>
      cur ? { ...cur, status, custom_status: nextCustom } : cur
    );
    setProfiles((prev) =>
      prev.map((pr) =>
        pr.id === session.user.id
          ? { ...pr, status, custom_status: nextCustom }
          : pr
      )
    );
    const { error } = await supabase
      .from("profiles")
      .update({ status, custom_status: nextCustom })
      .eq("id", session.user.id);
    if (error) {
      notify(`Не удалось изменить статус: ${error.message}`);
    }
  };

  const saveNoteFor = async (targetId: string) => {
    if (!session?.user) return;
    const note = noteDraft.trim();
    const { data, error } = await supabase
      .from("user_notes")
      .upsert(
        { user_id: session.user.id, target_id: targetId, note },
        { onConflict: "user_id,target_id" }
      )
      .select()
      .single();
    if (error) {
      notify(`Заметка не сохранилась (выполни upgrade_v6.sql): ${error.message}`);
      return;
    }
    if (data) {
      setNotesMap((prev) => ({ ...prev, [targetId]: (data as UserNote).note }));
      notify("Заметка сохранена — её видишь только ты", "ok");
    }
  };

  const toggleBlockUser = async (targetId: string) => {
    if (!session?.user) return;
    const isBlocked = blockedIds.includes(targetId);
    if (isBlocked) {
      setBlockedIds((prev) => prev.filter((id) => id !== targetId));
      const { error } = await supabase
        .from("user_blocks")
        .delete()
        .eq("blocker_id", session.user.id)
        .eq("blocked_id", targetId);
      if (error) {
        setBlockedIds((prev) => [...prev, targetId]);
        notify(`Не удалось разблокировать (выполни upgrade_v6.sql): ${error.message}`);
      } else {
        notify("Пользователь разблокирован", "ok");
      }
    } else {
      setBlockedIds((prev) => [...prev, targetId]);
      const { error } = await supabase
        .from("user_blocks")
        .insert({ blocker_id: session.user.id, blocked_id: targetId });
      if (error) {
        setBlockedIds((prev) => prev.filter((id) => id !== targetId));
        notify(`Не удалось заблокировать (выполни upgrade_v6.sql): ${error.message}`);
      } else {
        notify("Пользователь заблокирован: его сообщения, звонки и заявки скрыты", "ok");
      }
    }
  };

  // ---------- v6: сохранённое ----------
  const isSaved = (refId: string) => savedItems.some((s) => s.ref_id === refId);

  const toggleSaveItem = async (
    kind: "message" | "dm",
    refId: string,
    snapshot: {
      content: string;
      author_name: string;
      channel_id?: string | null;
      dm_user_id?: string | null;
    }
  ) => {
    if (!session?.user) return;
    const existing = savedItems.find((x) => x.ref_id === refId);
    if (existing) {
      setSavedItems((prev) => prev.filter((x) => x.id !== existing.id));
      const { error } = await supabase
        .from("saved_items")
        .delete()
        .eq("id", existing.id);
      if (error) notify(`Сохранённое (выполни upgrade_v6.sql): ${error.message}`);
      return;
    }
    const { data, error } = await supabase
      .from("saved_items")
      .insert({
        user_id: session.user.id,
        kind,
        ref_id: refId,
        channel_id: snapshot.channel_id ?? null,
        dm_user_id: snapshot.dm_user_id ?? null,
        content: snapshot.content.slice(0, 300),
        author_name: snapshot.author_name,
      })
      .select()
      .single();
    if (error) {
      notify(`Не удалось сохранить (выполни upgrade_v6.sql): ${error.message}`);
      return;
    }
    if (data) {
      setSavedItems((prev) => [data as SavedItem, ...prev]);
      notify("Добавлено в 🔖 Сохранённое", "ok");
    }
  };

  // ---------- v6: закрепы ----------
  const togglePin = async (kind: "message" | "dm", id: string, cur: boolean) => {
    const apply = (val: boolean) => {
      if (kind === "dm") {
        setDms((prev) => prev.map((m) => (m.id === id ? { ...m, pinned: val } : m)));
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, pinned: val } : m))
        );
      }
    };
    apply(!cur);
    const table = kind === "dm" ? "direct_messages" : "messages";
    const { error } = await supabase.from(table).update({ pinned: !cur }).eq("id", id);
    if (error) {
      apply(cur);
      notify(`Закреп не работает (выполни upgrade_v6.sql): ${error.message}`);
    }
  };

  // ---------- v6: опросы ----------
  const createPollMessage = async () => {
    if (!session?.user) return;
    const question = pollQuestion.trim();
    const options = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!question || options.length < 2) {
      notify("Заполни вопрос и минимум два варианта опроса");
      return;
    }
    const poll: PollData = { question, options, votes: {} };
    if (mode === "dm" && activeDmUserId) {
      const receiverId = activeDmUserId;
      const { data, error } = await supabase
        .from("direct_messages")
        .insert({ sender_id: session.user.id, receiver_id: receiverId, content: question, poll })
        .select()
        .single();
      if (error) {
        notify(`Опросы требуют upgrade_v6.sql: ${error.message}`);
        return;
      }
      if (data) setDms((prev) => [...prev, data as DirectMessage]);
    } else if (activeChannelId) {
      const { data, error } = await supabase
        .from("messages")
        .insert({ channel_id: activeChannelId, author_id: session.user.id, content: question, poll })
        .select("*, profiles(*)")
        .single();
      if (error) {
        notify(`Опросы требуют upgrade_v6.sql: ${error.message}`);
        return;
      }
      if (data) setMessages((prev) => [...prev, data as Message]);
    }
    broadcastTyping(false);
    setPollQuestion("");
    setPollOptions(["", ""]);
    setPollMode(false);
  };

  const votePoll = async (
    kind: "message" | "dm",
    id: string,
    poll: PollData,
    optionIdx: number
  ) => {
    if (!session?.user) return;
    const nextPoll: PollData = {
      ...poll,
      votes: { ...poll.votes, [session.user.id]: optionIdx },
    };
    const apply = (val: PollData) => {
      if (kind === "dm") {
        setDms((prev) => prev.map((m) => (m.id === id ? { ...m, poll: val } : m)));
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, poll: val } : m))
        );
      }
    };
    apply(nextPoll);
    const table = kind === "dm" ? "direct_messages" : "messages";
    const { error } = await supabase.from(table).update({ poll: nextPoll }).eq("id", id);
    if (error) {
      apply(poll);
      notify(`Голосование не работает (выполни upgrade_v6.sql): ${error.message}`);
    }
  };

  // ---------- v6: треды ----------
  const openThread = async (rootId: string) => {
    setThreadRootId(rootId);
    const parent = messages.find((m) => m.id === rootId);
    if (parent) setThreadMessages([parent]);
    const { data } = await supabase
      .from("messages")
      .select("*, profiles(*)")
      .eq("thread_root_id", rootId)
      .order("created_at", { ascending: true })
      .limit(150);
    if (data) {
      setThreadMessages((prev) => {
        const replies = data as Message[];
        const merged = [...prev];
        replies.forEach((r) => {
          if (!merged.some((m) => m.id === r.id)) merged.push(r);
        });
        merged.sort(
          (a, b) =>
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        return merged;
      });
    }
  };

  const sendThreadReply = async () => {
    const text = threadText.trim();
    if (!text || !session?.user || !threadRootId || !activeChannelId) return;
    const rootId = threadRootId;
    const tempId = makeTempId();
    pendingTempsRef.current.add(tempId);
    const optimistic: Message = {
      id: tempId,
      channel_id: activeChannelId,
      author_id: session.user.id,
      content: text,
      image_url: null,
      reactions: {},
      edited: false,
      thread_root_id: rootId,
      created_at: new Date().toISOString(),
      profiles: me,
    };
    setThreadMessages((prev) => [...prev, optimistic]);
    setMessages((prev) => [...prev, optimistic]);
    setThreadText("");
    const { data, error } = await supabase
      .from("messages")
      .insert({
        channel_id: activeChannelId,
        author_id: session.user.id,
        content: text,
        thread_root_id: rootId,
      })
      .select("*, profiles(*)")
      .single();
    pendingTempsRef.current.delete(tempId);
    if (error) {
      setThreadMessages((prev) => prev.filter((m) => m.id !== tempId));
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      notify(`Треды требуют upgrade_v6.sql: ${error.message}`);
      setThreadText(text);
      return;
    }
    if (data) {
      const real = data as Message;
      setThreadMessages((prev) =>
        prev.some((m) => m.id === real.id)
          ? prev.filter((m) => m.id !== tempId)
          : prev.map((m) => (m.id === tempId ? real : m))
      );
      setMessages((prev) =>
        prev.some((m) => m.id === real.id)
          ? prev.filter((m) => m.id !== tempId)
          : prev.map((m) => (m.id === tempId ? real : m))
      );
    }
  };

  // ---------- v6: роли и модерация сервера ----------
  const activeServerForMod =
    servers.find((s) => s.id === activeServerId) ?? null;
  const myMemberRow = session?.user
    ? serverMembers.find((m) => m.user_id === session.user.id)
    : undefined;
  const myRoleObj = myMemberRow?.role_id
    ? serverRoles.find((r) => r.id === myMemberRow.role_id)
    : undefined;
  const amServerOwner = !!activeServerForMod && !!session?.user && activeServerForMod.owner_id === session.user.id;
  const hasPerm = (perm: string): boolean => {
    if (amServerOwner) return true;
    const perms = myRoleObj?.permissions ?? [];
    return perms.includes("administrator") || perms.includes(perm);
  };
  const roleOfUser = (userId: string): ServerRole | undefined => {
    const row = serverMembers.find((m) => m.user_id === userId);
    if (!row?.role_id) return undefined;
    return serverRoles.find((r) => r.id === row.role_id);
  };
  const memberNickname = (userId: string): string | undefined =>
    serverMembers.find((m) => m.user_id === userId)?.nickname || undefined;
  const memberMutedFor = (userId: string): Date | null => {
    const row = serverMembers.find((m) => m.user_id === userId);
    if (!row?.muted_until) return null;
    const d = new Date(row.muted_until);
    return d.getTime() > Date.now() ? d : null;
  };
  const isMeMuted = session?.user ? !!memberMutedFor(session.user.id) : false;

  const updateMemberRow = async (
    userId: string,
    patch: Partial<ServerMember>,
    actionLabel: string
  ) => {
    if (!activeServerForMod) return;
    setServerMembers((prev) =>
      prev.map((m) =>
        m.user_id === userId && m.server_id === activeServerForMod.id
          ? { ...m, ...patch }
          : m
      )
    );
    const { error } = await supabase
      .from("server_members")
      .update(patch)
      .eq("server_id", activeServerForMod.id)
      .eq("user_id", userId);
    if (error) {
      notify(`${actionLabel} (выполни upgrade_v6.sql): ${error.message}`);
    }
  };

  // v7: запись в журнал аудита сервера (ошибки молча игнорируем)
  const logAudit = async (
    action: string,
    targetId?: string | null,
    targetName?: string | null,
    details?: string | null
  ) => {
    if (!activeServerForMod || !session?.user) return;
    await supabase.from("audit_log").insert({
      server_id: activeServerForMod.id,
      actor_id: session.user.id,
      action,
      target_id: targetId ?? null,
      target_name: targetName ?? null,
      details,
    });
  };

  const kickMember = async (userId: string) => {
    if (!activeServerForMod || !session?.user) return;
    const prof = profilesRef.current.find((p) => p.id === userId);
    if (!confirm(`Кикнуть ${prof?.display_name ?? "пользователя"} с сервера «${activeServerForMod.name}»?`)) return;
    setServerMembers((prev) => prev.filter((m) => m.user_id !== userId));
    setMemberManageUserId(null);
    const { error } = await supabase
      .from("server_members")
      .delete()
      .eq("server_id", activeServerForMod.id)
      .eq("user_id", userId);
    if (error) notify(`Кик не сработал (выполни upgrade_v6.sql): ${error.message}`);
    else {
      notify("Участник кикнут", "ok");
      void logAudit("kick", userId, prof?.display_name ?? null);
    }
  };

  const banMemberUser = async (userId: string) => {
    if (!activeServerForMod || !session?.user) return;
    const prof = profilesRef.current.find((p) => p.id === userId);
    if (!confirm(`Забанить ${prof?.display_name ?? "пользователя"} на сервере «${activeServerForMod.name}»? Он не сможет вернуться по инвайту.`)) return;
    setServerBans((prev) => [
      ...prev,
      {
        id: `temp-${userId}`,
        server_id: activeServerForMod.id,
        user_id: userId,
        reason: "",
        banned_by: session.user.id,
        created_at: new Date().toISOString(),
      },
    ]);
    setServerMembers((prev) => prev.filter((m) => m.user_id !== userId));
    setMemberManageUserId(null);
    const { error } = await supabase.from("server_bans").insert({
      server_id: activeServerForMod.id,
      user_id: userId,
      reason: "",
      banned_by: session.user.id,
    });
    if (!error) {
      await supabase
        .from("server_members")
        .delete()
        .eq("server_id", activeServerForMod.id)
        .eq("user_id", userId);
      void logAudit("ban", userId, prof?.display_name ?? null);
    } else {
      notify(`Бан не сработал (выполни upgrade_v6.sql): ${error.message}`);
    }
  };

  const unbanUserById = async (banId: string) => {
    const target = serverBans.find((b) => b.id === banId);
    setServerBans((prev) => prev.filter((b) => b.id !== banId));
    const { error } = await supabase.from("server_bans").delete().eq("id", banId);
    if (error) {
      if (target) setServerBans((prev) => [...prev, target]);
      notify(`Разбан не сработал: ${error.message}`);
    } else {
      notify("Пользователь разбанен", "ok");
      if (target)
        void logAudit(
          "unban",
          target.user_id,
          getProfile(target.user_id)?.display_name ?? null
        );
    }
  };

  // v7: загрузка аудита/событий/вебхуков при открытии управления сервером
  useEffect(() => {
    if (!showServerManage || !activeServerForMod) return;
    const sid = activeServerForMod.id;
    void (async () => {
      const [a, e, w] = await Promise.all([
        supabase
          .from("audit_log")
          .select("*")
          .eq("server_id", sid)
          .order("created_at", { ascending: false })
          .limit(80),
        supabase
          .from("server_events")
          .select("*")
          .eq("server_id", sid)
          .order("starts_at", { ascending: true }),
        supabase
          .from("webhooks")
          .select("*")
          .eq("server_id", sid)
          .order("created_at", { ascending: true }),
      ]);
      if (a.data) setAuditList(a.data as AuditLog[]);
      if (e.data) setServerEvents(e.data as ServerEvent[]);
      if (w.data) setWebhooksList(w.data as WebhookRow[]);
    })();
  }, [showServerManage, activeServerForMod?.id]);

  const createServerEvent = async () => {
    if (!activeServerForMod || !session?.user) return;
    const title = eventTitle.trim();
    const when = new Date(eventWhen);
    if (!title || Number.isNaN(when.getTime())) {
      notify("Укажи название события и дату/время");
      return;
    }
    const { data, error } = await supabase
      .from("server_events")
      .insert({
        server_id: activeServerForMod.id,
        title,
        description: eventDesc.trim(),
        starts_at: when.toISOString(),
        created_by: session.user.id,
      })
      .select()
      .single();
    if (error) {
      notify(`Событие не создалось (выполни upgrade_v7.sql): ${error.message}`);
      return;
    }
    if (data)
      setServerEvents((prev) =>
        [...prev, data as ServerEvent].sort((x, y) =>
          x.starts_at.localeCompare(y.starts_at)
        )
      );
    // Напоминание создателю за 15 минут до события
    await supabase.from("message_reminders").insert({
      user_id: session.user.id,
      remind_at: new Date(when.getTime() - 15 * 60000).toISOString(),
      title: `🗓 Скоро: ${title}`,
      body:
        eventDesc.trim() ||
        `Событие на сервере «${activeServerForMod.name}»`,
      url: "/",
    });
    setEventTitle("");
    setEventDesc("");
    setEventWhen("");
    notify("Событие создано 🗓", "ok");
  };

  const deleteServerEvent = async (id: string) => {
    setServerEvents((prev) => prev.filter((e) => e.id !== id));
    await supabase.from("server_events").delete().eq("id", id);
  };

  const createWebhook = async () => {
    if (!activeServerForMod || !session?.user) return;
    const chId = webhookChannelId || textChannels[0]?.id;
    if (!chId) {
      notify("Сначала создай текстовый канал на сервере");
      return;
    }
    const { data, error } = await supabase
      .from("webhooks")
      .insert({
        server_id: activeServerForMod.id,
        channel_id: chId,
        name: webhookName.trim() || "Webhook",
        created_by: session.user.id,
      })
      .select()
      .single();
    if (error) {
      notify(`Вебхук не создался (выполни upgrade_v7.sql): ${error.message}`);
      return;
    }
    if (data) {
      setWebhooksList((prev) => [...prev, data as WebhookRow]);
      setLastWebhookUrl(
        `${getPublicOrigin()}/api/webhook/${(data as WebhookRow).token}`
      );
    }
    setWebhookName("");
  };

  const deleteWebhook = async (id: string) => {
    setWebhooksList((prev) => prev.filter((w) => w.id !== id));
    await supabase.from("webhooks").delete().eq("id", id);
  };

  const createRole = async () => {
    if (!activeServerForMod) return;
    const name = newRoleName.trim();
    if (!name) return;
    const { data, error } = await supabase
      .from("server_roles")
      .insert({
        server_id: activeServerForMod.id,
        name,
        color: newRoleColor,
        permissions: newRolePerms,
        position: serverRoles.length,
      })
      .select()
      .single();
    if (error) {
      notify(`Роль не создалась (выполни upgrade_v6.sql): ${error.message}`);
      return;
    }
    if (data) setServerRoles((prev) => [...prev, data as ServerRole]);
    setNewRoleName("");
    setNewRolePerms([]);
    notify("Роль создана", "ok");
  };

  const deleteRoleById = async (roleId: string) => {
    if (!confirm("Удалить эту роль? Участники с ней станут без роли.")) return;
    setServerRoles((prev) => prev.filter((r) => r.id !== roleId));
    const { error } = await supabase.from("server_roles").delete().eq("id", roleId);
    if (error) notify(`Не удалось удалить роль: ${error.message}`);
  };

  const saveServerManageSettings = async () => {
    if (!activeServerForMod) return;
    const maxUses = parseInt(srvInviteMax, 10);
    const days = parseInt(srvInviteDays, 10);
    const patch: Record<string, unknown> = {
      banner_url: srvBannerUrl.trim() || null,
      welcome_text: srvWelcome.trim(),
      rules_text: srvRules.trim(),
      invite_max_uses: Number.isFinite(maxUses) && maxUses > 0 ? maxUses : null,
      invite_expires_at:
        Number.isFinite(days) && days > 0
          ? new Date(Date.now() + days * 24 * 3600 * 1000).toISOString()
          : null,
      verification_level: parseInt(srvVerification, 10) || 0,
    };
    const { data, error } = await supabase
      .from("servers")
      .update(patch)
      .eq("id", activeServerForMod.id)
      .select()
      .single();
    if (error) {
      notify(`Настройки сервера не сохранились (ты не владелец?): ${error.message}`);
      return;
    }
    if (data) {
      setServers((prev) =>
        prev.map((s) => (s.id === data.id ? (data as Server) : s))
      );
    }
    notify("Настройки сервера сохранены", "ok");
  };

  const addServerEmoji = async () => {
    if (!activeServerForMod) return;
    const name = emojiNameInput.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
    const url = emojiUrlInput.trim();
    if (!name || !url) {
      notify("Укажи имя эмодзи (латиница/цифры/_) и ссылку на картинку");
      return;
    }
    const { data, error } = await supabase
      .from("server_emojis")
      .insert({ server_id: activeServerForMod.id, name, url })
      .select()
      .single();
    if (error) {
      notify(`Эмодзи не добавился (выполни upgrade_v6.sql): ${error.message}`);
      return;
    }
    if (data) setServerEmojis((prev) => [...prev, data as ServerEmoji]);
    setEmojiNameInput("");
    setEmojiUrlInput("");
    notify("Эмодзи добавлено — вставляй в чат как :" + name + ":", "ok");
  };

  const deleteServerEmoji = async (emojiId: string) => {
    setServerEmojis((prev) => prev.filter((e) => e.id !== emojiId));
    const { error } = await supabase
      .from("server_emojis")
      .delete()
      .eq("id", emojiId);
    if (error) notify(`Не удалось удалить эмодзи: ${error.message}`);
  };

  if (!authReady) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#0f1014] text-zinc-400">
        Загрузка Cordly…
      </div>
    );
  }

  // Modern Auth screen
  if (!session) {
    return (
      <div className="h-screen flex items-center justify-center bg-gradient-to-br from-[#0f1014] via-[#151722] to-[#0f1014] px-4">
        <form
          onSubmit={handleAuthSubmit}
          className="w-full max-w-md bg-[#181920]/90 backdrop-blur-xl rounded-2xl p-8 shadow-2xl border border-white/10"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="Cordly"
            className="w-44 mx-auto mb-1 select-none"
            draggable={false}
          />
          <p className="text-sm text-zinc-400 text-center mb-6">
            {isSignUp ? "Создайте аккаунт" : "Войдите, чтобы начать общение"}
          </p>

          {isSignUp && (
            <div className="mb-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Имя
              </label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Как вас называть?"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white outline-none focus:border-indigo-500"
              />
            </div>
          )}

          <div className="mb-3">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div className="mb-5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              Пароль
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Минимум 6 символов"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          {authError && (
            <div className="mb-3 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-xl">
              {authError}
            </div>
          )}
          {authInfo && (
            <div className="mb-3 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-2.5 rounded-xl">
              {authInfo}
            </div>
          )}

          <button
            type="submit"
            disabled={authLoading}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white font-semibold text-sm shadow-lg shadow-indigo-500/25 disabled:opacity-60 transition"
          >
            {authLoading ? "Подождите…" : isSignUp ? "Зарегистрироваться" : "Войти"}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsSignUp((v) => !v);
              setAuthError(null);
              setAuthInfo(null);
            }}
            className="w-full mt-4 text-xs text-zinc-400 hover:text-white transition"
          >
            {isSignUp ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Зарегистрироваться"}
          </button>
        </form>
      </div>
    );
  }

  const activeServer = servers.find((s) => s.id === activeServerId);
  const activeChannel = channels.find((c) => c.id === activeChannelId);
  const activeDmUser = profiles.find((p) => p.id === activeDmUserId);
  // Кто сейчас в звонке с открытым собеседником (видно до входа в звонок)
  const myDmRoomWithActive =
    mode === "dm" && activeDmUserId && me
      ? dmRoomName(me.id, activeDmUserId)
      : null;
  const dmCallOccupants = myDmRoomWithActive
    ? Object.values(voicePresence).filter(
        (v) =>
          v.dmRoom === myDmRoomWithActive ||
          (!!v.dmRoom &&
            v.dmRoom.startsWith("grp-") &&
            v.dmRoom.includes(me?.id ?? "") &&
            v.dmRoom.includes(activeDmUserId ?? ""))
      )
    : [];
  const othersInDmCall = dmCallOccupants.filter(
    (v) => v.userId !== (me?.id ?? "")
  );
  const handByUser: Record<string, boolean> = {};
  Object.values(voicePresence).forEach((v) => {
    if (v.hand) handByUser[v.userId] = true;
  });
  const hdrNotifKey =
    mode === "dm" && activeDmUserId
      ? `dm:${activeDmUserId}`
      : mode === "server" && activeChannelId
      ? `ch:${activeChannelId}`
      : null;
  const hdrNotifLevel = hdrNotifKey ? notifLevelFor(hdrNotifKey) : "all";
  const AUDIT_LABELS: Record<string, string> = {
    kick: "кикнул участника",
    ban: "забанил участника",
    unban: "разбанил участника",
    delete_message: "удалил сообщение",
  };
  const textChannels = channels.filter((c) => c.type === "text");
  const voiceChannels = channels.filter((c) => c.type === "voice");

  const filteredMessages = (
    searchQuery.trim()
      ? messages.filter((m) =>
          m.content.toLowerCase().includes(searchQuery.toLowerCase())
        )
      : messages
  ).filter(
    (m) => !m.thread_root_id && !blockedIds.includes(m.author_id)
  );

  const getProfile = (id: string) => profiles.find((p) => p.id === id);

  // v6 производные значения для рендера
  const myDisplayName = me?.display_name ?? "";
  const serverEmojiMap: Record<string, string> = Object.fromEntries(
    serverEmojis.map((e) => [e.name.toLowerCase(), e.url])
  );
  const totalDmUnread = Object.values(unreadDms).reduce((a, b) => a + b, 0);
  const unreadForServer = (serverId: string) =>
    allChannelMeta
      .filter((c) => c.server_id === serverId && c.type === "text")
      .reduce((sum, c) => sum + (unreadChannels[c.id] ?? 0), 0);
  const groupByCategory = (list: Channel[]) => {
    const groups: { category: string; items: Channel[] }[] = [];
    list.forEach((c) => {
      const cat = (c.category || "").trim();
      let g = groups.find((x) => x.category === cat);
      if (!g) {
        g = { category: cat, items: [] };
        groups.push(g);
      }
      g.items.push(c);
    });
    return groups;
  };
  const pinnedCurrent =
    mode === "dm"
      ? dms.filter((m) => m.pinned && !blockedIds.includes(m.sender_id))
      : messages.filter((m) => m.pinned && !blockedIds.includes(m.author_id));
  const typingNames = Object.entries(typingUsers)
    .filter(([, v]) => v.exp > Date.now())
    .map(([, v]) => v.name);
  const popoutProfile = popoutUserId ? getProfile(popoutUserId) : undefined;
  const popoutMutualServers = popoutProfile
    ? servers.filter((srv) =>
        membershipRows.some(
          (m) => m.server_id === srv.id && m.user_id === popoutProfile.id
        )
      )
    : [];
  const memberManageProfile = memberManageUserId
    ? getProfile(memberManageUserId)
    : undefined;
  const memberManageRow = memberManageUserId
    ? serverMembers.find((m) => m.user_id === memberManageUserId)
    : undefined;
  const activeDmBlocked = !!(
    activeDmUserId && blockedIds.includes(activeDmUserId)
  );

  // v6: карточка опроса (общая для ЛС и серверных сообщений)
  const renderPollCard = (kind: "message" | "dm", m: Message | DirectMessage) => {
    const poll = m.poll;
    if (!poll) return null;
    const total = Object.keys(poll.votes ?? {}).length;
    const myVote = session?.user ? poll.votes?.[session.user.id] : undefined;
    return (
      <div className="mt-2 max-w-md rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.08] p-3">
        <div className="text-sm font-bold mb-2">📊 {poll.question}</div>
        <div className="space-y-1.5">
          {poll.options.map((opt, idx) => {
            const count = Object.values(poll.votes ?? {}).filter(
              (v) => v === idx
            ).length;
            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
            const mine = myVote === idx;
            return (
              <button
                key={idx}
                onClick={() => void votePoll(kind, m.id, poll, idx)}
                className={`relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-sm transition ${
                  mine
                    ? "border-indigo-400 bg-indigo-500/20 text-white"
                    : "border-white/10 bg-black/25 hover:border-indigo-400/50 text-zinc-200"
                }`}
              >
                {total > 0 && (
                  <span
                    className="absolute inset-y-0 left-0 bg-indigo-500/25"
                    style={{ width: `${pct}%` }}
                  />
                )}
                <span className="relative flex items-center justify-between gap-2">
                  <span className="truncate">
                    {opt} {mine ? "✓" : ""}
                  </span>
                  <span className="text-xs text-zinc-400 shrink-0">
                    {count} · {pct}%
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="text-[11px] text-zinc-500 mt-2">
          {total} {total === 1 ? "голос" : total >= 2 && total <= 4 ? "голоса" : "голосов"} · нажми на вариант, чтобы проголосовать
        </div>
      </div>
    );
  };

  // Настоящие друзья = только принятые заявки (а НЕ все зарегистрированные)
  const myUserId = session.user.id;
  const friendIds = new Set(
    friendships
      .filter((f) => f.status === "accepted")
      .map((f) => (f.requester_id === myUserId ? f.addressee_id : f.requester_id))
  );
  const incomingRequests = friendships.filter(
    (f) => f.status === "pending" && f.addressee_id === myUserId
  );
  const outgoingRequests = friendships.filter(
    (f) => f.status === "pending" && f.requester_id === myUserId
  );
  const serverMemberIds = new Set<string>(serverMembers.map((m) => m.user_id));
  if (activeServer) serverMemberIds.add(activeServer.owner_id);
  const serverMemberProfiles = profiles.filter((p) => serverMemberIds.has(p.id));
  const sharedServers = activeDmUser
    ? servers.filter((s) =>
        membershipRows.some(
          (m) => m.server_id === s.id && m.user_id === activeDmUser.id
        )
      )
    : [];

  const bgMain = dark ? "bg-[#111216] text-zinc-100" : "bg-white text-zinc-900";
  const bgSide = dark ? "bg-[#16171d]" : "bg-zinc-100";
  const bgRail = dark ? "bg-[#0d0e12]" : "bg-zinc-200";
  const borderCol = dark ? "border-white/[0.06]" : "border-zinc-200";

  return (
    <div className={`flex h-screen w-screen overflow-hidden ${bgMain}`}>
      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-[100] max-w-md text-white text-xs font-medium px-4 py-3 rounded-xl shadow-2xl flex items-start gap-3 border ${
            toast.kind === "ok"
              ? "bg-emerald-600/95 border-emerald-400/30"
              : "bg-rose-600/95 border-rose-400/30"
          }`}
        >
          <span>{toast.msg}</span>
          <button onClick={() => setToast(null)} className="font-bold">
            ✕
          </button>
        </div>
      )}

      {/* Rail */}
      <nav className={`w-[70px] shrink-0 ${bgRail} flex flex-col items-center py-3 gap-2.5 overflow-y-auto border-r ${borderCol}`}>
        <button
          title="Друзья и личные сообщения"
          onClick={() => {
            setMode("dm");
            setActiveDmUserId(null);
            setViewSaved(false);
            setViewVoiceStage(false);
          }}
          className={`relative w-11 h-11 rounded-2xl flex items-center justify-center text-lg transition-all ${
            mode === "dm"
              ? "bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30"
              : dark
              ? "bg-white/[0.06] text-zinc-300 hover:bg-indigo-500 hover:text-white"
              : "bg-white text-zinc-700 hover:bg-indigo-500 hover:text-white"
          }`}
        >
          💬
          {totalDmUnread > 0 && (
            <span className="absolute -bottom-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center border-2 border-[#0d0e12]">
              {totalDmUnread > 9 ? "9+" : totalDmUnread}
            </span>
          )}
        </button>

        <div className={`w-7 h-px ${dark ? "bg-white/10" : "bg-zinc-300"}`} />

        {servers.map((s) => (
          <button
            key={s.id}
            title={s.name}
            onClick={() => {
              setMode("server");
              setActiveServerId(s.id);
            }}
            className={`relative w-11 h-11 font-bold text-xs transition-all flex items-center justify-center ${
              mode === "server" && s.id === activeServerId
                ? "rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30"
                : dark
                ? "rounded-3xl bg-white/[0.06] text-zinc-200 hover:rounded-2xl hover:bg-indigo-500 hover:text-white"
                : "rounded-3xl bg-white text-zinc-800 hover:rounded-2xl hover:bg-indigo-500 hover:text-white"
            }`}
          >
            {s.short || s.name.slice(0, 2).toUpperCase()}
            {unreadForServer(s.id) > 0 && (
              <span className="absolute -bottom-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center border-2 border-[#0d0e12]">
                {unreadForServer(s.id) > 9 ? "9+" : unreadForServer(s.id)}
              </span>
            )}
          </button>
        ))}

        <button
          title="Создать сервер"
          onClick={() => setShowServerModal(true)}
          className={`w-11 h-11 rounded-3xl text-emerald-400 text-2xl transition-all flex items-center justify-center hover:rounded-2xl hover:bg-emerald-500 hover:text-white ${
            dark ? "bg-white/[0.06]" : "bg-white"
          }`}
        >
          +
        </button>

        <button
          title="Вступить на сервер по ссылке или коду"
          onClick={() => setShowJoinModal(true)}
          className={`w-11 h-11 rounded-3xl text-base transition-all flex items-center justify-center hover:rounded-2xl hover:bg-indigo-500 hover:text-white ${
            dark ? "bg-white/[0.06] text-zinc-300" : "bg-white text-zinc-700"
          }`}
        >
          🔗
        </button>
      </nav>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenu ? "fixed left-[70px] inset-y-0 z-40 flex" : "hidden md:flex"
        } w-60 shrink-0 h-full min-h-0 ${bgSide} flex-col border-r ${borderCol}`}
      >
        <div className={`h-13 py-3 shrink-0 px-4 flex items-center justify-between font-bold text-sm border-b ${borderCol}`}>
          <span className="truncate">
            {mode === "dm" ? "Личные сообщения" : activeServer?.name ?? "Cordly"}
          </span>
          {mode === "server" && activeServer && (
            <div className="flex items-center gap-1">
              <button
                title="Пригласить по ссылке"
                onClick={() => setShowInviteModal(true)}
                className="text-zinc-400 hover:text-indigo-400 text-sm px-1"
              >
                🔗
              </button>
              <button
                title="Добавить друзей на сервер"
                onClick={() => setShowAddFriendsModal(true)}
                className="text-zinc-400 hover:text-indigo-400 text-sm px-1"
              >
                👥
              </button>
              {(activeServer.owner_id === session.user.id ||
                hasPerm("manage_roles") ||
                hasPerm("manage_server")) && (
                <button
                  title="Управление сервером: роли, баннер, правила, эмодзи"
                  onClick={() => {
                    setSrvBannerUrl(activeServer.banner_url ?? "");
                    setSrvWelcome(activeServer.welcome_text ?? "");
                    setSrvVerification(
                      String(activeServer.verification_level ?? 0)
                    );
                    setSrvRules(activeServer.rules_text ?? "");
                    setSrvInviteMax(
                      activeServer.invite_max_uses != null
                        ? String(activeServer.invite_max_uses)
                        : ""
                    );
                    setSrvInviteDays("");
                    setShowServerManage(true);
                  }}
                  className="text-zinc-400 hover:text-white text-sm px-1"
                >
                  🎭
                </button>
              )}
              {(amServerOwner ||
                hasPerm("manage_channels") ||
                hasPerm("administrator")) && (
                <button
                  title="Создать канал"
                  onClick={() => setShowChannelModal(true)}
                  className="text-zinc-400 hover:text-white text-lg px-1 leading-none"
                >
                  +
                </button>
              )}
              {activeServer.owner_id === session.user.id && (
                <button
                  title="Удалить сервер"
                  onClick={handleDeleteServer}
                  className="text-zinc-400 hover:text-rose-400 text-xs px-1"
                >
                  🗑
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-4">
          {mode === "dm" ? (
            <div className="space-y-1">
              <button
                onClick={() => {
                  setViewSaved(true);
                  setActiveDmUserId(null);
                  setMobileMenu(false);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm text-left transition ${
                  viewSaved
                    ? "bg-indigo-500/20 text-white"
                    : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                }`}
              >
                <span className="w-7 h-7 rounded-full bg-amber-500/20 flex items-center justify-center text-sm shrink-0">
                  🔖
                </span>
                <span className="truncate flex-1">Сохранённое</span>
                <span className="text-[10px] text-zinc-500">
                  {savedItems.length > 0 ? savedItems.length : ""}
                </span>
              </button>
              <button
                onClick={() => setShowGroupCall(true)}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm text-left transition text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
              >
                <span className="w-7 h-7 rounded-full bg-emerald-500/20 flex items-center justify-center text-sm shrink-0">
                  📞
                </span>
                <span className="truncate">Групповой звонок</span>
              </button>
              <div className="h-px bg-white/[0.06] my-1.5" />
              {profiles.filter(
                (p) => p.id !== session.user.id && friendIds.has(p.id)
              ).length === 0 && (
                <div className="px-2.5 py-3 text-xs text-zinc-500 leading-relaxed">
                  Пока нет друзей. Открой «Друзья» → «Добавить в друзья» и отправь заявку по имени пользователя.
                </div>
              )}
              {profiles
                .filter(
                  (p) =>
                    p.id !== session.user.id &&
                    friendIds.has(p.id) &&
                    !blockedIds.includes(p.id)
                )
                .map((p) => {
                  const vp = voicePresence[p.id];
                  const myId = me?.id ?? "";
                  const inCallWithMe =
                    !!vp?.dmRoom &&
                    !!myId &&
                    (vp.dmRoom === dmRoomName(myId, p.id) ||
                      (vp.dmRoom.startsWith("grp-") &&
                        vp.dmRoom.includes(myId)));
                  const inServerVoice = !!vp?.channelId;
                  return (
                  <button
                    key={p.id}
                    onClick={() => {
                      setActiveDmUserId(p.id);
                      setViewSaved(false);
                      setMobileMenu(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm text-left transition ${
                      p.id === activeDmUserId
                        ? "bg-indigo-500/20 text-white"
                        : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                    }`}
                  >
                    <div
                      title="Профиль"
                      onClick={(e) => {
                        e.stopPropagation();
                        openPopout(p.id);
                      }}
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 relative overflow-hidden cursor-pointer hover:ring-2 hover:ring-indigo-400 ${
                        inCallWithMe ? "ring-2 ring-emerald-400" : ""
                      }`}
                      style={{ background: p.avatar_color }}
                    >
                      {p.avatar_url ? (
                        <img src={p.avatar_url} alt="" className="w-full h-full object-cover" />
                      ) : (
                        p.display_name[0]?.toUpperCase()
                      )}
                      <span
                        className={`w-2.5 h-2.5 rounded-full absolute -right-0.5 -bottom-0.5 border-2 border-[#16171d] ${
                          STATUS_DOT[p.status] ?? "bg-emerald-400"
                        }`}
                      />
                    </div>
                    <span className="truncate flex-1 min-w-0">
                      <span className="block truncate">{p.display_name}</span>
                      {inCallWithMe ? (
                        <span className="block text-[10px] text-emerald-400 truncate">
                          в звонке с вами
                        </span>
                      ) : inServerVoice ? (
                        <span className="block text-[10px] text-zinc-500 truncate">
                          🎧 в голосовом
                          {vp?.channelName ? ` «${vp.channelName}»` : ""}
                        </span>
                      ) : p.custom_status ? (
                        <span className="block text-[10px] text-zinc-500 truncate">
                          {p.custom_status}
                        </span>
                      ) : null}
                    </span>
                    {inCallWithMe && (
                      <span
                        title="Собеседник в звонке с вами"
                        className="text-emerald-400 text-sm shrink-0"
                      >
                        📞
                      </span>
                    )}
                    {(unreadDms[p.id] ?? 0) > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                        {unreadDms[p.id] > 9 ? "9+" : unreadDms[p.id]}
                      </span>
                    )}
                  </button>
                  );
                })}
            </div>
          ) : (
            <>
              {activeServer?.banner_url && (
                <div className="relative h-24 rounded-xl overflow-hidden mb-3 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeServer.banner_url}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-6 text-xs font-bold text-white truncate">
                    {activeServer.name}
                  </div>
                </div>
              )}
              {activeServer?.welcome_text && (
                <div className="mb-3 rounded-xl bg-indigo-500/10 border border-indigo-400/20 px-3 py-2 text-[11px] leading-relaxed text-indigo-100 whitespace-pre-wrap">
                  👋 {activeServer.welcome_text}
                </div>
              )}
              {textChannels.length > 0 &&
                groupByCategory(textChannels).map((g) => (
                  <div key={`tg-${g.category || "default"}`} className="mb-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-2 mb-1.5">
                      {g.category || "Текстовые каналы"}
                    </div>
                    {g.items.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setActiveChannelId(c.id);
                          setViewVoiceStage(false);
                          setMobileMenu(false);
                        }}
                        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm text-left mb-0.5 transition ${
                          c.id === activeChannelId
                            ? "bg-white/10 text-white font-medium"
                            : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                        }`}
                      >
                        <span className="opacity-60">#</span>
                        <span className="truncate flex-1">{c.name}</span>
                        {(c.slowmode ?? 0) > 0 && (
                          <span
                            className="text-[10px] text-zinc-500 shrink-0"
                            title={`Slowmode: ${c.slowmode} сек.`}
                          >
                            ⏱{c.slowmode}
                          </span>
                        )}
                        {(unreadChannels[c.id] ?? 0) > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {unreadChannels[c.id] > 9
                              ? "9+"
                              : unreadChannels[c.id]}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                ))}

              {voiceChannels.length > 0 &&
                groupByCategory(voiceChannels).map((g) => (
                  <div key={`vg-${g.category || "default"}`} className="mb-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-2 mb-1.5">
                      {g.category || "Голосовые каналы"}
                    </div>
                    {g.items.map((c) => {
                    const isJoined = activeVoiceChannel?.id === c.id;
                    const occupantsMap = new Map<
                      string,
                      {
                        userId: string;
                        name: string;
                        speaking: boolean;
                        muted: boolean;
                        screen: boolean;
                        hand: boolean;
                      }
                    >();
                    Object.values(voicePresence).forEach((v) => {
                      if (
                        v.channelId === c.id &&
                        v.serverId === activeServerId
                      ) {
                        occupantsMap.set(v.userId, {
                          userId: v.userId,
                          name: v.name,
                          speaking: v.speaking,
                          muted: v.muted,
                          screen: v.screen,
                          hand: v.hand,
                        });
                      }
                    });
                    if (isJoined) {
                      voiceMembers.forEach((vm) => {
                        const ex = occupantsMap.get(vm.identity);
                        occupantsMap.set(vm.identity, {
                          userId: vm.identity,
                          name: vm.name,
                          speaking: ex
                            ? ex.speaking || vm.isSpeaking
                            : vm.isSpeaking,
                          muted: vm.isMuted ?? ex?.muted ?? false,
                          screen: ex?.screen ?? false,
                          hand: ex?.hand ?? false,
                        });
                      });
                    }
                    const occupants = [...occupantsMap.values()];
                    return (
                      <div key={c.id} className="mb-1">
                        <button
                          onClick={() => {
                            if (isJoined) {
                              setViewVoiceStage(true);
                            } else {
                              if (dmCallUserId) void endDmCall();
                              sounds.joinVoice();
                              setVoiceDeafened(false);
                              setVoiceMuted(false);
                              setActiveVoiceChannel(c);
                              setViewVoiceStage(true);
                            }
                            setMobileMenu(false);
                          }}
                          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm text-left transition ${
                            isJoined
                              ? "bg-white/[0.08] text-emerald-400 font-medium"
                              : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                          }`}
                        >
                          <span>🔊</span>
                          <span className="truncate">{c.name}</span>
                        </button>
                        {occupants.length > 0 && (
                          <div className="mt-1 ml-6 space-y-1">
                            {occupants.map((o) => {
                              const prof = getProfile(o.userId);
                              const speaking = o.speaking;
                              return (
                                <div
                                  key={o.userId}
                                  onClick={() => openPopout(o.userId)}
                                  className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-white/[0.04] cursor-pointer"
                                >
                                  <div
                                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0 overflow-hidden ${
                                      speaking
                                        ? "ring-2 ring-emerald-400"
                                        : ""
                                    }`}
                                    style={{
                                      background: prof?.avatar_color ?? "#6366f1",
                                    }}
                                  >
                                    {prof?.avatar_url ? (
                                      <img src={prof.avatar_url} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                      (o.name || prof?.display_name || "?")[0].toUpperCase()
                                    )}
                                  </div>
                                  <span
                                    className={`text-xs truncate ${
                                      speaking
                                        ? "text-white font-medium"
                                        : "text-zinc-400"
                                    }`}
                                  >
                                    {prof?.display_name ?? o.name}
                                  </span>
                                  {o.muted && (
                                    <span
                                      title="Микрофон выключён"
                                      className="text-[10px] shrink-0"
                                    >
                                      🔇
                                    </span>
                                  )}
                                  {o.screen && (
                                    <span
                                      title="Показывает экран"
                                      className="text-[10px] shrink-0"
                                    >
                                      🖥
                                    </span>
                                  )}
                                  {o.hand && (
                                    <span
                                      title="Поднятая рука"
                                      className="text-[11px] shrink-0"
                                    >
                                      ✋
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                    })}
                  </div>
                ))}
            </>
          )}
        </div>

        {activeVoiceChannel && (
          <div className="shrink-0 bg-[#121318] border-t border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2">
            <button
              onClick={() => setViewVoiceStage(true)}
              className="min-w-0 text-left"
            >
              <div className="text-emerald-400 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap">
                <span>●</span>
                <span>Голосовая связь подключена</span>
              </div>
              <div className="text-[11px] text-zinc-400 truncate">
                {activeVoiceChannel.name}
              </div>
            </button>
            <button
              onClick={() => {
                sounds.leaveVoice();
                setActiveVoiceChannel(null);
                setVoiceMembers([]);
                setVoiceDeafened(false);
                setVoiceMuted(false);
                setViewVoiceStage(false);
              }}
              title="Отключиться"
              className="w-8 h-8 rounded-lg flex items-center justify-center bg-rose-500/15 hover:bg-rose-500/30 text-rose-400 shrink-0"
            >
              📞
            </button>
          </div>
        )}

        {/* User panel */}
        <div className={`h-14 shrink-0 ${dark ? "bg-[#0d0e12]" : "bg-zinc-200"} px-2.5 flex items-center justify-between border-t ${borderCol}`}>
          <button
            onClick={openProfile}
            className="flex items-center gap-2 min-w-0 hover:bg-white/[0.06] p-1.5 rounded-lg transition"
          >
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0 relative overflow-hidden"
              style={{ background: me?.avatar_color ?? "#6366f1" }}
            >
              {me?.avatar_url ? (
                <img src={me.avatar_url} alt="" className="w-full h-full object-cover" />
              ) : (
                (me?.display_name ?? "U")[0].toUpperCase()
              )}
              <span
                title="Сменить статус"
                onClick={(e) => {
                  e.stopPropagation();
                  setQuickCustomStatus(me?.custom_status ?? "");
                  setShowStatusMenu((v) => !v);
                }}
                className={`w-2.5 h-2.5 rounded-full absolute -right-0.5 -bottom-0.5 border-2 border-[#0d0e12] cursor-pointer hover:scale-125 transition ${
                  STATUS_DOT[me?.status ?? "online"]
                }`}
              />
            </div>
            <div className="min-w-0 text-left">
              <div className="text-xs font-semibold truncate">{me?.display_name ?? "User"}</div>
              <div className="text-[10px] text-zinc-400 truncate">
                {me?.custom_status || "В сети"}
              </div>
            </div>
          </button>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={() => {
                const next = !voiceMuted;
                setVoiceMuted(next);
                if (next) {
                  sounds.mute();
                } else {
                  sounds.unmute();
                  // Включение микрофона при дефене = undeafen
                  if (voiceDeafened) setVoiceDeafened(false);
                }
              }}
              title={voiceMuted ? "Включить микрофон" : "Выключить микрофон"}
              className={`text-sm p-1.5 rounded-lg transition active:scale-90 ${
                voiceMuted
                  ? "bg-rose-500/20 text-rose-400 hover:bg-rose-500/30"
                  : "hover:bg-white/[0.06] text-zinc-300"
              }`}
            >
              {voiceMuted ? "🔇" : "🎤"}
            </button>
            <button
              onClick={() => {
                const next = !voiceDeafened;
                setVoiceDeafened(next);
                if (next) {
                  setVoiceMuted(true);
                  sounds.deafen();
                } else {
                  setVoiceMuted(false);
                  sounds.undeafen();
                }
              }}
              title={voiceDeafened ? "Включить звук" : "Выключить звук"}
              className={`text-sm p-1.5 rounded-lg transition active:scale-90 ${
                voiceDeafened
                  ? "bg-rose-500/20 text-rose-400 hover:bg-rose-500/30"
                  : "hover:bg-white/[0.06] text-zinc-300"
              }`}
            >
              {voiceDeafened ? "🔕" : "🎧"}
            </button>
            <button
              onClick={async () => {
                if (typeof Notification === "undefined") return;
                const perm = await Notification.requestPermission();
                setNotifPerm(perm);
                if ("serviceWorker" in navigator) {
                  navigator.serviceWorker.register("/sw.js").catch(() => {});
                }
                if (perm === "granted") {
                  notify("Уведомления включены 🔔 Звонки и сообщения прилетят, даже если вкладка в фоне", "ok");
                  notifyBrowser("Cordly", "Уведомления работают");
                } else if (perm === "denied") {
                  notify("Браузер запретил уведомления — разреши их в настройках сайта (замок в адресной строке)");
                }
              }}
              title={
                notifPerm === "granted"
                  ? "Уведомления включены"
                  : "Включить уведомления о звонках и сообщениях"
              }
              className={`text-sm p-1.5 rounded-lg transition active:scale-90 ${
                notifPerm === "granted"
                  ? "text-amber-300 hover:bg-white/[0.06]"
                  : "hover:bg-white/[0.06] text-zinc-300"
              }`}
            >
              {notifPerm === "granted" ? "🔔" : "🔕"}
            </button>
            <button
              onClick={openProfile}
              title="Настройки"
              className="text-sm p-1.5 rounded-lg hover:bg-white/[0.06] text-zinc-300 transition active:scale-90"
            >
              ⚙️
            </button>
          </div>
        </div>
      </aside>

      {/* Main chat */}
      <main className="flex-1 flex flex-col min-w-0">
        <header className={`h-13 py-2.5 shrink-0 px-4 flex items-center gap-2 border-b ${borderCol} ${dark ? "bg-[#111216]/90 backdrop-blur" : "bg-white"}`}>
          <button
            className="md:hidden text-lg mr-1"
            onClick={() => setMobileMenu((v) => !v)}
          >
            ☰
          </button>
          <span className="text-zinc-500">{mode === "dm" ? "💬" : "#"}</span>
          <span
            onClick={() => {
              if (mode === "dm" && activeDmUserId) openPopout(activeDmUserId);
            }}
            title={mode === "dm" && activeDmUserId ? "Открыть профиль" : undefined}
            className={`font-bold text-sm truncate ${
              mode === "dm" && activeDmUserId
                ? "cursor-pointer hover:text-indigo-300"
                : ""
            }`}
          >
            {mode === "dm"
              ? viewSaved
                ? "Сохранённые сообщения"
                : activeDmUser?.display_name ?? "Выберите собеседника"
              : activeChannel?.name ?? "Создайте сервер"}
          </span>
          {othersInDmCall.length > 0 && (
            <span className="flex items-center gap-1.5 shrink-0">
              <span className="flex -space-x-1.5">
                {othersInDmCall.slice(0, 3).map((v) => {
                  const prof = getProfile(v.userId);
                  return (
                    <span
                      key={v.userId}
                      title={prof?.display_name ?? v.name}
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white overflow-hidden border-2 border-[#16171d] ${
                        v.speaking ? "ring-2 ring-emerald-400" : ""
                      }`}
                      style={{ background: prof?.avatar_color ?? "#6366f1" }}
                    >
                      {prof?.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={prof.avatar_url}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        (prof?.display_name ?? v.name ?? "?")[0]?.toUpperCase()
                      )}
                    </span>
                  );
                })}
              </span>
              <span className="text-[11px] font-semibold text-emerald-400 hidden sm:block">
                В звонке
              </span>
              {!dmCallRoom && (
                <button
                  onClick={() =>
                    void startDmCall(false, activeDmUserId ?? undefined)
                  }
                  className="px-2 py-0.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white text-[11px] font-semibold transition active:scale-95"
                >
                  Зайти
                </button>
              )}
            </span>
          )}
          <div className="flex-1" />
          {mode === "dm" && activeDmUserId && (
            <>
              <button
                onClick={() => void startDmCall(false)}
                title="Аудиовызов"
                className={`px-2 py-1 rounded-lg text-sm transition active:scale-90 ${
                  !!dmCallRoom && (dmCallUserId === activeDmUserId || dmCallRoom.startsWith("grp-"))
                    ? "bg-emerald-500/25 text-emerald-300"
                    : "hover:bg-white/[0.06] text-zinc-300"
                }`}
              >
                📞
              </button>
              <button
                onClick={() => void startDmCall(true)}
                title="Видеовызов"
                className={`px-2 py-1 rounded-lg text-sm transition active:scale-90 ${
                  !!dmCallRoom && (dmCallUserId === activeDmUserId || dmCallRoom.startsWith("grp-"))
                    ? "bg-emerald-500/25 text-emerald-300"
                    : "hover:bg-white/[0.06] text-zinc-300"
                }`}
              >
                🎥
              </button>
            </>
          )}
          {hdrNotifKey && (
            <button
              onClick={() => cycleNotifLevel(hdrNotifKey)}
              title={
                hdrNotifLevel === "all"
                  ? "Уведомления: все сообщения (клик — только упоминания)"
                  : hdrNotifLevel === "mentions"
                  ? "Уведомления: только упоминания (клик — выкл)"
                  : "Уведомления: выкл (клик — все)"
              }
              className={`px-2 py-1 rounded-lg text-sm transition active:scale-90 ${
                hdrNotifLevel === "none"
                  ? "text-rose-400 hover:bg-rose-500/15"
                  : hdrNotifLevel === "mentions"
                  ? "text-amber-300 hover:bg-amber-500/15"
                  : "text-zinc-300 hover:bg-white/[0.06]"
              }`}
            >
              {hdrNotifLevel === "all" ? "🔔" : hdrNotifLevel === "mentions" ? "💬" : "🔕"}
            </button>
          )}
          {mode === "server" && (
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск…"
              className={`hidden sm:block w-36 focus:w-48 transition-all px-3 py-1 rounded-lg text-xs outline-none border ${
                dark ? "bg-white/[0.05] border-white/[0.06]" : "bg-zinc-100 border-zinc-200"
              }`}
            />
          )}
          <button
            onClick={() => setShowMembers((v) => !v)}
            className="px-2 py-1 rounded-lg hover:bg-white/[0.06] text-sm"
          >
            👥
          </button>
        </header>

        {/* DM / групповой звонок: тот же VoiceConnection живёт здесь и при сворачивании в мини-плеер */}
        {dmCallRoom && me && (
          <div
            className={
              dmCallMinimized
                ? "fixed bottom-4 right-4 z-[85] w-[340px] max-w-[92vw] h-[240px] flex flex-col overflow-hidden rounded-2xl border border-white/15 shadow-2xl shadow-black/60"
                : "h-[340px] md:h-[370px] shrink-0 flex flex-col overflow-hidden border-b border-white/[0.06]"
            }
          >
            <VoiceConnection
              roomName={dmCallRoom}
              displayName={me.display_name}
              userId={me.id}
              onLeave={() => void endDmCall()}
            >
              <VoiceStage
                channelTitle={dmCallTitle || "Личный звонок"}
                roomName={dmCallRoom}
                dmCall
                mini={dmCallMinimized}
                onToggleMinimize={() => setDmCallMinimized((v) => !v)}
                onFirstRemoteConnected={handleFirstRemoteConnected}
                onSelfSpeaking={setVoiceSpeakingSelf}
                onSelfScreen={setVoiceScreenSelf}
                handRaised={voiceHandRaised}
                onToggleHand={() => setVoiceHandRaised((v) => !v)}
                handByUser={handByUser}
                autoCamera={dmCallWithVideo}
                deafened={voiceDeafened}
                setDeafened={setVoiceDeafened}
                micMuted={voiceMuted}
                setMicMuted={setVoiceMuted}
                avatarMap={Object.fromEntries(
                  profiles.map((p) => [p.id, p.avatar_url])
                )}
                onOpenDm={(uid) => {
                  setMode("dm");
                  setViewSaved(false);
                  setActiveDmUserId(uid);
                  setDmCallMinimized(false);
                }}
                onRemoveFriend={(uid) => {
                  const rel = friendshipWith(uid);
                  if (rel) void removeFriendship(rel.id);
                }}
                isFriend={(uid) => friendIds.has(uid)}
                onLeave={() => void endDmCall()}
              />
            </VoiceConnection>
          </div>
        )}

        <div className="flex-1 flex min-h-0">
          {activeVoiceChannel && me && (
            <div className={viewVoiceStage ? "flex-1 flex min-w-0" : "hidden"}>
              <VoiceConnection
                roomName={activeVoiceChannel.id}
                displayName={me.display_name}
                userId={me.id}
                onLeave={() => {
                  setActiveVoiceChannel(null);
                  setVoiceMembers([]);
                  setVoiceDeafened(false);
                  setVoiceMuted(false);
                  setViewVoiceStage(false);
                }}
              >
                <VoiceStage
                  channelTitle={activeVoiceChannel.name}
                  roomName={activeVoiceChannel.id}
                  deafened={voiceDeafened}
                  setDeafened={setVoiceDeafened}
                  micMuted={voiceMuted}
                  setMicMuted={setVoiceMuted}
                  onMembersChange={setVoiceMembers}
                  onSelfSpeaking={setVoiceSpeakingSelf}
                  onSelfScreen={setVoiceScreenSelf}
                  handRaised={voiceHandRaised}
                  onToggleHand={() => setVoiceHandRaised((v) => !v)}
                  handByUser={handByUser}
                  avatarMap={Object.fromEntries(
                    profiles.map((p) => [p.id, p.avatar_url])
                  )}
                  onOpenDm={(uid) => {
                    setMode("dm");
                    setActiveDmUserId(uid);
                  }}
                  onStartDmCall={(uid) => void startDmCall(false, uid)}
                  onRemoveFriend={(uid) => {
                    const rel = friendshipWith(uid);
                    if (rel) void removeFriendship(rel.id);
                  }}
                  onInviteToServer={(uid) => void addFriendToServer(uid)}
                  isFriend={(uid) => friendIds.has(uid)}
                  onLeave={() => {
                    sounds.leaveVoice();
                    setActiveVoiceChannel(null);
                    setVoiceMembers([]);
                    setVoiceDeafened(false);
                    setVoiceMuted(false);
                    setViewVoiceStage(false);
                  }}
                />
              </VoiceConnection>
            </div>
          )}

          <section
            className={`${viewVoiceStage && activeVoiceChannel ? "hidden" : "flex"} flex-1 flex-col min-w-0 min-h-0 relative`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file && (file.type.startsWith("image/") || file.type.startsWith("video/"))) {
                void sendImageFile(file);
              }
            }}
          >
            {mode === "dm" && viewSaved ? (
              <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-5">
                <h3 className="font-bold text-base mb-1">🔖 Сохранённое</h3>
                <p className="text-xs text-zinc-500 mb-4">
                  Твоя личная коллекция. Клик по записи перенесёт к исходному сообщению.
                </p>
                {savedItems.length === 0 ? (
                  <div className="text-sm text-zinc-500 py-8 text-center leading-relaxed">
                    Пока пусто. Наведи курсор на сообщение и нажми 🔖 — оно
                    появится здесь.
                  </div>
                ) : (
                  <div className="space-y-2 max-w-2xl">
                    {savedItems.map((item) => (
                      <div
                        key={item.id}
                        className="group flex items-start gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                      >
                        <button
                          onClick={() => {
                            setViewSaved(false);
                            if (item.channel_id) {
                              const meta = allChannelMeta.find(
                                (c) => c.id === item.channel_id
                              );
                              if (meta) {
                                setMode("server");
                                setActiveServerId(meta.server_id);
                                setActiveChannelId(item.channel_id);
                                setViewVoiceStage(false);
                              }
                            } else if (item.dm_user_id) {
                              setMode("dm");
                              setActiveDmUserId(item.dm_user_id);
                            }
                          }}
                          className="flex-1 min-w-0 text-left"
                        >
                          <div className="text-xs font-semibold text-indigo-300 truncate">
                            {item.author_name}
                          </div>
                          <div className="text-sm text-zinc-200 truncate">
                            {item.content || "📷 изображение"}
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {item.channel_id ? "# канал сервера" : "личное сообщение"} ·{" "}
                            {formatTime(item.created_at)}
                          </div>
                        </button>
                        <button
                          title="Убрать из сохранённого"
                          onClick={async () => {
                            setSavedItems((prev) =>
                              prev.filter((x) => x.id !== item.id)
                            );
                            await supabase
                              .from("saved_items")
                              .delete()
                              .eq("id", item.id);
                          }}
                          className="text-zinc-500 hover:text-rose-400 shrink-0 px-1"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : mode === "dm" && !activeDmUserId ? (
              <div className="flex-1 flex flex-col min-h-0">
                <div className={`px-5 py-3 border-b ${borderCol} flex items-center gap-3 flex-wrap`}>
                  <span className="font-bold text-sm">👥 Друзья</span>
                  <div className="h-5 w-px bg-white/10" />
                  <button
                    onClick={() => setFriendsTab("online")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                      friendsTab === "online" ? "bg-white/15 text-white" : "text-zinc-400 hover:bg-white/[0.06]"
                    }`}
                  >
                    В сети
                  </button>
                  <button
                    onClick={() => setFriendsTab("all")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                      friendsTab === "all" ? "bg-white/15 text-white" : "text-zinc-400 hover:bg-white/[0.06]"
                    }`}
                  >
                    Все
                  </button>
                  <button
                    onClick={() => setFriendsTab("pending")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                      friendsTab === "pending" ? "bg-white/15 text-white" : "text-zinc-400 hover:bg-white/[0.06]"
                    }`}
                  >
                    Ожидание{incomingRequests.length > 0 ? ` (${incomingRequests.length})` : ""}
                  </button>
                  <button
                    onClick={() => setFriendsTab("add")}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                      friendsTab === "add"
                        ? "bg-emerald-500/20 text-emerald-400"
                        : "bg-indigo-500 hover:bg-indigo-400 text-white"
                    }`}
                  >
                    Добавить в друзья
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5">
                  {friendsTab === "add" ? (
                    <div className="max-w-lg">
                      <h3 className="text-base font-bold uppercase mb-1">Добавить в друзья</h3>
                      <p className="text-xs text-zinc-400 mb-4">
                        Введите имя или username. Человек получит заявку во вкладку
                        «Ожидание» и сам решит, принять её или нет. Автоматически
                        друзья не добавляются.
                      </p>
                      <input
                        value={friendSearch}
                        onChange={(e) => setFriendSearch(e.target.value)}
                        placeholder="Имя пользователя или username…"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none focus:border-indigo-500"
                      />
                      {friendSearch.trim() ? (
                        (() => {
                          const q = friendSearch.trim().toLowerCase();
                          const matches = profiles
                            .filter(
                              (p) =>
                                p.id !== myUserId &&
                                (p.display_name.toLowerCase().includes(q) ||
                                  p.username.toLowerCase().includes(q))
                            )
                            .slice(0, 10);
                          if (matches.length === 0) {
                            return (
                              <div className="mt-4 text-sm text-zinc-500">
                                Пользователи не найдены. Проверь написание имени.
                              </div>
                            );
                          }
                          return (
                            <div className="mt-4 space-y-2">
                              {matches.map((p) => {
                                const rel = friendshipWith(p.id);
                                return (
                                  <div
                                    key={p.id}
                                    className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div
                                        className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 overflow-hidden"
                                        style={{ background: p.avatar_color }}
                                      >
                                        {p.avatar_url ? (
                                          <img src={p.avatar_url} alt="" className="w-full h-full object-cover" />
                                        ) : (
                                          p.display_name[0]?.toUpperCase()
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <div
                                className="font-semibold text-sm truncate cursor-pointer hover:underline"
                                title="Открыть профиль"
                                onClick={() => openPopout(p.id)}
                              >
                                {p.display_name}
                              </div>
                                        <div className="text-xs text-zinc-500 truncate">@{p.username}</div>
                                      </div>
                                    </div>
                                    {rel?.status === "accepted" ? (
                                      <span className="text-xs font-semibold text-emerald-400 shrink-0">✓ В друзьях</span>
                                    ) : rel ? (
                                      rel.requester_id === myUserId ? (
                                        <button
                                          onClick={() => removeFriendship(rel.id)}
                                          title="Отменить заявку"
                                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.07] hover:bg-rose-500/20 hover:text-rose-300 text-zinc-300 shrink-0 transition"
                                        >
                                          Заявка отправлена
                                        </button>
                                      ) : (
                                        <button
                                          onClick={() => respondFriendRequest(rel.id, true)}
                                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-white shrink-0"
                                        >
                                          Принять заявку
                                        </button>
                                      )
                                    ) : (
                                      <button
                                        onClick={() => sendFriendRequest(p.id)}
                                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white shrink-0"
                                      >
                                        Добавить в друзья
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()
                      ) : (
                        <div className="mt-4 text-sm text-zinc-500">
                          Начни вводить имя — здесь появятся найденные пользователи.
                        </div>
                      )}
                    </div>
                  ) : friendsTab === "pending" ? (
                    <div className="max-w-lg space-y-6">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                          Входящие — {incomingRequests.length}
                        </div>
                        {incomingRequests.length === 0 ? (
                          <div className="text-sm text-zinc-500 py-4 text-center">
                            Входящих запросов в друзья пока нет.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {incomingRequests.map((f) => {
                              const p = getProfile(f.requester_id);
                              if (!p) return null;
                              return (
                                <div
                                  key={f.id}
                                  className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 overflow-hidden"
                                      style={{ background: p.avatar_color }}
                                    >
                                      {p.avatar_url ? (
                                        <img src={p.avatar_url} alt="" className="w-full h-full object-cover" />
                                      ) : (
                                        p.display_name[0]?.toUpperCase()
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-semibold text-sm truncate">{p.display_name}</div>
                                      <div className="text-xs text-zinc-500 truncate">хочет добавиться в друзья</div>
                                    </div>
                                  </div>
                                  <div className="flex gap-1.5 shrink-0">
                                    <button
                                      onClick={() => respondFriendRequest(f.id, true)}
                                      title="Принять"
                                      className="w-8 h-8 rounded-lg bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-white font-bold transition"
                                    >
                                      ✓
                                    </button>
                                    <button
                                      onClick={() => respondFriendRequest(f.id, false)}
                                      title="Отклонить"
                                      className="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white font-bold transition"
                                    >
                                      ✕
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                          Исходящие — {outgoingRequests.length}
                        </div>
                        {outgoingRequests.length === 0 ? (
                          <div className="text-sm text-zinc-500 py-4 text-center">
                            Ты ещё никому не отправлял заявки.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {outgoingRequests.map((f) => {
                              const p = getProfile(f.addressee_id);
                              if (!p) return null;
                              return (
                                <div
                                  key={f.id}
                                  className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 overflow-hidden"
                                      style={{ background: p.avatar_color }}
                                    >
                                      {p.avatar_url ? (
                                        <img src={p.avatar_url} alt="" className="w-full h-full object-cover" />
                                      ) : (
                                        p.display_name[0]?.toUpperCase()
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-semibold text-sm truncate">{p.display_name}</div>
                                      <div className="text-xs text-zinc-500 truncate">ждёт ответа…</div>
                                    </div>
                                  </div>
                                  <button
                                    onClick={() => removeFriendship(f.id)}
                                    title="Отменить заявку"
                                    className="w-8 h-8 rounded-lg bg-white/[0.07] hover:bg-rose-500/20 hover:text-rose-300 text-zinc-300 font-bold shrink-0 transition"
                                  >
                                    ✕
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                  <input
                    value={friendSearch}
                    onChange={(e) => setFriendSearch(e.target.value)}
                    placeholder="Поиск"
                    className="w-full px-3.5 py-2 rounded-xl bg-black/30 border border-white/10 text-sm outline-none focus:border-indigo-500 mb-4"
                  />

                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                    {friendsTab === "online" ? "В сети" : "Все"} —{" "}
                    {
                      profiles.filter((p) => {
                        if (p.id === session.user.id || !friendIds.has(p.id) || blockedIds.includes(p.id)) return false;
                        if (friendsTab === "online" && p.status === "invisible") return false;
                        return p.display_name.toLowerCase().includes(friendSearch.toLowerCase());
                      }).length
                    }
                  </div>

                  <div className="divide-y divide-white/[0.06]">
                    {profiles
                      .filter((p) => {
                        if (p.id === session.user.id || !friendIds.has(p.id) || blockedIds.includes(p.id)) return false;
                        if (friendsTab === "online" && p.status === "invisible") return false;
                        return p.display_name.toLowerCase().includes(friendSearch.toLowerCase());
                      })
                      .map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between py-2.5 px-2 rounded-xl hover:bg-white/[0.04] transition"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              title="Открыть профиль"
                              onClick={() => openPopout(p.id)}
                              className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 relative overflow-hidden cursor-pointer hover:ring-2 hover:ring-indigo-400 transition"
                              style={{ background: p.avatar_color }}
                            >
                              {p.avatar_url ? (
                                <img src={p.avatar_url} alt="" className="w-full h-full object-cover" />
                              ) : (
                                p.display_name[0]?.toUpperCase()
                              )}
                              <span
                                className={`w-3 h-3 rounded-full absolute -right-0.5 -bottom-0.5 border-2 border-[#111216] ${
                                  STATUS_DOT[p.status] ?? "bg-emerald-400"
                                }`}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-sm truncate">{p.display_name}</div>
                              <div className="text-xs text-zinc-400 truncate">
                                {p.custom_status || (p.status === "dnd" ? "Не беспокоить" : p.status === "idle" ? "Неактивен" : "В сети")}
                              </div>
                            </div>
                          </div>
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              onClick={() => {
                                setViewSaved(false);
                                setActiveDmUserId(p.id);
                              }}
                              title="Написать сообщение"
                              className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-indigo-500 text-zinc-300 hover:text-white flex items-center justify-center transition"
                            >
                              💬
                            </button>
                            <button
                              onClick={() => {
                                const rel = friendshipWith(p.id);
                                if (rel) removeFriendship(rel.id);
                              }}
                              title="Удалить из друзей"
                              className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-rose-500/25 text-zinc-400 hover:text-rose-300 flex items-center justify-center transition"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                  {profiles.filter(
                    (p) =>
                      p.id !== session.user.id &&
                      friendIds.has(p.id) &&
                      !blockedIds.includes(p.id) &&
                      !(friendsTab === "online" && p.status === "invisible")
                  ).length === 0 && (
                    <div className="text-sm text-zinc-500 py-8 text-center leading-relaxed">
                      {friendIds.size === 0 ? (
                        <>
                          У тебя пока нет друзей — это нормально: друзья больше не
                          появляются автоматически.
                          <br />
                          Нажми «Добавить в друзья», найди человека по имени и отправь заявку.
                        </>
                      ) : (
                        "Никто из друзей сейчас не в сети."
                      )}
                    </div>
                  )}
                    </>
                  )}
                </div>
              </div>
            ) : (
            <>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {mode === "dm" && activeDmUser && (
                <div className="pt-5 pb-5 px-2 border-b border-white/[0.06] mb-3">
                  <div
                    className="w-20 h-20 rounded-full flex items-center justify-center text-3xl font-bold text-white shrink-0 relative overflow-hidden"
                    style={{ background: activeDmUser.avatar_color }}
                  >
                    {activeDmUser.avatar_url ? (
                      <img src={activeDmUser.avatar_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      activeDmUser.display_name[0]?.toUpperCase()
                    )}
                    <span
                      className={`w-5 h-5 rounded-full absolute right-0 bottom-0 border-4 border-[#111216] ${
                        STATUS_DOT[activeDmUser.status] ?? "bg-emerald-400"
                      }`}
                    />
                  </div>
                  <div className="text-[32px] leading-tight font-extrabold mt-3">
                    {activeDmUser.display_name}
                  </div>
                  <div className="text-[15px] text-zinc-300">
                    @{activeDmUser.username}
                  </div>
                  <div className="text-xs text-zinc-500 mt-1">
                    В Cordly с {formatDate(activeDmUser.created_at)}
                  </div>
                  <p className="text-sm text-zinc-300 mt-3">
                    Это начало истории ваших личных сообщений с{" "}
                    <span className="font-semibold text-white">
                      {activeDmUser.display_name}
                    </span>
                    .
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    {sharedServers.length > 0 && (
                      <button
                        onClick={() => {
                          setMode("server");
                          setActiveServerId(sharedServers[0].id);
                          setViewVoiceStage(false);
                        }}
                        title={sharedServers.map((s) => s.name).join(", ")}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs font-semibold transition flex items-center gap-2"
                      >
                        <span className="flex -space-x-1.5">
                          {sharedServers.slice(0, 4).map((s) => (
                            <span
                              key={s.id}
                              title={s.name}
                              className="w-5 h-5 rounded-full bg-indigo-500/90 border-2 border-[#111216] flex items-center justify-center text-[8px] font-bold text-white"
                            >
                              {(s.short || s.name)[0]?.toUpperCase()}
                            </span>
                          ))}
                        </span>
                        {sharedServers.length} {pluralServers(sharedServers.length)}
                      </button>
                    )}
                    {friendshipWith(activeDmUser.id) && (
                      <button
                        onClick={() => {
                          const rel = friendshipWith(activeDmUser.id);
                          if (rel) void removeFriendship(rel.id);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-rose-500/20 hover:text-rose-300 text-xs font-semibold transition"
                      >
                        Удалить из друзей
                      </button>
                    )}
                    <button
                      onClick={() => void toggleBlockUser(activeDmUser.id)}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-rose-500/20 hover:text-rose-300 text-xs font-semibold transition"
                    >
                      {blockedIds.includes(activeDmUser.id)
                        ? "Разблокировать"
                        : "Заблокировать"}
                    </button>
                    <button
                      onClick={() => void startDmCall(false)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500 text-indigo-200 hover:text-white text-xs font-semibold transition"
                    >
                      📞 Позвонить
                    </button>
                  </div>
                </div>
              )}
              {mode === "dm" ? (
                dms.length === 0 ? (
                  <div className="px-2 pt-2 pb-4 flex flex-col items-start gap-2">
                    {activeDmUser && !activeDmBlocked && (
                      <button
                        onClick={() => void waveDmUser()}
                        className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold transition active:scale-95 shadow-lg shadow-indigo-500/25"
                      >
                        👋 Помахать пользователю
                      </button>
                    )}
                    <span className="text-xs text-zinc-500">
                      Или просто напишите первое сообщение
                      {activeDmUser ? ` — ${activeDmUser.display_name}` : ""}.
                    </span>
                  </div>
                ) : (
                  dms
                    .filter((m) => !blockedIds.includes(m.sender_id))
                    .map((m, idx, arr) => {
                    const author = getProfile(m.sender_id);
                    const showDmDate =
                      idx === 0 ||
                      !sameDay(arr[idx - 1].created_at, m.created_at);
                    const reactEntries = Object.entries(m.reactions ?? {}).filter(
                      ([, arr]) => arr.length > 0
                    );
                    return (
                      <div key={m.id}>
                      {showDmDate && (
                        <div className="flex items-center gap-3 px-2 pt-4 pb-1 select-none">
                          <div className="h-px flex-1 bg-white/[0.08]" />
                          <span className="text-[11px] font-semibold text-zinc-400">
                            {formatDate(m.created_at)}
                          </span>
                          <div className="h-px flex-1 bg-white/[0.08]" />
                        </div>
                      )}
                      <div className="group flex gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.04] relative">
                        <div
                          title="Открыть профиль"
                          onClick={() => openPopout(m.sender_id)}
                          className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm text-white shrink-0 mt-0.5 overflow-hidden cursor-pointer hover:ring-2 hover:ring-indigo-400 transition"
                          style={{ background: author?.avatar_color ?? "#6366f1" }}
                        >
                          {author?.avatar_url ? (
                            <img src={author.avatar_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            (author?.display_name ?? "?")[0].toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="font-semibold text-sm" style={{ color: author?.avatar_color }}>
                              {author?.display_name ?? "Пользователь"}
                            </span>
                            <span className="text-[11px] text-zinc-500">{formatTime(m.created_at)}</span>
                            {m.pinned && (
                              <span className="text-[10px] text-amber-300" title="Закреплённое сообщение">📌</span>
                            )}
                          </div>
                          {m.content && !m.poll && (
                            <div
                              className="text-sm break-words whitespace-pre-wrap"
                              dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content, myDisplayName) }}
                            />
                          )}
                          {m.poll && renderPollCard("dm", m)}
                          {m.content && extractFirstUrl(m.content) && (
                            <LinkPreview url={extractFirstUrl(m.content) as string} />
                          )}
                          {m.image_url &&
                            (/\.(mp4|webm|mov)(\?.*)?$/i.test(m.image_url) ? (
                              <video
                                src={m.image_url}
                                controls
                                className="mt-2 max-w-xs max-h-64 rounded-xl border border-white/10 bg-black"
                              />
                            ) : (
                              <a href={m.image_url} target="_blank" rel="noreferrer">
                                <img src={m.image_url} alt="" className="mt-2 max-w-xs max-h-64 rounded-xl border border-white/10" />
                              </a>
                            ))}
                          {reactEntries.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {reactEntries.map(([em, arr]) => (
                                <button
                                  key={em}
                                  onClick={() => toggleReaction("dm", m.id, m.reactions, em)}
                                  className={`px-2 py-0.5 rounded-lg text-xs border transition ${
                                    arr.includes(session.user.id)
                                      ? "bg-indigo-500/25 border-indigo-400/50 text-white"
                                      : "bg-white/[0.05] border-white/10 text-zinc-300"
                                  }`}
                                >
                                  {em} {arr.length}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="opacity-0 group-hover:opacity-100 absolute right-2 -top-2 flex gap-0.5 bg-[#1c1d24] border border-white/10 rounded-lg px-1 py-0.5 text-xs shadow-lg">
                          {QUICK_REACTIONS.slice(0, 3).map((em) => (
                            <button
                              key={em}
                              onClick={() => toggleReaction("dm", m.id, m.reactions, em)}
                              className="hover:bg-white/10 rounded px-1"
                            >
                              {em}
                            </button>
                          ))}
                          <button
                            title={m.pinned ? "Открепить" : "Закрепить сообщение"}
                            onClick={() => void togglePin("dm", m.id, !!m.pinned)}
                            className={`px-1 ${m.pinned ? "text-amber-300" : "hover:text-white text-zinc-400"}`}
                          >
                            📌
                          </button>
                          <button
                            title="Напомнить через час"
                            onClick={() =>
                              void scheduleReminder(
                                "⏰ Напоминание о сообщении",
                                m.content || "📷 изображение",
                                3600000
                              )
                            }
                            className="hover:text-white text-zinc-400 px-1"
                          >
                            ⏰
                          </button>
                          <button
                            title={isSaved(m.id) ? "Убрать из сохранённого" : "Сохранить"}
                            onClick={() =>
                              void toggleSaveItem("dm", m.id, {
                                content: m.content || "📷 изображение",
                                author_name: author?.display_name ?? "Пользователь",
                                dm_user_id:
                                  m.sender_id === session.user.id
                                    ? m.receiver_id
                                    : m.sender_id,
                              })
                            }
                            className={`px-1 ${isSaved(m.id) ? "text-amber-300" : "hover:text-white text-zinc-400"}`}
                          >
                            🔖
                          </button>
                        </div>
                      </div>
                      </div>
                    );
                  })
                )
              ) : filteredMessages.length === 0 ? (
                <div className="text-sm text-zinc-500 p-6 text-center">
                  {activeServer ? "Сообщений пока нет. Напишите первым!" : "Нажмите + слева, чтобы создать сервер."}
                </div>
              ) : (
                filteredMessages.map((m, idx, arr) => {
                  const author = m.profiles ?? getProfile(m.author_id);
                  const showDate =
                    idx === 0 ||
                    !sameDay(arr[idx - 1].created_at, m.created_at);
                  const isMine = m.author_id === session.user.id;
                  const reactEntries = Object.entries(m.reactions ?? {}).filter(
                    ([, arr]) => arr.length > 0
                  );
                  return (
                    <div key={m.id}>
                      {showDate && (
                        <div className="flex items-center gap-3 px-2 pt-4 pb-1 select-none">
                          <div className="h-px flex-1 bg-white/[0.08]" />
                          <span className="text-[11px] font-semibold text-zinc-400">
                            {formatDate(m.created_at)}
                          </span>
                          <div className="h-px flex-1 bg-white/[0.08]" />
                        </div>
                      )}
                    <div
                      className="group flex gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.04] relative transition"
                    >
                      <div
                        title="Открыть профиль"
                        onClick={() => openPopout(m.author_id)}
                        className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm text-white shrink-0 mt-0.5 overflow-hidden cursor-pointer hover:ring-2 hover:ring-indigo-400 transition"
                        style={{ background: author?.avatar_color ?? "#6366f1" }}
                      >
                        {author?.avatar_url ? (
                          <img src={author.avatar_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          (author?.display_name ?? "?")[0].toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span
                            className="font-semibold text-sm cursor-pointer hover:underline"
                            title="Открыть профиль"
                            onClick={() => openPopout(m.author_id)}
                            style={{
                              color:
                                roleOfUser(m.author_id)?.color ||
                                author?.avatar_color,
                            }}
                          >
                            {memberNickname(m.author_id) ??
                              author?.display_name ??
                              "Пользователь"}
                          </span>
                          {roleOfUser(m.author_id)?.name && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded-md font-semibold shrink-0"
                              style={{
                                color: roleOfUser(m.author_id)?.color || "#a1a1aa",
                                background: `${roleOfUser(m.author_id)?.color || "#71717a"}26`,
                              }}
                            >
                              {roleOfUser(m.author_id)?.name}
                            </span>
                          )}
                          <span className="text-[11px] text-zinc-500">{formatTime(m.created_at)}</span>
                          {m.edited && <span className="text-[10px] text-zinc-500">(ред.)</span>}
                          {m.pinned && (
                            <span className="text-[10px] text-amber-300" title="Закреплённое сообщение">📌</span>
                          )}
                        </div>
                        {m.content && !m.poll && (
                          <div
                            className="text-sm break-words whitespace-pre-wrap leading-relaxed"
                            dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content, myDisplayName, serverEmojiMap) }}
                          />
                        )}
                        {m.poll && renderPollCard("message", m)}
                        {m.content && extractFirstUrl(m.content) && (
                          <LinkPreview url={extractFirstUrl(m.content) as string} />
                        )}
                        {m.image_url &&
                          (/\.(mp4|webm|mov)(\?.*)?$/i.test(m.image_url) ? (
                            <video
                              src={m.image_url}
                              controls
                              className="mt-2 max-w-xs max-h-64 rounded-xl border border-white/10 bg-black"
                            />
                          ) : (
                            <a href={m.image_url} target="_blank" rel="noreferrer">
                              <img
                                src={m.image_url}
                                alt=""
                                className="mt-2 max-w-xs max-h-64 rounded-xl border border-white/10"
                              />
                            </a>
                          ))}
                        {reactEntries.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {reactEntries.map(([em, arr]) => (
                              <button
                                key={em}
                                onClick={() => toggleReaction("message", m.id, m.reactions, em)}
                                className={`px-2 py-0.5 rounded-lg text-xs border transition ${
                                  arr.includes(session.user.id)
                                    ? "bg-indigo-500/25 border-indigo-400/50 text-white"
                                    : "bg-white/[0.05] border-white/10 text-zinc-300"
                                }`}
                              >
                                {em} {arr.length}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="opacity-0 group-hover:opacity-100 absolute right-2 -top-2 flex gap-0.5 bg-[#1c1d24] border border-white/10 rounded-lg px-1 py-0.5 text-xs shadow-lg">
                        {QUICK_REACTIONS.map((em) => (
                          <button
                            key={em}
                            onClick={() => toggleReaction("message", m.id, m.reactions, em)}
                            className="hover:bg-white/10 rounded px-1"
                          >
                            {em}
                          </button>
                        ))}
                        <button
                          title="Ответить"
                          onClick={() =>
                            setReplyText(`${author?.display_name ?? "User"}: ${m.content.slice(0, 60)}`)
                          }
                          className="hover:text-white text-zinc-400 px-1"
                        >
                          ↩
                        </button>
                        <button
                          title="Тред ответов"
                          onClick={() => void openThread(m.id)}
                          className="hover:text-white text-zinc-400 px-1"
                        >
                          💬
                          {messages.filter((x) => x.thread_root_id === m.id)
                            .length > 0 &&
                            ` ${messages.filter((x) => x.thread_root_id === m.id).length}`}
                        </button>
                        {(isMine ||
                          amServerOwner ||
                          hasPerm("pin_messages") ||
                          hasPerm("administrator")) && (
                          <button
                            title={m.pinned ? "Открепить" : "Закрепить сообщение"}
                            onClick={() => void togglePin("message", m.id, !!m.pinned)}
                            className={`px-1 ${m.pinned ? "text-amber-300" : "hover:text-white text-zinc-400"}`}
                          >
                            📌
                          </button>
                        )}
                        <button
                          title="Напомнить через час"
                          onClick={() =>
                            void scheduleReminder(
                              "⏰ Напоминание о сообщении",
                              m.content || "📷 изображение",
                              3600000
                            )
                          }
                          className="hover:text-white text-zinc-400 px-1"
                        >
                          ⏰
                        </button>
                        <button
                          title={isSaved(m.id) ? "Убрать из сохранённого" : "Сохранить"}
                          onClick={() =>
                            void toggleSaveItem("message", m.id, {
                              content: m.content || "📷 изображение",
                              author_name: author?.display_name ?? "Пользователь",
                              channel_id: m.channel_id,
                            })
                          }
                          className={`px-1 ${isSaved(m.id) ? "text-amber-300" : "hover:text-white text-zinc-400"}`}
                        >
                          🔖
                        </button>
                        {!isMine &&
                          (amServerOwner ||
                            hasPerm("delete_messages") ||
                            hasPerm("administrator")) && (
                            <button
                              title="Удалить (модерация)"
                              onClick={() => handleDeleteMessage(m.id)}
                              className="hover:text-rose-400 text-zinc-400 px-1"
                            >
                              🗑
                            </button>
                          )}
                        {isMine && (
                          <>
                            <button
                              title="Редактировать"
                              onClick={() => {
                                setEditingMsgId(m.id);
                                setMsgText(m.content);
                              }}
                              className="hover:text-white text-zinc-400 px-1"
                            >
                              ✏️
                            </button>
                            <button
                              title="Удалить"
                              onClick={() => handleDeleteMessage(m.id)}
                              className="hover:text-rose-400 text-zinc-400 px-1"
                            >
                              🗑
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {(replyText || editingMsgId) && (
              <div className={`px-4 py-1.5 text-xs text-zinc-400 flex items-center justify-between border-t ${borderCol} ${bgSide}`}>
                <span className="truncate">
                  {editingMsgId ? "Редактирование сообщения" : `Ответ: ${replyText}`}
                </span>
                <button
                  onClick={() => {
                    setEditingMsgId(null);
                    setReplyText(null);
                    if (editingMsgId) setMsgText("");
                  }}
                >
                  ✕
                </button>
              </div>
            )}

            {typingNames.length > 0 && (
              <div className="px-5 pt-1.5 text-xs text-zinc-400">
                <span className="font-semibold text-zinc-200">
                  {typingNames.join(", ")}
                </span>{" "}
                печатает
                <span className="animate-pulse">…</span>
              </div>
            )}

            {pinnedCurrent.length > 0 && (
              <div className={`mx-4 mt-2 rounded-xl border ${borderCol} ${bgSide} overflow-hidden shrink-0`}>
                <button
                  onClick={() => setShowPinned((v) => !v)}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/[0.04] transition"
                >
                  📌 Закреплённые сообщения — {pinnedCurrent.length}
                  <span className="ml-auto text-zinc-500">{showPinned ? "▲" : "▼"}</span>
                </button>
                {showPinned && (
                  <div className="max-h-44 overflow-y-auto px-3 pb-2 space-y-1">
                    {pinnedCurrent.map((pm) => {
                      const pmAuthorId =
                        mode === "dm"
                          ? (pm as DirectMessage).sender_id
                          : (pm as Message).author_id;
                      const pmAuthor = getProfile(pmAuthorId);
                      const canUnpin =
                        mode === "dm" ||
                        pmAuthorId === session.user.id ||
                        amServerOwner ||
                        hasPerm("pin_messages") ||
                        hasPerm("administrator");
                      return (
                        <div
                          key={pm.id}
                          className="flex items-center gap-2 text-xs rounded-lg bg-black/25 px-2.5 py-1.5"
                        >
                          <span className="font-semibold shrink-0" style={{ color: pmAuthor?.avatar_color }}>
                            {pmAuthor?.display_name ?? "Пользователь"}
                          </span>
                          <span className="truncate flex-1 text-zinc-300">
                            {pm.poll ? `📊 ${pm.poll.question}` : pm.content || "📷 изображение"}
                          </span>
                          {canUnpin && (
                            <button
                              title="Открепить"
                              onClick={() =>
                                void togglePin(
                                  mode === "dm" ? "dm" : "message",
                                  pm.id,
                                  true
                                )
                              }
                              className="text-zinc-500 hover:text-rose-400 shrink-0"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {mode === "dm" && activeDmBlocked && (
              <div className="mx-4 mt-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-center gap-2 shrink-0">
                <span className="flex-1">
                  🚫 Ты заблокировал этого пользователя — сообщения и звонки скрыты.
                </span>
                <button
                  onClick={() => activeDmUserId && void toggleBlockUser(activeDmUserId)}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 font-semibold shrink-0"
                >
                  Разблокировать
                </button>
              </div>
            )}

            {mode === "server" && isMeMuted && (
              <div className="mx-4 mt-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200 shrink-0">
                🔇 Ты замьючен модератором до{" "}
                {memberMutedFor(session.user.id)?.toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {" "}— писать в канал нельзя, а голосовой чат работает как обычно.
              </div>
            )}

            <form onSubmit={handleSendMessage} className="p-4 pt-2 relative">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                className="hidden"
                onChange={handleImagePick}
              />
              {showEmoji && (
                <div className="absolute bottom-16 left-4 bg-[#1c1d24] border border-white/10 rounded-2xl p-2 shadow-2xl z-20 w-72">
                  <div className="flex gap-1 px-1 pb-2">
                    {(["emoji", "stickers"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setEmojiTab(t)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                          emojiTab === t
                            ? "bg-indigo-500/25 text-white"
                            : "text-zinc-400 hover:bg-white/[0.06]"
                        }`}
                      >
                        {t === "emoji" ? "😀 Эмодзи" : "🏷 Стикеры"}
                      </button>
                    ))}
                  </div>
                  {emojiTab === "stickers" && (
                    <div className="mb-1">
                      <div className="flex items-center justify-between px-1 pb-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                          Стикеры — клик отправит
                        </span>
                        <label className="text-[10px] font-semibold text-indigo-300 hover:text-white cursor-pointer transition">
                          {uploadingSticker ? "⏳" : "+ свой стикер"}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={uploadingSticker}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void uploadSticker(f);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                      {stickersList.length === 0 ? (
                        <div className="text-[11px] text-zinc-500 px-1 py-2">
                          Стикеров пока нет — загрузи первый!
                        </div>
                      ) : (
                        <div className="grid grid-cols-4 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
                          {stickersList.map((st) => (
                            <div key={st.id} className="relative group/st">
                              <button
                                type="button"
                                title={st.name}
                                onClick={() => {
                                  setShowEmoji(false);
                                  void sendImageUrl(st.url);
                                }}
                                className="w-full aspect-square rounded-xl hover:bg-white/10 flex items-center justify-center p-1 transition"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={st.url}
                                  alt={st.name}
                                  className="w-full h-full object-contain rounded-lg"
                                />
                              </button>
                              {me && st.user_id === me.id && (
                                <button
                                  type="button"
                                  title="Удалить стикер"
                                  onClick={() => void deleteSticker(st.id)}
                                  className="absolute right-0.5 top-0.5 w-4 h-4 rounded-full bg-black/70 text-rose-300 text-[9px] leading-none opacity-0 group-hover/st:opacity-100 transition"
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {emojiTab === "emoji" && serverEmojis.length > 0 && (
                    <div className="mb-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-1 pb-1">
                        Эмодзи сервера
                      </div>
                      <div className="grid grid-cols-6 gap-1">
                        {serverEmojis.map((em) => (
                          <button
                            type="button"
                            key={em.id}
                            title={`:${em.name}:`}
                            onClick={() => {
                              setMsgText((t) => t + `:${em.name}:`);
                              setShowEmoji(false);
                            }}
                            className="w-9 h-9 rounded-lg hover:bg-white/10 flex items-center justify-center"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={em.url} alt={`:${em.name}:`} className="w-6 h-6 rounded" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className={emojiTab === "emoji" ? "grid grid-cols-6 gap-1" : "hidden"}>
                  {EMOJIS.map((em) => (
                    <button
                      type="button"
                      key={em}
                      onClick={() => {
                        setMsgText((t) => t + em);
                        setShowEmoji(false);
                      }}
                      className="w-8 h-8 rounded-lg hover:bg-white/10 text-lg"
                    >
                      {em}
                    </button>
                  ))}
                  </div>
                </div>
              )}
              {showGif && (
                <div className="absolute bottom-16 right-4 bg-[#1c1d24] border border-white/10 rounded-2xl p-2 shadow-2xl z-20 w-80">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-1 pb-1.5">
                    GIF-анимации — клик отправит в чат
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {GIFS.map((g) => (
                      <button
                        type="button"
                        key={g}
                        onClick={() => {
                          setShowGif(false);
                          void sendImageUrl(g);
                        }}
                        className="rounded-xl overflow-hidden hover:ring-2 hover:ring-indigo-400 transition"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={g} alt="" className="w-full h-20 object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {pollMode && (
                <div className="mb-2 rounded-2xl border border-indigo-400/30 bg-indigo-500/[0.08] p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-indigo-200">📊 Новый опрос</span>
                    <button
                      type="button"
                      onClick={() => setPollMode(false)}
                      className="ml-auto text-zinc-400 hover:text-white text-xs"
                    >
                      ✕
                    </button>
                  </div>
                  <input
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="Вопрос опроса…"
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  />
                  {pollOptions.map((opt, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        value={opt}
                        onChange={(e) =>
                          setPollOptions((prev) =>
                            prev.map((o, j) => (j === i ? e.target.value : o))
                          )
                        }
                        placeholder={`Вариант ${i + 1}`}
                        className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPollOptions((prev) => prev.filter((_, j) => j !== i))
                          }
                          className="text-zinc-500 hover:text-rose-400 px-1"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="flex gap-2">
                    {pollOptions.length < 4 && (
                      <button
                        type="button"
                        onClick={() => setPollOptions((prev) => [...prev, ""])}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold"
                      >
                        + Вариант
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void createPollMessage()}
                      className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold"
                    >
                      Создать опрос
                    </button>
                  </div>
                </div>
              )}
              {showSchedule && (
                <div className="mb-2 bg-[#1c1d24] border border-white/10 rounded-2xl p-3 shadow-2xl">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-1 pb-1.5">
                    🕐 Запланировать сообщение
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setScheduleWhen(
                          toLocalInput(new Date(Date.now() + 3600000))
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold transition"
                    >
                      Через час
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        d.setHours(9, 0, 0, 0);
                        setScheduleWhen(toLocalInput(d));
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold transition"
                    >
                      Завтра в 9:00
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        d.setHours(20, 0, 0, 0);
                        setScheduleWhen(toLocalInput(d));
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs font-semibold transition"
                    >
                      Завтра в 20:00
                    </button>
                    <input
                      type="datetime-local"
                      value={scheduleWhen}
                      onChange={(e) => setScheduleWhen(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/10 text-xs outline-none [color-scheme:dark]"
                    />
                    <button
                      type="button"
                      onClick={() => void scheduleSend()}
                      disabled={!msgText.trim() || !scheduleWhen}
                      className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-xs font-semibold transition"
                    >
                      Запланировать
                    </button>
                  </div>
                  <div className="text-[10px] text-zinc-500 px-1 pt-1.5">
                    Сообщение отправится в срок, когда вкладка Cordly открыта
                    (хотя бы в фоне).
                  </div>
                </div>
              )}
              <div
                className={`flex items-center gap-2 rounded-2xl px-3.5 py-2 border ${
                  dark ? "bg-white/[0.05] border-white/[0.07]" : "bg-zinc-100 border-zinc-200"
                }`}
              >
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingImage}
                  className="text-lg opacity-75 hover:opacity-100"
                  title="Прикрепить картинку"
                >
                  {uploadingImage ? "⏳" : "📎"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowEmoji((v) => !v)}
                  className="text-lg opacity-75 hover:opacity-100"
                  title="Эмодзи"
                >
                  😊
                </button>
                <button
                  type="button"
                  onClick={() => setShowGif((v) => !v)}
                  className="text-[11px] font-black px-1.5 py-0.5 rounded-md bg-white/10 hover:bg-white/20 opacity-85 hover:opacity-100 transition"
                  title="Отправить GIF"
                >
                  GIF
                </button>
                <button
                  type="button"
                  onClick={() => setPollMode((v) => !v)}
                  className="text-base opacity-75 hover:opacity-100"
                  title="Создать опрос"
                >
                  📊
                </button>
                <button
                  type="button"
                  onClick={() => setShowSchedule((v) => !v)}
                  disabled={
                    activeDmBlocked ||
                    (mode === "server" && isMeMuted) ||
                    !!editingMsgId
                  }
                  title="Запланировать сообщение"
                  className={`text-base opacity-75 hover:opacity-100 disabled:opacity-30 ${
                    showSchedule ? "opacity-100" : ""
                  }`}
                >
                  🕐
                </button>
                <input
                  value={msgText}
                  disabled={activeDmBlocked || (mode === "server" && isMeMuted)}
                  onPaste={(e) => {
                    const item = Array.from(e.clipboardData.items).find((i) =>
                      i.type.startsWith("image/")
                    );
                    const file = item?.getAsFile();
                    if (file) {
                      e.preventDefault();
                      void sendImageFile(file);
                    }
                  }}
                  onChange={(e) => {
                    setMsgText(e.target.value);
                    if (e.target.value.trim()) broadcastTyping(true);
                  }}
                  placeholder={
                    mode === "dm"
                      ? `Написать @${activeDmUser?.display_name ?? ""}`
                      : activeChannel
                      ? `Написать в #${activeChannel.name}`
                      : "Выберите канал"
                  }
                  className="flex-1 bg-transparent outline-none text-sm placeholder:text-zinc-500"
                />
                <button
                  type="submit"
                  disabled={!msgText.trim()}
                  className="bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 disabled:opacity-40 text-white text-xs font-semibold px-4 py-1.5 rounded-xl transition"
                >
                  {editingMsgId ? "Сохранить" : "Отправить"}
                </button>
              </div>
              {mode === "server" &&
                (activeChannel?.slowmode ?? 0) > 0 && (
                  <div className="text-[11px] text-zinc-500 mt-1.5 px-1">
                    ⏱ Slowmode: {activeChannel?.slowmode} сек. между сообщениями
                  </div>
                )}
            </form>
            </>
            )}
            {threadRootId && mode === "server" && (
              <div className="absolute inset-y-0 right-0 z-30 w-80 max-w-[92vw] bg-[#15161c] border-l border-white/10 shadow-2xl flex flex-col">
                <div className="h-12 shrink-0 px-4 flex items-center gap-2 border-b border-white/[0.06]">
                  <span className="text-sm font-bold flex-1 truncate">🧵 Тред</span>
                  <button
                    onClick={() => {
                      setThreadRootId(null);
                      setThreadMessages([]);
                    }}
                    className="text-zinc-400 hover:text-white px-1"
                    title="Закрыть тред"
                  >
                    ✕
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
                  {threadMessages.length === 0 ? (
                    <div className="text-xs text-zinc-500 text-center py-6">
                      Загрузка треда…
                    </div>
                  ) : (
                    threadMessages.map((tm, ti) => {
                      const tmAuthor = tm.profiles ?? getProfile(tm.author_id);
                      return (
                        <div
                          key={tm.id}
                          className={`flex gap-2.5 rounded-xl px-2.5 py-2 ${
                            ti === 0
                              ? "bg-indigo-500/[0.10] border border-indigo-400/25"
                              : "bg-white/[0.03]"
                          }`}
                        >
                          <div
                            className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 overflow-hidden"
                            style={{ background: tmAuthor?.avatar_color ?? "#6366f1" }}
                          >
                            {tmAuthor?.avatar_url ? (
                              <img src={tmAuthor.avatar_url} alt="" className="w-full h-full object-cover" />
                            ) : (
                              (tmAuthor?.display_name ?? "?")[0].toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span className="font-semibold text-[13px]" style={{ color: tmAuthor?.avatar_color }}>
                                {tmAuthor?.display_name ?? "Пользователь"}
                              </span>
                              {ti === 0 && (
                                <span className="text-[10px] text-indigo-300 font-semibold">
                                  автор треда
                                </span>
                              )}
                              <span className="text-[10px] text-zinc-500">
                                {formatTime(tm.created_at)}
                              </span>
                            </div>
                            <div className="text-[13px] break-words whitespace-pre-wrap leading-relaxed">
                              {tm.content || "📷 изображение"}
                            </div>
                            {tm.image_url && (
                              <img
                                src={tm.image_url}
                                alt=""
                                className="mt-1.5 max-w-full max-h-48 rounded-lg border border-white/10"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendThreadReply();
                  }}
                  className="shrink-0 p-3 border-t border-white/[0.06] flex gap-2"
                >
                  <input
                    value={threadText}
                    onChange={(e) => setThreadText(e.target.value)}
                    placeholder="Ответить в треде…"
                    className="flex-1 px-3 py-2 rounded-xl bg-white/[0.06] border border-white/[0.08] text-sm outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!threadText.trim()}
                    className="px-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-xs font-semibold"
                  >
                    ➤
                  </button>
                </form>
              </div>
            )}
            {dragOver && (
              <div className="absolute inset-0 z-40 bg-indigo-600/25 backdrop-blur-[2px] border-2 border-dashed border-indigo-300 rounded-xl flex items-center justify-center pointer-events-none">
                <div className="bg-[#1c1d24] border border-white/15 rounded-2xl px-6 py-4 text-center shadow-2xl">
                  <div className="text-3xl mb-1">📎</div>
                  <div className="text-sm font-bold text-white">
                    Отпустите, чтобы отправить
                  </div>
                  <div className="text-xs text-zinc-400">
                    картинка или видео улетит в этот разговор
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Right panel: профиль собеседника в ЛС / участники сервера */}
          {showMembers && (
            <aside
              className={`hidden md:block shrink-0 ${bgSide} overflow-y-auto border-l ${borderCol} ${
                mode === "dm" && activeDmUser ? "w-72" : "w-52"
              }`}
            >
              {mode === "dm" && activeDmUser ? (
                <div>
                  <div
                    className="h-24 shrink-0 overflow-hidden"
                    style={
                      activeDmUser.banner_url
                        ? undefined
                        : {
                            background: `linear-gradient(120deg, ${activeDmUser.avatar_color} 0%, #191a21 78%)`,
                          }
                    }
                  >
                    {activeDmUser.banner_url && (
                      <img
                        src={activeDmUser.banner_url}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="px-4 pb-4">
                    <div className="-mt-10 relative w-20 h-20">
                      <div
                        className="w-20 h-20 rounded-full flex items-center justify-center text-2xl font-bold text-white overflow-hidden border-4 border-[#16171d]"
                        style={{ background: activeDmUser.avatar_color }}
                      >
                        {activeDmUser.avatar_url ? (
                          <img src={activeDmUser.avatar_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          activeDmUser.display_name[0]?.toUpperCase()
                        )}
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full absolute right-0 bottom-0 border-4 border-[#16171d] ${
                          STATUS_DOT[activeDmUser.status] ?? "bg-emerald-400"
                        }`}
                      />
                    </div>
                    <div className="text-lg font-bold mt-2 leading-tight">
                      {activeDmUser.display_name}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">
                      @{activeDmUser.username}
                    </div>
                    {activeDmUser.custom_status && (
                      <div className="text-xs text-zinc-300 mt-1">
                        {activeDmUser.custom_status}
                      </div>
                    )}
                    <div className="mt-2.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        О себе
                      </div>
                      <div className="text-xs text-zinc-300 mt-1 leading-relaxed whitespace-pre-wrap">
                        {activeDmUser.bio || "—"}
                      </div>
                    </div>
                    {notesMap[activeDmUser.id] && (
                      <div className="mt-2.5 rounded-lg bg-amber-500/10 border border-amber-400/20 px-2.5 py-2">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                          📝 Твоя заметка
                        </div>
                        <div className="text-xs text-amber-100 mt-0.5 whitespace-pre-wrap">
                          {notesMap[activeDmUser.id]}
                        </div>
                      </div>
                    )}

                    <div className="mt-4 rounded-xl bg-black/30 border border-white/[0.06] p-3 space-y-3">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                          Общие серверы — {sharedServers.length}
                        </div>
                        {sharedServers.length === 0 ? (
                          <div className="text-xs text-zinc-500">Нет общих серверов</div>
                        ) : (
                          <div className="space-y-1.5">
                            {sharedServers.map((s) => (
                              <button
                                key={s.id}
                                onClick={() => {
                                  setMode("server");
                                  setActiveServerId(s.id);
                                  setViewVoiceStage(false);
                                }}
                                className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/[0.06] text-left transition"
                              >
                                <span className="w-8 h-8 rounded-xl bg-white/[0.08] flex items-center justify-center text-[10px] font-bold shrink-0">
                                  {s.short || s.name.slice(0, 2).toUpperCase()}
                                </span>
                                <span className="text-sm truncate">{s.name}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {friendshipWith(activeDmUser.id)?.status === "accepted" && (
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                            В друзьях с
                          </div>
                          <div className="text-xs text-zinc-300 mt-0.5">
                            {formatDate(friendshipWith(activeDmUser.id)?.created_at)}
                          </div>
                        </div>
                      )}
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          В Cordly с
                        </div>
                        <div className="text-xs text-zinc-300 mt-0.5">
                          {formatDate(activeDmUser.created_at)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 mt-3">
                      <button
                        onClick={() => void startDmCall(false)}
                        className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition"
                      >
                        📞 Позвонить
                      </button>
                      <button
                        onClick={() => void startDmCall(true)}
                        className="px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold transition"
                      >
                        🎥 Видео
                      </button>
                    </div>
                    {friendshipWith(activeDmUser.id) && (
                      <button
                        onClick={() => {
                          const rel = friendshipWith(activeDmUser.id);
                          if (rel) void removeFriendship(rel.id);
                        }}
                        className="w-full mt-2 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 hover:text-rose-300 text-xs font-semibold transition"
                      >
                        Удалить из друзей
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3">
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                      {mode === "server"
                        ? `Участники — ${serverMemberProfiles.length}`
                        : `Друзья — ${friendIds.size}`}
                    </div>
                    {mode === "server" && activeServer && (
                      <button
                        onClick={() => setShowAddFriendsModal(true)}
                        title="Добавить друзей на сервер"
                        className="text-[10px] font-semibold text-indigo-300 hover:text-white bg-indigo-500/15 hover:bg-indigo-500 px-2 py-1 rounded-lg transition"
                      >
                        + Друг
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {(mode === "server"
                      ? serverMemberProfiles
                      : profiles.filter((p) => friendIds.has(p.id))
                    ).map((p) => (
                      <div
                        key={p.id}
                        className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-white/[0.05] text-left transition group/member"
                      >
                      <button
                        onClick={() => {
                          if (mode === "server") {
                            // Участники сервера: клик открывает профиль с баннером,
                            // а не прыгает автоматически в ЛС (ЛС — кнопкой внутри профиля)
                            openPopout(p.id);
                          } else if (p.id !== session.user.id) {
                            setMode("dm");
                            setViewSaved(false);
                            setActiveDmUserId(p.id);
                          } else {
                            openPopout(p.id);
                          }
                        }}
                        className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                      >
                        <div
                          title="Открыть профиль"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPopout(p.id);
                          }}
                          className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 relative overflow-hidden cursor-pointer hover:ring-2 hover:ring-indigo-400"
                          style={{ background: p.avatar_color }}
                        >
                          {p.avatar_url ? (
                            <img src={p.avatar_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            p.display_name[0]?.toUpperCase()
                          )}
                          <span
                            className={`w-2.5 h-2.5 rounded-full absolute -right-0.5 -bottom-0.5 border-2 border-[#16171d] ${
                              STATUS_DOT[p.status] ?? "bg-emerald-400"
                            }`}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-sm truncate font-medium"
                            style={{
                              color:
                                (mode === "server" &&
                                  roleOfUser(p.id)?.color) ||
                                undefined,
                            }}
                          >
                            {mode === "server"
                              ? memberNickname(p.id) ?? p.display_name
                              : p.display_name}
                            {mode === "server" &&
                              activeServer?.owner_id === p.id && (
                                <span title="Владелец сервера"> 👑</span>
                              )}
                            {mode === "server" && memberMutedFor(p.id) && (
                              <span title="Замьючен"> 🔇</span>
                            )}
                          </div>
                          <div className="text-[10px] text-zinc-500 truncate">
                            {mode === "server" && roleOfUser(p.id)?.name
                              ? `${roleOfUser(p.id)?.name}${p.custom_status ? " · " + p.custom_status : ""}`
                              : p.custom_status || STATUS_LABEL[p.status] || ""}
                          </div>
                        </div>
                      </button>
                      {mode === "server" &&
                        p.id !== session.user.id &&
                        (amServerOwner ||
                          hasPerm("manage_roles") ||
                          hasPerm("kick_members") ||
                          hasPerm("ban_members") ||
                          hasPerm("mute_members") ||
                          hasPerm("administrator")) && (
                          <button
                            title="Управление участником: роль, мут, кик, бан"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMemberManageUserId(p.id);
                            }}
                            className="shrink-0 px-1.5 py-0.5 rounded-md text-zinc-500 hover:text-white hover:bg-white/10 opacity-0 group-hover/member:opacity-100 focus:opacity-100 transition"
                          >
                            ⋯
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      </main>

      {/* Modal: Invite */}
      {showInviteModal && activeServer && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
          onClick={() => setShowInviteModal(false)}
        >
          <div
            className="w-96 max-w-[92vw] bg-[#1c1d24] text-white rounded-2xl p-6 border border-white/10 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-2">Пригласить на {activeServer.name}</h3>
            <p className="text-xs text-zinc-400 mb-4">Отправьте эту ссылку другу:</p>
            <div className="flex gap-2">
              <input
                readOnly
                value={getInviteUrl()}
                className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs outline-none"
              />
              <button
                onClick={copyInviteLink}
                className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold"
              >
                Копировать
              </button>
            </div>
            {(getPublicOrigin().includes("localhost") ||
              getPublicOrigin().includes("127.0.0.1")) && (
              <p className="mt-3 text-[11px] leading-relaxed text-amber-300 bg-amber-500/10 border border-amber-400/20 rounded-xl px-3 py-2">
                ⚠️ Сейчас сайт открыт на localhost — друг такую ссылку не откроет.
                Задеплой на Vercel и копируй ссылку с публичного адреса
                (например, cordly.vercel.app), либо задай NEXT_PUBLIC_APP_URL.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Modal: Join by invite link/code */}
      {showJoinModal && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
          onClick={() => setShowJoinModal(false)}
        >
          <div
            className="w-96 max-w-[92vw] bg-[#1c1d24] text-white rounded-2xl p-6 border border-white/10 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-2">Вступить на сервер</h3>
            <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
              Вставь ссылку-приглашение целиком (http://…/?invite=…) или только код сервера.
              Ссылка должна быть с публичного адреса сайта, а не localhost.
            </p>
            <input
              autoFocus
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key !== "Enter") return;
                const joined = await joinServerByInvite(inviteInput, session.user.id);
                if (joined) {
                  setInviteInput("");
                  setShowJoinModal(false);
                }
              }}
              placeholder="https://cordly.vercel.app/?invite=…"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none focus:border-indigo-500 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowJoinModal(false)}
                className="px-3 py-1.5 text-sm text-zinc-400"
              >
                Отмена
              </button>
              <button
                onClick={async () => {
                  const joined = await joinServerByInvite(inviteInput, session.user.id);
                  if (joined) {
                    setInviteInput("");
                    setShowJoinModal(false);
                  }
                }}
                className="px-4 py-1.5 text-sm rounded-xl bg-indigo-500 hover:bg-indigo-400 font-semibold"
              >
                Вступить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add friends to server */}
      {showAddFriendsModal && activeServer && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
          onClick={() => setShowAddFriendsModal(false)}
        >
          <div
            className="w-[28rem] max-w-[94vw] max-h-[86vh] flex flex-col bg-[#1c1d24] text-white rounded-2xl p-6 border border-white/10 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-1">
              Добавить друзей на «{activeServer.name}»
            </h3>
            <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
              После добавления сервер сразу появится у друга в списке слева —
              ссылка-приглашение больше не нужна.
            </p>
            <div className="overflow-y-auto space-y-2 pr-1">
              {profiles.filter(
                (p) =>
                  p.id !== session.user.id &&
                  p.id !== activeServer.owner_id &&
                  friendIds.has(p.id) &&
                  !serverMemberIds.has(p.id)
              ).length === 0 ? (
                <div className="text-sm text-zinc-500 py-6 text-center leading-relaxed">
                  {friendIds.size === 0
                    ? "Сначала добавь кого-нибудь в друзья во вкладке «Друзья»."
                    : "Все твои друзья уже на этом сервере."}
                </div>
              ) : (
                profiles
                  .filter(
                    (p) =>
                      p.id !== session.user.id &&
                      p.id !== activeServer.owner_id &&
                      friendIds.has(p.id) &&
                      !serverMemberIds.has(p.id)
                  )
                  .map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 overflow-hidden"
                          style={{ background: p.avatar_color }}
                        >
                          {p.avatar_url ? (
                            <img src={p.avatar_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            p.display_name[0]?.toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate">{p.display_name}</div>
                          <div className="text-xs text-zinc-500 truncate">@{p.username}</div>
                        </div>
                      </div>
                      <button
                        onClick={() => void addFriendToServer(p.id)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white shrink-0"
                      >
                        Добавить
                      </button>
                    </div>
                  ))
              )}
            </div>
            <div className="flex justify-end mt-4">
              <button
                onClick={() => setShowAddFriendsModal(false)}
                className="px-4 py-1.5 text-sm rounded-xl bg-white/[0.08] hover:bg-white/[0.14] font-semibold"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Входящий DM-звонок */}
      {incomingCall && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[90] px-4">
          <div className="w-96 max-w-[92vw] bg-[#1c1d24] text-white rounded-3xl p-7 border border-white/10 shadow-2xl text-center">
            {(() => {
              const caller = getProfile(incomingCall.caller_id);
              return (
                <>
                  <div
                    className="w-24 h-24 mx-auto rounded-full flex items-center justify-center text-3xl font-bold text-white overflow-hidden ring-4 ring-emerald-400/40 animate-pulse"
                    style={{ background: caller?.avatar_color ?? "#6366f1" }}
                  >
                    {caller?.avatar_url ? (
                      <img src={caller.avatar_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      (caller?.display_name ?? "?")[0]?.toUpperCase()
                    )}
                  </div>
                  <div className="text-xl font-bold mt-4">
                    {caller?.display_name ?? "Пользователь"}
                  </div>
                  <div className="text-sm text-zinc-400 mt-1">
                    {incomingCall.room_name.startsWith("grp-") ? "Групповой звонок" : "Входящий звонок"} 🔔
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-1">
                    Рингтон играет до ответа — у звонящего есть 90 секунд
                  </div>
                  <div className="flex justify-center gap-4 mt-6">
                    <button
                      onClick={() => void declineIncomingCall()}
                      title="Отклонить"
                      className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xl transition active:scale-90"
                    >
                      <span className="inline-block rotate-[135deg]">📞</span>
                    </button>
                    <button
                      onClick={() => void acceptIncomingCall()}
                      title="Принять"
                      className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xl transition active:scale-90"
                    >
                      📞
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Modal: Create Server */}
      {showServerModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50" onClick={() => setShowServerModal(false)}>
          <div className="w-96 max-w-[92vw] bg-[#1c1d24] text-white rounded-2xl p-6 border border-white/10 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold mb-3">Создать сервер</h3>
            <input
              value={newServerName}
              onChange={(e) => setNewServerName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreateServer()}
              placeholder="Название сервера"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none mb-4"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowServerModal(false)} className="px-3 py-1.5 text-sm text-zinc-400">Отмена</button>
              <button onClick={handleCreateServer} className="px-4 py-1.5 text-sm rounded-xl bg-indigo-500 hover:bg-indigo-400 font-semibold">Создать</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create Channel */}
      {showChannelModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50" onClick={() => setShowChannelModal(false)}>
          <div className="w-96 max-w-[92vw] bg-[#1c1d24] text-white rounded-2xl p-6 border border-white/10 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold mb-3">Создать канал</h3>
            <select
              value={newChannelType}
              onChange={(e) => setNewChannelType(e.target.value as "text" | "voice")}
              className="w-full px-3 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none mb-3"
            >
              <option value="text"># Текстовый</option>
              <option value="voice">🔊 Голосовой</option>
            </select>
            <input
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreateChannel()}
              placeholder="Название канала"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none mb-3"
            />
            <input
              value={newChannelCategory}
              onChange={(e) => setNewChannelCategory(e.target.value)}
              placeholder="Категория (необязательно, например: Общение)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none mb-3"
            />
            {newChannelType === "text" && (
              <select
                value={newChannelSlowmode}
                onChange={(e) => setNewChannelSlowmode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none mb-4"
                title="Slowmode — пауза между сообщениями"
              >
                <option value="0">⏱ Slowmode: выключен</option>
                <option value="5">⏱ Slowmode: 5 секунд</option>
                <option value="15">⏱ Slowmode: 15 секунд</option>
                <option value="30">⏱ Slowmode: 30 секунд</option>
                <option value="60">⏱ Slowmode: 60 секунд</option>
              </select>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowChannelModal(false)} className="px-3 py-1.5 text-sm text-zinc-400">Отмена</button>
              <button onClick={handleCreateChannel} className="px-4 py-1.5 text-sm rounded-xl bg-indigo-500 hover:bg-indigo-400 font-semibold">Создать</button>
            </div>
          </div>
        </div>
      )}

      {/* v6: Профиль пользователя (попап по клику на аватар) */}
      {popoutProfile && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[95] px-4"
          onClick={() => setPopoutUserId(null)}
        >
          <div
            className="w-[420px] max-w-[94vw] max-h-[90vh] overflow-y-auto bg-[#1c1d24] text-white rounded-3xl border border-white/10 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="h-28 shrink-0 rounded-t-3xl overflow-hidden"
              style={
                popoutProfile.banner_url
                  ? undefined
                  : {
                      background: `linear-gradient(120deg, ${popoutProfile.avatar_color} 0%, #191a21 85%)`,
                    }
              }
            >
              {popoutProfile.banner_url && (
                <img src={popoutProfile.banner_url} alt="" className="w-full h-full object-cover" />
              )}
            </div>
            <div className="px-4 pb-5">
              <div className="-mt-12 relative w-[84px] h-[84px]">
                <div
                  className="w-[84px] h-[84px] rounded-full flex items-center justify-center text-3xl font-bold text-white overflow-hidden border-[6px] border-[#1c1d24]"
                  style={{ background: popoutProfile.avatar_color }}
                >
                  {popoutProfile.avatar_url ? (
                    <img src={popoutProfile.avatar_url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    popoutProfile.display_name[0]?.toUpperCase()
                  )}
                </div>
                <span
                  className={`w-6 h-6 rounded-full absolute right-0 bottom-0 border-4 border-[#1c1d24] ${
                    STATUS_DOT[popoutProfile.status] ?? "bg-emerald-400"
                  }`}
                  title={STATUS_LABEL[popoutProfile.status]}
                />
              </div>

              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <span className="text-xl font-bold leading-tight">
                  {popoutProfile.id === session.user.id
                    ? popoutProfile.display_name
                    : memberNickname(popoutProfile.id) ??
                      popoutProfile.display_name}
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full text-white ${
                    popoutProfile.status === "online"
                      ? "bg-emerald-500/80"
                      : popoutProfile.status === "idle"
                      ? "bg-amber-500/80"
                      : popoutProfile.status === "dnd"
                      ? "bg-rose-500/80"
                      : "bg-zinc-600/80"
                  }`}
                >
                  {STATUS_LABEL[popoutProfile.status]}
                </span>
              </div>
              <div className="text-sm text-zinc-400">@{popoutProfile.username}</div>
              {popoutProfile.custom_status && (
                <div className="text-sm text-zinc-200 mt-1.5">
                  {popoutProfile.custom_status}
                </div>
              )}
              {popoutProfile.activity_text && (
                <div className="text-sm text-indigo-300 mt-1 truncate" title="Активность">
                  🎮 {popoutProfile.activity_text}
                </div>
              )}

              <div className="mt-4 rounded-2xl bg-black/30 border border-white/[0.06] p-3.5 space-y-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    О себе
                  </div>
                  <div className="text-sm text-zinc-200 mt-1 leading-relaxed whitespace-pre-wrap">
                    {popoutProfile.bio || "—"}
                  </div>
                </div>
                {popoutMutualServers.length > 0 && (
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                      Общие серверы — {popoutMutualServers.length}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {popoutMutualServers.map((srv) => (
                        <button
                          key={srv.id}
                          onClick={() => {
                            setPopoutUserId(null);
                            setMode("server");
                            setActiveServerId(srv.id);
                            setViewSaved(false);
                            setViewVoiceStage(false);
                          }}
                          className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold transition"
                        >
                          <span className="w-5 h-5 rounded-md bg-indigo-500/40 flex items-center justify-center text-[9px] font-bold">
                            {srv.short || srv.name.slice(0, 2).toUpperCase()}
                          </span>
                          {srv.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex gap-6">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      В Cordly с
                    </div>
                    <div className="text-xs text-zinc-200 mt-0.5">
                      {formatDate(popoutProfile.created_at)}
                    </div>
                  </div>
                  {friendshipWith(popoutProfile.id)?.status === "accepted" && (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        В друзьях с
                      </div>
                      <div className="text-xs text-zinc-200 mt-0.5">
                        {formatDate(friendshipWith(popoutProfile.id)?.created_at)}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {popoutProfile.id !== session.user.id ? (
                <>
                  {blockedIds.includes(popoutProfile.id) ? (
                    <div className="mt-3 rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2.5 text-xs text-rose-200">
                      🚫 Пользователь заблокирован — его сообщения, звонки и заявки скрыты.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 mt-3">
                      <button
                        onClick={() => {
                          setPopoutUserId(null);
                          setMode("dm");
                          setViewSaved(false);
                          setActiveDmUserId(popoutProfile.id);
                        }}
                        className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold transition"
                      >
                        💬 Написать сообщение
                      </button>
                      <button
                        onClick={() => {
                          setPopoutUserId(null);
                          void startDmCall(false, popoutProfile.id);
                        }}
                        className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 text-xs font-semibold transition"
                      >
                        📞 Позвонить
                      </button>
                    </div>
                  )}

                  {(() => {
                    const rel = friendshipWith(popoutProfile.id);
                    if (rel?.status === "accepted") {
                      return (
                        <div className="flex gap-2 mt-2">
                          <span className="flex-1 text-center px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-300 text-xs font-semibold">
                            ✓ В друзьях
                          </span>
                          <button
                            onClick={() => {
                              setPopoutUserId(null);
                              void removeFriendship(rel.id);
                            }}
                            className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 hover:text-rose-300 text-xs font-semibold transition"
                          >
                            Удалить из друзей
                          </button>
                        </div>
                      );
                    }
                    if (rel && rel.requester_id === session.user.id) {
                      return (
                        <button
                          onClick={() => void removeFriendship(rel.id)}
                          className="w-full mt-2 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 hover:text-rose-300 text-xs font-semibold transition"
                        >
                          Заявка отправлена — отменить?
                        </button>
                      );
                    }
                    if (rel) {
                      return (
                        <button
                          onClick={() => void respondFriendRequest(rel.id, true)}
                          className="w-full mt-2 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold transition"
                        >
                          Принять заявку в друзья
                        </button>
                      );
                    }
                    return (
                      <button
                        onClick={() => void sendFriendRequest(popoutProfile.id)}
                        className="w-full mt-2 px-3 py-2 rounded-xl bg-indigo-500/25 hover:bg-indigo-500/45 text-indigo-100 text-xs font-semibold transition"
                      >
                        👥 Добавить в друзья
                      </button>
                    );
                  })()}

                  {activeServer &&
                    friendIds.has(popoutProfile.id) &&
                    !serverMemberIds.has(popoutProfile.id) &&
                    popoutProfile.id !== activeServer.owner_id && (
                      <button
                        onClick={() => {
                          setPopoutUserId(null);
                          void addFriendToServer(popoutProfile.id);
                        }}
                        className="w-full mt-2 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold transition"
                      >
                        🏠 Добавить на сервер «{activeServer.name}»
                      </button>
                    )}

                  <div className="mt-4">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                      📝 Заметка о пользователе (видна только тебе)
                    </div>
                    <textarea
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      rows={2}
                      placeholder="Например: играет в Valorant, не любит голосовые после 23:00…"
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none resize-none"
                    />
                    <button
                      onClick={() => void saveNoteFor(popoutProfile.id)}
                      className="mt-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold transition"
                    >
                      Сохранить заметку
                    </button>
                  </div>

                  <button
                    onClick={() => void toggleBlockUser(popoutProfile.id)}
                    className={`w-full mt-3 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                      blockedIds.includes(popoutProfile.id)
                        ? "bg-white/[0.08] hover:bg-white/[0.15] text-zinc-200"
                        : "bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
                    }`}
                  >
                    {blockedIds.includes(popoutProfile.id)
                      ? "Разблокировать пользователя"
                      : "🚫 Заблокировать пользователя"}
                  </button>
                </>
              ) : (
                <div className="mt-3 space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Твой статус
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    {(["online", "idle", "dnd", "invisible"] as UserStatus[]).map(
                      (st) => (
                        <button
                          key={st}
                          onClick={() => void setMyStatus(st)}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                            me?.status === st
                              ? "bg-indigo-500/30 text-white ring-1 ring-indigo-400"
                              : "bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300"
                          }`}
                        >
                          <span className={`w-2.5 h-2.5 rounded-full ${STATUS_DOT[st]}`} />
                          {STATUS_LABEL[st]}
                        </button>
                      )
                    )}
                  </div>
                  <button
                    onClick={() => {
                      setPopoutUserId(null);
                      openProfile();
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold transition"
                  >
                    ⚙️ Изменить профиль и настройки
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* v6: Меню быстрого статуса */}
      {showStatusMenu && me && (
        <>
          <div
            className="fixed inset-0 z-[86]"
            onClick={() => setShowStatusMenu(false)}
          />
          <div className="fixed left-[80px] bottom-16 z-[87] w-72 max-w-[86vw] bg-[#111214] border border-white/10 rounded-2xl shadow-2xl p-2 text-sm text-zinc-200">
            <div className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
              Установить статус
            </div>
            {(["online", "idle", "dnd", "invisible"] as UserStatus[]).map((st) => (
              <button
                key={st}
                onClick={() => {
                  void setMyStatus(st);
                  setShowStatusMenu(false);
                }}
                className="w-full flex items-center gap-2.5 px-2 py-2 rounded-lg hover:bg-white/[0.07] text-left"
              >
                <span className={`w-3 h-3 rounded-full shrink-0 ${STATUS_DOT[st]}`} />
                <span className="flex-1">
                  <span className="block text-sm font-medium">{STATUS_LABEL[st]}</span>
                  <span className="block text-[11px] text-zinc-500">
                    {st === "online" && "Виден всем как «в сети»"}
                    {st === "idle" && "Нет на месте (жёлтая точка)"}
                    {st === "dnd" && "Звонки и сообщения без звука/уведомлений"}
                    {st === "invisible" && "Для всех ты серый — как офлайн"}
                  </span>
                </span>
                {me.status === st && <span className="text-indigo-300">✓</span>}
              </button>
            ))}
            <div className="px-2 pt-2 pb-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-1.5">
                Кастомный статус
              </div>
              <div className="flex gap-1.5 flex-wrap mb-2">
                {["🎮 Играю", "🎧 Слушаю музыку", "📚 Учусь", "💤 Отдыхаю", "⚽ Спорт", "🎨 Творю"].map(
                  (preset) => (
                    <button
                      key={preset}
                      onClick={() => setQuickCustomStatus(preset)}
                      className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px]"
                    >
                      {preset}
                    </button>
                  )
                )}
              </div>
              <input
                value={quickCustomStatus}
                onChange={(e) => setQuickCustomStatus(e.target.value)}
                placeholder="Своими словами… (пусто — убрать)"
                maxLength={60}
                className="w-full px-2.5 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
              />
              <button
                onClick={() => {
                  void setMyStatus(me.status, quickCustomStatus.trim());
                  setShowStatusMenu(false);
                }}
                className="w-full mt-2 px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold"
              >
                Сохранить статус
              </button>
            </div>
          </div>
        </>
      )}

      {/* v6: Управление сервером (роли, баннер, правила, эмодзи, баны, инвайты) */}
      {showServerManage && activeServer && (
        <div
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center z-[92] px-4"
          onClick={() => setShowServerManage(false)}
        >
          <div
            className="w-[580px] max-w-[95vw] max-h-[90vh] overflow-y-auto bg-[#1c1d24] text-white rounded-3xl p-6 border border-white/10 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center mb-1">
              <h3 className="text-lg font-bold flex-1">🎭 Управление сервером</h3>
              <button
                onClick={() => setShowServerManage(false)}
                className="text-zinc-400 hover:text-white px-1.5 text-lg"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-zinc-500 mb-4">
              «{activeServer.name}» · инвайт использован {activeServer.invite_uses ?? 0} раз
              {activeServer.invite_expires_at
                ? ` · истекает ${new Date(activeServer.invite_expires_at).toLocaleDateString("ru-RU")}`
                : ""}
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                  Баннер сервера (URL картинки)
                </label>
                <input
                  value={srvBannerUrl}
                  onChange={(e) => setSrvBannerUrl(e.target.value)}
                  placeholder="https://…"
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                />
                {srvBannerUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={srvBannerUrl} alt="" className="mt-2 w-full h-24 object-cover rounded-xl border border-white/10" />
                )}
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                  Приветствие новичкам
                </label>
                <textarea
                  value={srvWelcome}
                  onChange={(e) => setSrvWelcome(e.target.value)}
                  rows={2}
                  placeholder="👋 Добро пожаловать! Загляни в правила…"
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none resize-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                  Правила сервера
                </label>
                <textarea
                  value={srvRules}
                  onChange={(e) => setSrvRules(e.target.value)}
                  rows={3}
                  placeholder="1) Без спама…"
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Инвайт: макс. вступлений (0 = ∞)
                  </label>
                  <input
                    value={srvInviteMax}
                    onChange={(e) => setSrvInviteMax(e.target.value)}
                    inputMode="numeric"
                    placeholder="∞"
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Инвайт живёт дней (0 = ∞)
                  </label>
                  <input
                    value={srvInviteDays}
                    onChange={(e) => setSrvInviteDays(e.target.value)}
                    inputMode="numeric"
                    placeholder="∞"
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  />
                </div>
              </div>
              <button
                onClick={() => void saveServerManageSettings()}
                className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold"
              >
                Сохранить настройки сервера
              </button>
            </div>

            <div className="h-px bg-white/[0.07] my-5" />

            <h4 className="font-bold text-sm mb-2">Роли</h4>
            {(amServerOwner || hasPerm("manage_roles")) && (
              <div className="rounded-2xl bg-black/25 border border-white/[0.06] p-3 mb-3 space-y-2.5">
                <div className="flex gap-2">
                  <input
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    placeholder="Название роли (например, Модератор)"
                    className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  />
                  <input
                    type="color"
                    value={newRoleColor}
                    onChange={(e) => setNewRoleColor(e.target.value)}
                    className="w-11 h-10 rounded-xl bg-black/40 border border-white/10 cursor-pointer"
                    title="Цвет роли и ника"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {ROLE_PERMISSIONS.map((perm) => (
                    <label
                      key={perm.id}
                      className="flex items-start gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.04] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={newRolePerms.includes(perm.id)}
                        onChange={(e) =>
                          setNewRolePerms((prev) =>
                            e.target.checked
                              ? [...prev, perm.id]
                              : prev.filter((x) => x !== perm.id)
                          )
                        }
                        className="mt-0.5 accent-indigo-500"
                      />
                      <span>
                        <span className="block text-xs font-semibold">{perm.label}</span>
                        <span className="block text-[10px] text-zinc-500">{perm.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <button
                  onClick={() => void createRole()}
                  disabled={!newRoleName.trim()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/80 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold"
                >
                  + Создать роль
                </button>
              </div>
            )}
            <div className="space-y-1.5">
              {serverRoles.length === 0 && (
                <div className="text-xs text-zinc-500">Ролей пока нет (нужен upgrade_v6.sql и кнопка выше).</div>
              )}
              {serverRoles.map((role) => (
                <div
                  key={role.id}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.05]"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white/10"
                    style={{ background: role.color || "#71717a" }}
                  />
                  <span className="font-semibold text-sm flex-1 truncate" style={{ color: role.color || undefined }}>
                    {role.name}
                  </span>
                  <span className="text-[11px] text-zinc-500 truncate">
                    {(role.permissions ?? []).length === 0
                      ? "без прав"
                      : (role.permissions ?? []).includes("administrator")
                      ? "👑 администратор"
                      : `${(role.permissions ?? []).length} прав`}
                  </span>
                  {(amServerOwner || hasPerm("manage_roles")) && (
                    <button
                      title="Удалить роль"
                      onClick={() => void deleteRoleById(role.id)}
                      className="text-zinc-500 hover:text-rose-400 px-1 shrink-0"
                    >
                      🗑
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="h-px bg-white/[0.07] my-5" />

            <h4 className="font-bold text-sm mb-2">Кастомные эмодзи сервера</h4>
            {(amServerOwner || hasPerm("manage_server")) && (
              <div className="flex gap-2 mb-3">
                <input
                  value={emojiNameInput}
                  onChange={(e) => setEmojiNameInput(e.target.value)}
                  placeholder="имя_эмодзи"
                  className="w-36 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                />
                <input
                  value={emojiUrlInput}
                  onChange={(e) => setEmojiUrlInput(e.target.value)}
                  placeholder="https://ссылка-на-картинку…"
                  className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                />
                <button
                  onClick={() => void addServerEmoji()}
                  className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold shrink-0"
                >
                  Добавить
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {serverEmojis.length === 0 && (
                <span className="text-xs text-zinc-500">Эмодзи пока нет.</span>
              )}
              {serverEmojis.map((em) => (
                <span
                  key={em.id}
                  className="group flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg bg-white/[0.05] border border-white/[0.07] text-xs"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={em.url} alt="" className="w-6 h-6 rounded" />
                  :{em.name}:
                  {(amServerOwner || hasPerm("manage_server")) && (
                    <button
                      onClick={() => void deleteServerEmoji(em.id)}
                      className="text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition"
                    >
                      ✕
                    </button>
                  )}
                </span>
              ))}
            </div>

            <div className="h-px bg-white/[0.07] my-5" />

            <h4 className="font-bold text-sm mb-2">🚫 Забаненные — {serverBans.length}</h4>
            <div className="space-y-1.5">
              {serverBans.length === 0 && (
                <div className="text-xs text-zinc-500">Никого нет.</div>
              )}
              {serverBans.map((ban) => {
                const bp = getProfile(ban.user_id);
                return (
                  <div
                    key={ban.id}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-rose-500/[0.07] border border-rose-400/15"
                  >
                    <span className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-white overflow-hidden shrink-0" style={{ background: bp?.avatar_color ?? "#6366f1" }}>
                      {bp?.avatar_url ? (
                        <img src={bp.avatar_url} alt="" className="w-full h-full object-cover" />
                      ) : (
                        (bp?.display_name ?? "?")[0].toUpperCase()
                      )}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold truncate">{bp?.display_name ?? ban.user_id.slice(0, 8)}</span>
                      <span className="block text-[10px] text-zinc-500">
                        @{bp?.username ?? ""} · {ban.created_at ? formatDate(ban.created_at) : ""}
                      </span>
                    </span>
                    {(amServerOwner || hasPerm("ban_members")) && (
                      <button
                        onClick={() => void unbanUserById(ban.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-emerald-500/25 hover:text-emerald-200 text-xs font-semibold shrink-0 transition"
                      >
                        Разбанить
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="h-px bg-white/[0.07] my-5" />

            <h4 className="font-bold text-sm mb-2">🛡 Верификация новичков</h4>
            <select
              value={srvVerification}
              onChange={(e) => {
                const lvl = e.target.value;
                setSrvVerification(lvl);
                if (!activeServerForMod) return;
                void (async () => {
                  const { error } = await supabase
                    .from("servers")
                    .update({ verification_level: parseInt(lvl, 10) || 0 })
                    .eq("id", activeServerForMod.id);
                  if (error) {
                    notify(`Верификация не сохранилась: ${error.message}`);
                  } else {
                    setServers((prev) =>
                      prev.map((s) =>
                        s.id === activeServerForMod.id
                          ? {
                              ...s,
                              verification_level: parseInt(lvl, 10) || 0,
                            }
                          : s
                      )
                    );
                    notify("Верификация обновлена 🛡", "ok");
                  }
                })();
              }}
              className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none [color-scheme:dark]"
            >
              <option value="0">0 — все могут писать сразу</option>
              <option value="1">1 — писать могут участники старше 7 дней</option>
              <option value="2">
                2 — писать могут участники старше 30 дней
              </option>
            </select>
            <p className="text-[11px] text-zinc-500 mt-1.5">
              Владелец и администраторы проходят проверку всегда.
            </p>

            <div className="h-px bg-white/[0.07] my-5" />

            <h4 className="font-bold text-sm mb-2">🗓 События сервера</h4>
            <div className="space-y-2 mb-3">
              <input
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="Название события (турнир, киновечер…)"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
              />
              <div className="flex gap-2">
                <input
                  type="datetime-local"
                  value={eventWhen}
                  onChange={(e) => setEventWhen(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none [color-scheme:dark]"
                />
                <button
                  onClick={() => void createServerEvent()}
                  className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold shrink-0 transition active:scale-95"
                >
                  Создать
                </button>
              </div>
              <input
                value={eventDesc}
                onChange={(e) => setEventDesc(e.target.value)}
                placeholder="Описание (необязательно)"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
              />
              <p className="text-[11px] text-zinc-500">
                Тебе придёт напоминание за 15 минут до начала.
              </p>
            </div>
            <div className="space-y-1.5">
              {serverEvents.length === 0 && (
                <div className="text-xs text-zinc-500">Событий пока нет.</div>
              )}
              {serverEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-indigo-500/[0.07] border border-indigo-400/15"
                >
                  <span className="text-lg shrink-0">📅</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold truncate">
                      {ev.title}
                    </span>
                    <span className="block text-[10px] text-zinc-500">
                      {new Date(ev.starts_at).toLocaleString("ru-RU")}
                      {ev.description ? ` · ${ev.description}` : ""}
                    </span>
                  </span>
                  {(ev.created_by === me?.id ||
                    amServerOwner ||
                    hasPerm("manage_server")) && (
                    <button
                      onClick={() => void deleteServerEvent(ev.id)}
                      title="Удалить событие"
                      className="px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-rose-500/25 hover:text-rose-200 text-xs font-semibold shrink-0 transition"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="h-px bg-white/[0.07] my-5" />

            <h4 className="font-bold text-sm mb-2">🔗 Вебхуки</h4>
            <p className="text-[11px] text-zinc-500 mb-2 leading-relaxed">
              Вебхук постит сообщения в канал от внешних сервисов: сделай POST
              на URL вебхука с JSON{" "}
              <code className="bg-black/40 px-1 rounded">
                {`{"content": "текст", "username": "имя"}`}
              </code>
              .
            </p>
            <div className="flex gap-2 mb-2">
              <input
                value={webhookName}
                onChange={(e) => setWebhookName(e.target.value)}
                placeholder="Имя вебхука"
                className="w-36 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none shrink-0"
              />
              <select
                value={webhookChannelId}
                onChange={(e) => setWebhookChannelId(e.target.value)}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none [color-scheme:dark]"
              >
                <option value="">Выбери текстовый канал…</option>
                {textChannels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => void createWebhook()}
                className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold shrink-0 transition active:scale-95"
              >
                Создать
              </button>
            </div>
            {lastWebhookUrl && (
              <div className="mb-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-200 break-all">
                URL вебхука (скопируй сейчас):{" "}
                <code className="font-mono">{lastWebhookUrl}</code>{" "}
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(lastWebhookUrl);
                    notify("URL скопирован", "ok");
                  }}
                  className="ml-1 px-1.5 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-semibold"
                >
                  📋
                </button>
              </div>
            )}
            <div className="space-y-1.5">
              {webhooksList.length === 0 && (
                <div className="text-xs text-zinc-500">Вебхуков пока нет.</div>
              )}
              {webhooksList.map((w) => {
                const url = `${getPublicOrigin()}/api/webhook/${w.token}`;
                const chName =
                  channels.find((c) => c.id === w.channel_id)?.name ?? "канал";
                return (
                  <div
                    key={w.id}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-emerald-500/[0.06] border border-emerald-400/15"
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold truncate">
                        {w.name} · #{chName}
                      </span>
                      <span className="block text-[10px] text-zinc-500 truncate font-mono">
                        {url}
                      </span>
                    </span>
                    <button
                      onClick={() => {
                        void navigator.clipboard?.writeText(url);
                        notify("URL скопирован", "ok");
                      }}
                      title="Копировать URL"
                      className="px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.15] text-xs font-semibold shrink-0 transition"
                    >
                      📋
                    </button>
                    <button
                      onClick={() => void deleteWebhook(w.id)}
                      title="Удалить вебхук"
                      className="px-2 py-1 rounded-lg bg-white/[0.07] hover:bg-rose-500/25 hover:text-rose-200 text-xs font-semibold shrink-0 transition"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="h-px bg-white/[0.07] my-5" />

            <h4 className="font-bold text-sm mb-2">📜 Журнал аудита</h4>
            <div className="space-y-1.5">
              {auditList.length === 0 && (
                <div className="text-xs text-zinc-500">
                  Пока пусто. Кики, баны и удаления сообщений появятся здесь.
                </div>
              )}
              {auditList.map((a) => {
                const actor = a.actor_id ? getProfile(a.actor_id) : undefined;
                return (
                  <div
                    key={a.id}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.06] text-xs"
                  >
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white overflow-hidden shrink-0"
                      style={{ background: actor?.avatar_color ?? "#6366f1" }}
                    >
                      {actor?.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={actor.avatar_url}
                          alt=""
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        (actor?.display_name ?? "?")[0].toUpperCase()
                      )}
                    </span>
                    <span className="flex-1 min-w-0 text-zinc-300">
                      <span className="font-semibold text-white">
                        {actor?.display_name ?? "—"}
                      </span>{" "}
                      {AUDIT_LABELS[a.action] ?? a.action}
                      {a.target_name && (
                        <span className="text-zinc-400">
                          {" "}
                          → {a.target_name}
                        </span>
                      )}
                      {a.action === "delete_message" && a.details && (
                        <span className="block text-[10px] text-zinc-500 truncate">
                          «{a.details}»
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-zinc-500 shrink-0">
                      {new Date(a.created_at).toLocaleString("ru-RU")}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* v6: Управление участником сервера */}
      {memberManageUserId && memberManageProfile && activeServer && (
        <div
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center z-[93] px-4"
          onClick={() => setMemberManageUserId(null)}
        >
          <div
            className="w-96 max-w-[94vw] bg-[#1c1d24] text-white rounded-3xl p-5 border border-white/10 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-4">
              <div
                className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-white overflow-hidden shrink-0"
                style={{ background: memberManageProfile.avatar_color }}
              >
                {memberManageProfile.avatar_url ? (
                  <img src={memberManageProfile.avatar_url} alt="" className="w-full h-full object-cover" />
                ) : (
                  memberManageProfile.display_name[0]?.toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-bold truncate">
                  {memberNickname(memberManageProfile.id) ?? memberManageProfile.display_name}
                </div>
                <div className="text-xs text-zinc-500 truncate">@{memberManageProfile.username}</div>
              </div>
              <button onClick={() => setMemberManageUserId(null)} className="text-zinc-400 hover:text-white px-1 text-lg">✕</button>
            </div>

            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1.5">
              Роль на сервере
            </label>
            <select
              value={memberManageRow?.role_id ?? ""}
              disabled={!amServerOwner && !hasPerm("manage_roles") && !hasPerm("administrator")}
              onChange={(e) =>
                void updateMemberRow(
                  memberManageProfile.id,
                  { role_id: e.target.value || null },
                  "Роль не применилась"
                )
              }
              className="w-full px-3 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none mb-4 disabled:opacity-50"
            >
              <option value="">Без роли (@everyone)</option>
              {serverRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>

            <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1.5">
              Серверный ник (виден вместо имени на этом сервере)
            </label>
            <div className="flex gap-2 mb-4">
              <input
                key={`${memberManageProfile.id}-${memberManageRow?.nickname ?? ""}`}
                id="member-nick-input"
                defaultValue={memberManageRow?.nickname ?? ""}
                placeholder={memberManageProfile.display_name}
                className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
              />
              <button
                onClick={() => {
                  const val = (
                    document.getElementById("member-nick-input") as HTMLInputElement | null
                  )?.value ?? "";
                  void updateMemberRow(
                    memberManageProfile.id,
                    { nickname: val.trim() },
                    "Ник не сохранился"
                  );
                }}
                className="px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold"
              >
                Сохранить
              </button>
            </div>

            {(amServerOwner || hasPerm("mute_members") || hasPerm("administrator")) && (
              <div className="mb-4">
                <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1.5">
                  Тайм-аут (мут в текстовых каналах)
                </label>
                {memberMutedFor(memberManageProfile.id) ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-amber-300 flex-1">
                      🔇 Замьючен до{" "}
                      {memberMutedFor(memberManageProfile.id)?.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                    <button
                      onClick={() =>
                        void updateMemberRow(
                          memberManageProfile.id,
                          { muted_until: null },
                          "Мут не снялся"
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 text-xs font-semibold"
                    >
                      Снять мут
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    {[
                      { label: "10 мин", min: 10 },
                      { label: "1 час", min: 60 },
                      { label: "24 часа", min: 1440 },
                    ].map((d) => (
                      <button
                        key={d.min}
                        onClick={() =>
                          void updateMemberRow(
                            memberManageProfile.id,
                            {
                              muted_until: new Date(
                                Date.now() + d.min * 60 * 1000
                              ).toISOString(),
                            },
                            "Мут не сработал"
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 text-amber-200 text-xs font-semibold"
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-2 pt-1 border-t border-white/[0.07]">
              {(amServerOwner || hasPerm("kick_members") || hasPerm("administrator")) && (
                <button
                  onClick={() => void kickMember(memberManageProfile.id)}
                  className="flex-1 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-amber-500/25 hover:text-amber-200 text-xs font-semibold transition"
                >
                  Кикнуть
                </button>
              )}
              {(amServerOwner || hasPerm("ban_members") || hasPerm("administrator")) && (
                <button
                  onClick={() => void banMemberUser(memberManageProfile.id)}
                  className="flex-1 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 text-xs font-semibold transition"
                >
                  🚫 Забанить
                </button>
              )}
              <button
                onClick={() => setMemberManageUserId(null)}
                className="flex-1 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold transition"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      {/* v6: Групповой звонок — выбор друзей */}
      {showGroupCall && (
        <div
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center z-[92] px-4"
          onClick={() => setShowGroupCall(false)}
        >
          <div
            className="w-[420px] max-w-[94vw] max-h-[86vh] flex flex-col bg-[#1c1d24] text-white rounded-3xl p-6 border border-white/10 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-1">📞 Групповой звонок</h3>
            <p className="text-xs text-zinc-400 mb-4 leading-relaxed">
              Выбери друзей — каждый получит входящий звонок. Все будете в одной
              голосовой комнате (mesh тянет до ~5 человек с хорошей сетью).
            </p>
            <div className="overflow-y-auto space-y-1.5 pr-1">
              {profiles.filter((pp) => friendIds.has(pp.id)).length === 0 && (
                <div className="text-sm text-zinc-500 py-4 text-center">
                  Пока нет друзей. Добавь кого-нибудь во вкладке «Друзья».
                </div>
              )}
              {profiles
                .filter((pp) => friendIds.has(pp.id))
                .map((pp) => {
                  const checked = groupSelected.includes(pp.id);
                  return (
                    <button
                      key={pp.id}
                      onClick={() =>
                        setGroupSelected((prev) =>
                          checked
                            ? prev.filter((x) => x !== pp.id)
                            : [...prev, pp.id]
                        )
                      }
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition ${
                        checked
                          ? "border-emerald-400/50 bg-emerald-500/10"
                          : "border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.06]"
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center text-[11px] shrink-0 ${
                          checked
                            ? "bg-emerald-500 border-emerald-400 text-white"
                            : "border-zinc-500 text-transparent"
                        }`}
                      >
                        ✓
                      </span>
                      <span
                        className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white overflow-hidden shrink-0"
                        style={{ background: pp.avatar_color }}
                      >
                        {pp.avatar_url ? (
                          <img src={pp.avatar_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          pp.display_name[0]?.toUpperCase()
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-sm truncate">{pp.display_name}</span>
                        <span className="block text-[11px] text-zinc-500 truncate">
                          {STATUS_LABEL[pp.status]}
                          {pp.custom_status ? ` · ${pp.custom_status}` : ""}
                        </span>
                      </span>
                    </button>
                  );
                })}
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setShowGroupCall(false)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-sm font-semibold"
              >
                Отмена
              </button>
              <button
                disabled={groupSelected.length === 0}
                onClick={() => void startGroupCall(groupSelected)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-sm font-semibold"
              >
                📞 Позвонить ({groupSelected.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* v6: Быстрый переход Ctrl+K */}
      {showQuickSwitch && (
        <div
          className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-start justify-center z-[94] px-4 pt-[10vh]"
          onClick={() => setShowQuickSwitch(false)}
        >
          <div
            className="w-[540px] max-w-[95vw] bg-[#1c1d24] text-white rounded-3xl border border-white/10 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              autoFocus
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="Куда переходим? Канал или друг по имени… (Ctrl+K)"
              className="w-full px-5 py-4 bg-transparent text-sm outline-none border-b border-white/[0.07]"
            />
            <div className="max-h-[50vh] overflow-y-auto p-2">
              {textChannels
                .filter((c) =>
                  c.name.toLowerCase().includes(quickQuery.toLowerCase())
                )
                .map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setShowQuickSwitch(false);
                      setQuickQuery("");
                      setMode("server");
                      setViewSaved(false);
                      setActiveChannelId(c.id);
                      setViewVoiceStage(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/[0.06] text-left text-sm"
                  >
                    <span className="text-zinc-500">#</span>
                    <span className="truncate flex-1">{c.name}</span>
                    <span className="text-[10px] text-zinc-600">
                      {c.category || "канал"}
                    </span>
                  </button>
                ))}
              {profiles
                .filter(
                  (pp) =>
                    pp.id !== session.user.id &&
                    (pp.display_name
                      .toLowerCase()
                      .includes(quickQuery.toLowerCase()) ||
                      pp.username
                        .toLowerCase()
                        .includes(quickQuery.toLowerCase()))
                )
                .slice(0, 12)
                .map((pp) => (
                  <button
                    key={pp.id}
                    onClick={() => {
                      setShowQuickSwitch(false);
                      setQuickQuery("");
                      setMode("dm");
                      setViewSaved(false);
                      setActiveDmUserId(pp.id);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/[0.06] text-left text-sm"
                  >
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white overflow-hidden shrink-0"
                      style={{ background: pp.avatar_color }}
                    >
                      {pp.avatar_url ? (
                        <img src={pp.avatar_url} alt="" className="w-full h-full object-cover" />
                      ) : (
                        pp.display_name[0]?.toUpperCase()
                      )}
                    </span>
                    <span className="truncate flex-1">{pp.display_name}</span>
                    <span className="text-[10px] text-zinc-600 flex items-center gap-1">
                      <span className={`w-2 h-2 rounded-full ${STATUS_DOT[pp.status]}`} />
                      {STATUS_LABEL[pp.status]}
                    </span>
                  </button>
                ))}
              {quickQuery.trim() &&
                textChannels.filter((c) =>
                  c.name.toLowerCase().includes(quickQuery.toLowerCase())
                ).length === 0 &&
                profiles.filter(
                  (pp) =>
                    pp.id !== session.user.id &&
                    pp.display_name
                      .toLowerCase()
                      .includes(quickQuery.toLowerCase())
                ).length === 0 && (
                  <div className="text-center text-sm text-zinc-500 py-6">
                    Ничего не нашлось по «{quickQuery}»
                  </div>
                )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Full-screen Discord Settings */}
      {showProfileModal && me && (
        <SettingsModal
          me={me}
          dark={dark}
          setDark={setDark}
          onClose={() => setShowProfileModal(false)}
          onSignOut={handleSignOut}
          onSaveProfile={async (patch) => {
            const { data, error } = await supabase
              .from("profiles")
              .update(patch)
              .eq("id", me.id)
              .select()
              .single();
            if (error) {
              notify(`Ошибка профиля: ${error.message}`);
              return;
            }
            if (data) {
              setMe(data as Profile);
              setProfiles((prev) =>
                prev.map((p) => (p.id === data.id ? (data as Profile) : p))
              );
              notify("Настройки сохранены!", "ok");
            }
            setShowProfileModal(false);
          }}
        />
      )}
    </div>
  );
}
