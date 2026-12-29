"use client";

import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type {
  Channel,
  DirectMessage,
  Friendship,
  Message,
  Profile,
  ReactionsMap,
  Server,
  ServerMember,
  UserStatus,
} from "@/types/db";
import {
  VoiceConnection,
  VoiceStage,
  type VoiceMemberInfo,
} from "@/components/VoicePanel";
import { SettingsModal } from "@/components/SettingsModal";
import { sounds } from "@/lib/sounds";

const EMOJIS = ["😀", "😂", "🔥", "❤️", "🚀", "👍", "👀", "🎉", "😮", "😢", "💯", "✅", "⚡", "🤝", "😎", "🤔", "🧠", "🎮"];
const QUICK_REACTIONS = ["👍", "❤️", "🔥", "😂", "🚀"];
const AVATAR_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899"];

const STATUS_DOT: Record<UserStatus, string> = {
  online: "bg-emerald-400",
  idle: "bg-amber-400",
  dnd: "bg-rose-500",
  invisible: "bg-zinc-500",
};

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(str: string) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMarkdown(raw: string) {
  let s = escapeHtml(raw);
  s = s.replace(
    /`([^`]+)`/g,
    '<code class="bg-white/10 px-1.5 py-0.5 rounded-md font-mono text-[13px]">$1</code>'
  );
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  s = s.replace(
    /@([A-Za-zА-Яа-я0-9_]+)/g,
    '<span class="bg-indigo-500/25 text-indigo-200 px-1 rounded font-medium">@$1</span>'
  );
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
  const [viewVoiceStage, setViewVoiceStage] = useState(false);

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
  const profilesRef = useRef<Profile[]>([]);
  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);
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
      if (srvList && srvList.length > 0) {
        const list = srvList as Server[];
        setServers(list);

        // Auto-join server from ?invite=CODE (серверы приватные:
        // сначала находим по коду через RPC, затем вступаем как участник)
        const params = new URLSearchParams(window.location.search);
        const invite = params.get("invite");
        if (invite) {
          window.history.replaceState({}, "", window.location.pathname);
          const { data: rpcData } = await supabase.rpc("server_by_invite", {
            code: invite,
          });
          const viaRpc = (rpcData?.[0] as Server | undefined) ?? null;
          const target =
            viaRpc ?? list.find((s) => s.invite_code === invite) ?? null;
          if (target) {
            // Вступаем в сервер (если v3 ещё не применён — тихо игнорируем ошибку)
            await supabase
              .from("server_members")
              .insert({ server_id: target.id, user_id: session.user.id });
            if (!list.some((s) => s.id === target.id)) {
              setServers((prev) =>
                prev.some((s) => s.id === target.id) ? prev : [...prev, target]
              );
            }
            setMode("server");
            setActiveServerId(target.id);
            notify(`Вы вступили на сервер «${target.name}»`, "ok");
            return;
          }
        }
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
                ? { ...m, content: u.content, edited: u.edited, reactions: u.reactions }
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
            prev.map((m) => (m.id === row.id ? { ...m, reactions: row.reactions } : m))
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
          },
        });
        if (error) throw error;
        setAuthInfo("Аккаунт создан! Можно входить.");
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

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !session?.user) return;
    e.target.value = "";
    const url = await uploadChatImage(file);
    if (!url) return;

    if (mode === "dm" && activeDmUserId) {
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

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    let text = msgText.trim();
    if (!text || !session?.user) return;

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
    await supabase.auth.signOut();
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
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 mx-auto mb-4 flex items-center justify-center font-black text-xl text-white shadow-lg shadow-indigo-500/30">
            C
          </div>
          <h1 className="text-2xl font-bold text-center text-white mb-1">Cordly</h1>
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
  const textChannels = channels.filter((c) => c.type === "text");
  const voiceChannels = channels.filter((c) => c.type === "voice");

  const filteredMessages = searchQuery.trim()
    ? messages.filter((m) =>
        m.content.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : messages;

  const getProfile = (id: string) => profiles.find((p) => p.id === id);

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
            setViewVoiceStage(false);
          }}
          className={`w-11 h-11 rounded-2xl flex items-center justify-center text-lg transition-all ${
            mode === "dm"
              ? "bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30"
              : dark
              ? "bg-white/[0.06] text-zinc-300 hover:bg-indigo-500 hover:text-white"
              : "bg-white text-zinc-700 hover:bg-indigo-500 hover:text-white"
          }`}
        >
          💬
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
            className={`w-11 h-11 font-bold text-xs transition-all flex items-center justify-center ${
              mode === "server" && s.id === activeServerId
                ? "rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30"
                : dark
                ? "rounded-3xl bg-white/[0.06] text-zinc-200 hover:rounded-2xl hover:bg-indigo-500 hover:text-white"
                : "rounded-3xl bg-white text-zinc-800 hover:rounded-2xl hover:bg-indigo-500 hover:text-white"
            }`}
          >
            {s.short || s.name.slice(0, 2).toUpperCase()}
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
                title="Создать канал"
                onClick={() => setShowChannelModal(true)}
                className="text-zinc-400 hover:text-white text-lg px-1 leading-none"
              >
                +
              </button>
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
              {profiles.filter(
                (p) => p.id !== session.user.id && friendIds.has(p.id)
              ).length === 0 && (
                <div className="px-2.5 py-3 text-xs text-zinc-500 leading-relaxed">
                  Пока нет друзей. Открой «Друзья» → «Добавить в друзья» и отправь заявку по имени пользователя.
                </div>
              )}
              {profiles
                .filter((p) => p.id !== session.user.id && friendIds.has(p.id))
                .map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setActiveDmUserId(p.id);
                      setMobileMenu(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm text-left transition ${
                      p.id === activeDmUserId
                        ? "bg-indigo-500/20 text-white"
                        : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                    }`}
                  >
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 relative overflow-hidden"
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
                    <span className="truncate">{p.display_name}</span>
                  </button>
                ))}
            </div>
          ) : (
            <>
              {textChannels.length > 0 && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-2 mb-1.5">
                    Текстовые
                  </div>
                  {textChannels.map((c) => (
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
                      <span className="truncate">{c.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {voiceChannels.length > 0 && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 px-2 mb-1.5">
                    Голосовые
                  </div>
                  {voiceChannels.map((c) => {
                    const isJoined = activeVoiceChannel?.id === c.id;
                    return (
                      <div key={c.id} className="mb-1">
                        <button
                          onClick={() => {
                            if (isJoined) {
                              setViewVoiceStage(true);
                            } else {
                              sounds.joinVoice();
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
                        {isJoined && voiceMembers.length > 0 && (
                          <div className="mt-1 ml-6 space-y-1">
                            {voiceMembers.map((vm) => {
                              const prof = getProfile(vm.identity);
                              // При дефене анимация речи не должна светиться
                              const speaking = !voiceDeafened && vm.isSpeaking;
                              return (
                                <div
                                  key={vm.identity}
                                  className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-white/[0.04]"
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
                                      (vm.name || "?")[0].toUpperCase()
                                    )}
                                  </div>
                                  <span
                                    className={`text-xs truncate ${
                                      speaking
                                        ? "text-white font-medium"
                                        : "text-zinc-400"
                                    }`}
                                  >
                                    {vm.name}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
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
                className={`w-2.5 h-2.5 rounded-full absolute -right-0.5 -bottom-0.5 border-2 border-[#0d0e12] ${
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
          <span className="font-bold text-sm truncate">
            {mode === "dm"
              ? activeDmUser?.display_name ?? "Выберите собеседника"
              : activeChannel?.name ?? "Создайте сервер"}
          </span>
          <div className="flex-1" />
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
                  deafened={voiceDeafened}
                  setDeafened={setVoiceDeafened}
                  micMuted={voiceMuted}
                  setMicMuted={setVoiceMuted}
                  onMembersChange={setVoiceMembers}
                  avatarMap={Object.fromEntries(
                    profiles.map((p) => [p.id, p.avatar_url])
                  )}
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

          <section className={`${viewVoiceStage && activeVoiceChannel ? "hidden" : "flex"} flex-1 flex-col min-w-0`}>
            {mode === "dm" && !activeDmUserId ? (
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
                                        <div className="font-semibold text-sm truncate">{p.display_name}</div>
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
                        if (p.id === session.user.id || !friendIds.has(p.id)) return false;
                        if (friendsTab === "online" && p.status === "invisible") return false;
                        return p.display_name.toLowerCase().includes(friendSearch.toLowerCase());
                      }).length
                    }
                  </div>

                  <div className="divide-y divide-white/[0.06]">
                    {profiles
                      .filter((p) => {
                        if (p.id === session.user.id || !friendIds.has(p.id)) return false;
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
                              className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 relative overflow-hidden"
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
                              onClick={() => setActiveDmUserId(p.id)}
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
              {mode === "dm" ? (
                dms.length === 0 ? (
                  <div className="text-sm text-zinc-500 p-6 text-center">
                    Начните личный диалог!
                  </div>
                ) : (
                  dms.map((m) => {
                    const author = getProfile(m.sender_id);
                    const reactEntries = Object.entries(m.reactions ?? {}).filter(
                      ([, arr]) => arr.length > 0
                    );
                    return (
                      <div key={m.id} className="group flex gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.04] relative">
                        <div
                          className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm text-white shrink-0 mt-0.5 overflow-hidden"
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
                          </div>
                          {m.content && (
                            <div
                              className="text-sm break-words whitespace-pre-wrap"
                              dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }}
                            />
                          )}
                          {m.image_url && (
                            <a href={m.image_url} target="_blank" rel="noreferrer">
                              <img src={m.image_url} alt="" className="mt-2 max-w-xs max-h-64 rounded-xl border border-white/10" />
                            </a>
                          )}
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
                filteredMessages.map((m) => {
                  const author = m.profiles ?? getProfile(m.author_id);
                  const isMine = m.author_id === session.user.id;
                  const reactEntries = Object.entries(m.reactions ?? {}).filter(
                    ([, arr]) => arr.length > 0
                  );
                  return (
                    <div
                      key={m.id}
                      className="group flex gap-3 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.04] relative transition"
                    >
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm text-white shrink-0 mt-0.5 overflow-hidden"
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
                          {m.edited && <span className="text-[10px] text-zinc-500">(ред.)</span>}
                        </div>
                        {m.content && (
                          <div
                            className="text-sm break-words whitespace-pre-wrap leading-relaxed"
                            dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }}
                          />
                        )}
                        {m.image_url && (
                          <a href={m.image_url} target="_blank" rel="noreferrer">
                            <img
                              src={m.image_url}
                              alt=""
                              className="mt-2 max-w-xs max-h-64 rounded-xl border border-white/10"
                            />
                          </a>
                        )}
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

            <form onSubmit={handleSendMessage} className="p-4 pt-2 relative">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleImagePick}
              />
              {showEmoji && (
                <div className="absolute bottom-16 left-4 bg-[#1c1d24] border border-white/10 rounded-2xl p-2 grid grid-cols-6 gap-1 shadow-2xl z-20">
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
                <input
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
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
            </form>
            </>
            )}
          </section>

          {/* Members */}
          {showMembers && (
            <aside className={`hidden md:block w-52 shrink-0 ${bgSide} p-3 overflow-y-auto border-l ${borderCol}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 mb-2">
                Участники — {profiles.length}
              </div>
              <div className="space-y-1">
                {profiles.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      if (p.id !== session.user.id) {
                        setMode("dm");
                        setActiveDmUserId(p.id);
                      }
                    }}
                    className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-white/[0.05] text-left transition"
                  >
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 relative overflow-hidden"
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
                    <div className="min-w-0">
                      <div className="text-sm truncate">{p.display_name}</div>
                      {p.custom_status && (
                        <div className="text-[10px] text-zinc-500 truncate">{p.custom_status}</div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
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
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none mb-4"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowChannelModal(false)} className="px-3 py-1.5 text-sm text-zinc-400">Отмена</button>
              <button onClick={handleCreateChannel} className="px-4 py-1.5 text-sm rounded-xl bg-indigo-500 hover:bg-indigo-400 font-semibold">Создать</button>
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
