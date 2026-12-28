"use client";

import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type { Channel, Message, Profile, Server, UserStatus } from "@/types/db";
import { VoicePanel } from "@/components/VoicePanel";

const EMOJIS = ["😀", "😂", "🔥", "❤️", "🚀", "👍", "👀", "🎉", "😮", "😢", "💯", "✅", "⚡", "🤝", "😎", "🤔", "🧠", "🎮"];
const AVATAR_COLORS = ["#5865f2", "#23a55a", "#f0b232", "#f23f43", "#9b59b6", "#1abc9c", "#e67e22"];

const STATUS_DOT: Record<UserStatus, string> = {
  online: "bg-[#23a55a]",
  idle: "bg-[#f0b232]",
  dnd: "bg-[#f23f43]",
  invisible: "bg-[#80848e]",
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
    '<code class="bg-black/30 px-1.5 py-0.5 rounded font-mono text-[13px]">$1</code>'
  );
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  s = s.replace(
    /@([A-Za-zА-Яа-я0-9_]+)/g,
    '<span class="bg-[#5865f2]/25 text-[#dee0fc] px-1 rounded font-medium">@$1</span>'
  );
  s = s.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noreferrer" class="text-[#00a8fc] hover:underline">$1</a>'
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
  const [toastError, setToastError] = useState<string | null>(null);

  // App data
  const [me, setMe] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [servers, setServers] = useState<Server[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);

  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [activeVoiceChannel, setActiveVoiceChannel] = useState<Channel | null>(null);

  const [msgText, setMsgText] = useState("");
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState<string | null>(null);

  // Modals
  const [showServerModal, setShowServerModal] = useState(false);
  const [showChannelModal, setShowChannelModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [newServerName, setNewServerName] = useState("");
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelType, setNewChannelType] = useState<"text" | "voice">("text");
  const [profName, setProfName] = useState("");
  const [profStatus, setProfStatus] = useState<UserStatus>("online");
  const [profCustom, setProfCustom] = useState("");
  const [profColor, setProfColor] = useState("#5865f2");

  const bottomRef = useRef<HTMLDivElement>(null);

  const showError = (msg: string) => {
    setToastError(msg);
    setTimeout(() => setToastError((cur) => (cur === msg ? null : cur)), 6000);
  };

  // Ensure profile exists in public.profiles (prevents FK error on server creation)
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
      showError(
        `Не удалось создать профиль (выполните supabase/schema.sql в SQL Editor): ${error.message}`
      );
      return null;
    }
    return created as Profile;
  };

  // 1. Auth session listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  // 2. Load initial data
  useEffect(() => {
    if (!session?.user) {
      setMe(null);
      setServers([]);
      setChannels([]);
      setMessages([]);
      return;
    }

    (async () => {
      const myProf = await ensureProfile(session);
      if (myProf) setMe(myProf);

      const [{ data: allProfiles, error: pErr }, { data: srvList, error: sErr }] =
        await Promise.all([
          supabase.from("profiles").select("*").order("display_name"),
          supabase.from("servers").select("*").order("created_at"),
        ]);

      if (pErr) showError(`Ошибка загрузки профилей: ${pErr.message}`);
      if (sErr) showError(`Ошибка загрузки серверов: ${sErr.message}`);

      if (allProfiles) setProfiles(allProfiles as Profile[]);
      if (srvList && srvList.length > 0) {
        setServers(srvList as Server[]);
        setActiveServerId((prev) => prev ?? srvList[0].id);
      }
    })();
  }, [session]);

  // 3. Load channels
  useEffect(() => {
    if (!session?.user || !activeServerId) {
      setChannels([]);
      return;
    }
    (async () => {
      const { data, error } = await supabase
        .from("channels")
        .select("*")
        .eq("server_id", activeServerId)
        .order("position")
        .order("created_at");
      if (error) showError(`Ошибка загрузки каналов: ${error.message}`);
      const list = (data ?? []) as Channel[];
      setChannels(list);
      const firstText = list.find((c) => c.type === "text");
      setActiveChannelId(firstText ? firstText.id : null);
    })();
  }, [session, activeServerId]);

  // 4. Messages + Realtime
  useEffect(() => {
    if (!session?.user || !activeChannelId) {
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
      if (error) showError(`Ошибка загрузки сообщений: ${error.message}`);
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
        async (payload) => {
          const newRow = payload.new as Message;
          const { data: author } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", newRow.author_id)
            .maybeSingle();
          setMessages((prev) => {
            if (prev.some((m) => m.id === newRow.id)) return prev;
            return [...prev, { ...newRow, profiles: author as Profile | null }];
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
          const updated = payload.new as Message;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === updated.id
                ? { ...m, content: updated.content, edited: updated.edited }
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
  }, [session, activeChannelId]);

  // 5. Realtime servers & channels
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
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, [session, activeServerId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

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
        setAuthInfo(
          "Аккаунт создан! Если включено подтверждение email — проверьте почту, иначе можно сразу войти."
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

    const { data: srv, error } = await supabase
      .from("servers")
      .insert({
        name,
        short: name.slice(0, 2).toUpperCase(),
        owner_id: session.user.id,
      })
      .select()
      .single();

    if (error) {
      showError(`Не удалось создать сервер: ${error.message}`);
      return;
    }

    if (srv) {
      const { error: chErr } = await supabase.from("channels").insert([
        {
          server_id: srv.id,
          name: "general",
          type: "text",
          topic: "Общий чат",
          position: 0,
        },
        {
          server_id: srv.id,
          name: "Общий голосовой",
          type: "voice",
          position: 1,
        },
      ]);
      if (chErr) showError(`Ошибка создания каналов: ${chErr.message}`);

      setServers((prev) =>
        prev.some((s) => s.id === srv.id) ? prev : [...prev, srv as Server]
      );
      setActiveServerId(srv.id);
    }
    setNewServerName("");
    setShowServerModal(false);
  };

  const handleDeleteServer = async () => {
    if (!activeServer || !session?.user) return;
    if (activeServer.owner_id !== session.user.id) return;
    if (!confirm(`Удалить сервер «${activeServer.name}» и все его каналы?`)) return;
    const { error } = await supabase
      .from("servers")
      .delete()
      .eq("id", activeServer.id);
    if (error) showError(`Ошибка удаления сервера: ${error.message}`);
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
      showError(`Ошибка создания канала: ${error.message}`);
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

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    let text = msgText.trim();
    if (!text || !activeChannelId || !session?.user) return;

    if (editingMsgId) {
      const { error } = await supabase
        .from("messages")
        .update({ content: text, edited: true })
        .eq("id", editingMsgId);
      if (error) showError(`Ошибка редактирования: ${error.message}`);
      setEditingMsgId(null);
      setMsgText("");
      return;
    }

    if (replyText) {
      text = `> ${replyText}\n${text}`;
      setReplyText(null);
    }

    setMsgText("");
    const { error } = await supabase.from("messages").insert({
      channel_id: activeChannelId,
      author_id: session.user.id,
      content: text,
    });
    if (error) showError(`Ошибка отправки сообщения: ${error.message}`);
  };

  const handleDeleteMessage = async (id: string) => {
    const { error } = await supabase.from("messages").delete().eq("id", id);
    if (error) showError(`Ошибка удаления: ${error.message}`);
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
      showError(`Ошибка сохранения профиля: ${error.message}`);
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
    setActiveVoiceChannel(null);
    await supabase.auth.signOut();
  };

  if (!authReady) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#313338] text-[#949ba4]">
        Загрузка Cordly…
      </div>
    );
  }

  // Auth Screen
  if (!session) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#1e1f22] px-4">
        <form
          onSubmit={handleAuthSubmit}
          className="w-full max-w-md bg-[#313338] rounded-xl p-7 shadow-2xl border border-[#3f4147]"
        >
          <h1 className="text-2xl font-bold text-center mb-1">Cordly</h1>
          <p className="text-sm text-[#949ba4] text-center mb-6">
            {isSignUp ? "Создайте аккаунт" : "Войдите в свой аккаунт"}
          </p>

          {isSignUp && (
            <div className="mb-3">
              <label className="block text-xs font-bold uppercase text-[#949ba4] mb-1">
                Имя
              </label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Как вас называть?"
                className="w-full px-3 py-2.5 rounded bg-[#1e1f22] text-sm outline-none focus:ring-2 focus:ring-[#5865f2]"
              />
            </div>
          )}

          <div className="mb-3">
            <label className="block text-xs font-bold uppercase text-[#949ba4] mb-1">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3 py-2.5 rounded bg-[#1e1f22] text-sm outline-none focus:ring-2 focus:ring-[#5865f2]"
            />
          </div>

          <div className="mb-4">
            <label className="block text-xs font-bold uppercase text-[#949ba4] mb-1">
              Пароль
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Минимум 6 символов"
              className="w-full px-3 py-2.5 rounded bg-[#1e1f22] text-sm outline-none focus:ring-2 focus:ring-[#5865f2]"
            />
          </div>

          {authError && (
            <div className="mb-3 text-xs text-[#f23f43] bg-[#f23f43]/10 p-2.5 rounded">
              {authError}
            </div>
          )}
          {authInfo && (
            <div className="mb-3 text-xs text-[#23a55a] bg-[#23a55a]/10 p-2.5 rounded">
              {authInfo}
            </div>
          )}

          <button
            type="submit"
            disabled={authLoading}
            className="w-full py-2.5 rounded bg-[#5865f2] hover:bg-[#4752c4] font-semibold text-sm disabled:opacity-60"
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
            className="w-full mt-3 text-xs text-[#949ba4] hover:text-[#f2f3f5]"
          >
            {isSignUp ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Зарегистрироваться"}
          </button>
        </form>
      </div>
    );
  }

  const activeServer = servers.find((s) => s.id === activeServerId);
  const activeChannel = channels.find((c) => c.id === activeChannelId);
  const textChannels = channels.filter((c) => c.type === "text");
  const voiceChannels = channels.filter((c) => c.type === "voice");
  const filteredMessages = searchQuery.trim()
    ? messages.filter((m) =>
        m.content.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : messages;

  const bgMain = dark ? "bg-[#313338] text-[#f2f3f5]" : "bg-white text-[#060607]";
  const bgSide = dark ? "bg-[#2b2d31]" : "bg-[#f2f3f5]";
  const bgRail = dark ? "bg-[#1e1f22]" : "bg-[#e3e5e8]";
  const borderCol = dark ? "border-[#3f4147]" : "border-[#e3e5e8]";

  return (
    <div className={`flex h-screen w-screen overflow-hidden ${bgMain}`}>
      {/* Toast error */}
      {toastError && (
        <div className="fixed top-4 right-4 z-[100] max-w-md bg-[#f23f43] text-white text-xs font-medium px-4 py-3 rounded-lg shadow-xl flex items-start gap-3">
          <span>{toastError}</span>
          <button onClick={() => setToastError(null)} className="font-bold">
            ✕
          </button>
        </div>
      )}

      {/* Servers rail */}
      <nav className={`w-[72px] shrink-0 ${bgRail} flex flex-col items-center py-3 gap-2 overflow-y-auto`}>
        {servers.map((s) => (
          <button
            key={s.id}
            title={s.name}
            onClick={() => setActiveServerId(s.id)}
            className={`w-12 h-12 font-bold text-sm transition-all flex items-center justify-center ${
              s.id === activeServerId
                ? "rounded-2xl bg-[#5865f2] text-white"
                : "rounded-3xl bg-[#313338] text-white hover:rounded-2xl hover:bg-[#5865f2]"
            }`}
          >
            {s.short || s.name.slice(0, 2).toUpperCase()}
          </button>
        ))}
        <button
          title="Создать сервер"
          onClick={() => setShowServerModal(true)}
          className="w-12 h-12 rounded-3xl bg-[#313338] text-[#23a55a] text-2xl hover:rounded-2xl hover:bg-[#23a55a] hover:text-white transition-all"
        >
          +
        </button>
      </nav>

      {/* Channel sidebar */}
      <aside
        className={`${
          mobileMenu ? "fixed left-[72px] inset-y-0 z-40 flex" : "hidden md:flex"
        } w-60 shrink-0 h-full min-h-0 ${bgSide} flex-col border-r ${borderCol}`}
      >
        <div className={`h-12 shrink-0 px-4 flex items-center justify-between font-bold text-sm border-b ${borderCol}`}>
          <span className="truncate">{activeServer?.name ?? "Нет серверов"}</span>
          <div className="flex items-center gap-1">
            {activeServer && (
              <button
                title="Создать канал"
                onClick={() => setShowChannelModal(true)}
                className="text-[#949ba4] hover:text-white text-lg px-1"
              >
                +
              </button>
            )}
            {activeServer && activeServer.owner_id === session.user.id && (
              <button
                title="Удалить сервер"
                onClick={handleDeleteServer}
                className="text-[#949ba4] hover:text-[#f23f43] text-xs px-1"
              >
                🗑
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-4">
          {textChannels.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase text-[#949ba4] px-2 mb-1">
                Текстовые каналы
              </div>
              {textChannels.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setActiveChannelId(c.id);
                    setMobileMenu(false);
                  }}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm text-left mb-0.5 ${
                    c.id === activeChannelId
                      ? "bg-[#404249] text-white"
                      : "text-[#949ba4] hover:bg-[#35373c] hover:text-[#f2f3f5]"
                  }`}
                >
                  <span className="opacity-70">#</span>
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
            </div>
          )}

          {voiceChannels.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase text-[#949ba4] px-2 mb-1">
                Голосовые каналы
              </div>
              {voiceChannels.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setActiveVoiceChannel(c)}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm text-left mb-0.5 ${
                    activeVoiceChannel?.id === c.id
                      ? "bg-[#404249] text-[#23a55a]"
                      : "text-[#949ba4] hover:bg-[#35373c] hover:text-[#f2f3f5]"
                  }`}
                >
                  <span>🔊</span>
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {activeVoiceChannel && me && (
          <VoicePanel
            roomName={activeVoiceChannel.id}
            channelTitle={activeVoiceChannel.name}
            displayName={me.display_name}
            userId={me.id}
            onLeave={() => setActiveVoiceChannel(null)}
          />
        )}

        {/* User panel */}
        <div className={`h-[54px] ${dark ? "bg-[#232428]" : "bg-[#ebedef]"} px-2 flex items-center justify-between border-t ${borderCol}`}>
          <button
            onClick={openProfile}
            className="flex items-center gap-2 min-w-0 hover:bg-black/10 p-1 rounded"
            title="Настройки профиля"
          >
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0 relative"
              style={{ background: me?.avatar_color ?? "#5865f2" }}
            >
              {(me?.display_name ?? "U")[0].toUpperCase()}
              <span
                className={`w-2.5 h-2.5 rounded-full absolute -right-0.5 -bottom-0.5 border-2 border-[#232428] ${
                  STATUS_DOT[me?.status ?? "online"]
                }`}
              />
            </div>
            <div className="min-w-0 text-left">
              <div className="text-xs font-semibold truncate">{me?.display_name ?? "User"}</div>
              <div className="text-[10px] text-[#949ba4] truncate">
                {me?.custom_status || "В сети"}
              </div>
            </div>
          </button>
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => setDark((d) => !d)}
              title="Сменить тему"
              className="text-sm px-1.5 py-1 rounded hover:bg-black/10"
            >
              {dark ? "🌙" : "☀️"}
            </button>
            <button
              onClick={handleSignOut}
              title="Выйти"
              className="text-xs text-[#949ba4] hover:text-[#f23f43] px-1.5 py-1 rounded hover:bg-black/10"
            >
              ↪
            </button>
          </div>
        </div>
      </aside>

      {/* Main chat */}
      <main className="flex-1 flex flex-col min-w-0">
        <header className={`h-12 px-4 flex items-center gap-2 border-b ${borderCol} shrink-0`}>
          <button
            className="md:hidden text-lg mr-1"
            onClick={() => setMobileMenu((v) => !v)}
          >
            ☰
          </button>
          <span className="text-[#949ba4]">#</span>
          <span className="font-bold text-sm truncate">
            {activeChannel?.name ?? "Создайте сервер"}
          </span>
          {activeChannel?.topic && (
            <span className="hidden sm:inline text-xs text-[#949ba4] truncate ml-2">
              {activeChannel.topic}
            </span>
          )}
          <div className="flex-1" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск…"
            className={`hidden sm:block w-36 focus:w-48 transition-all px-2.5 py-1 rounded text-xs outline-none ${
              dark ? "bg-[#1e1f22]" : "bg-[#e3e5e8]"
            }`}
          />
          <button
            onClick={() => setShowMembers((v) => !v)}
            title="Участники"
            className="px-2 py-1 rounded hover:bg-black/10 text-sm"
          >
            👥
          </button>
        </header>

        <div className="flex-1 flex min-h-0">
          <section className="flex-1 flex flex-col min-w-0">
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {!activeServer && (
                <div className="text-sm text-[#949ba4] p-6 text-center">
                  Нажмите <strong>+</strong> на левой панели, чтобы создать первый сервер.
                </div>
              )}
              {activeServer && filteredMessages.length === 0 && (
                <div className="text-sm text-[#949ba4] p-4">
                  Сообщений пока нет. Напишите первым!
                </div>
              )}
              {filteredMessages.map((m) => {
                const author = m.profiles;
                const isMine = m.author_id === session.user.id;
                return (
                  <div
                    key={m.id}
                    className="group flex gap-3 px-2 py-1.5 rounded hover:bg-black/10 relative"
                  >
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm text-white shrink-0 mt-0.5"
                      style={{ background: author?.avatar_color ?? "#5865f2" }}
                    >
                      {(author?.display_name ?? "?")[0].toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span
                          className="font-semibold text-sm"
                          style={{ color: author?.avatar_color ?? undefined }}
                        >
                          {author?.display_name ?? "Пользователь"}
                        </span>
                        <span className="text-[11px] text-[#6d737a]">
                          {formatTime(m.created_at)}
                        </span>
                        {m.edited && (
                          <span className="text-[10px] text-[#6d737a]">(ред.)</span>
                        )}
                      </div>
                      <div
                        className="text-sm break-words whitespace-pre-wrap leading-relaxed"
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }}
                      />
                    </div>
                    <div className="opacity-0 group-hover:opacity-100 absolute right-2 -top-2 flex gap-1 bg-[#232428] border border-[#3f4147] rounded px-1 py-0.5 text-xs">
                      <button
                        title="Ответить"
                        onClick={() =>
                          setReplyText(
                            `${author?.display_name ?? "User"}: ${m.content.slice(0, 60)}`
                          )
                        }
                        className="hover:text-white text-[#949ba4] px-1"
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
                            className="hover:text-white text-[#949ba4] px-1"
                          >
                            ✏️
                          </button>
                          <button
                            title="Удалить"
                            onClick={() => handleDeleteMessage(m.id)}
                            className="hover:text-[#f23f43] text-[#949ba4] px-1"
                          >
                            🗑
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {(replyText || editingMsgId) && (
              <div className={`px-4 py-1.5 text-xs text-[#949ba4] flex items-center justify-between border-t ${borderCol} ${bgSide}`}>
                <span className="truncate">
                  {editingMsgId
                    ? "Редактирование сообщения"
                    : `Ответ: ${replyText}`}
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
              {showEmoji && (
                <div className="absolute bottom-16 left-4 bg-[#232428] border border-[#3f4147] rounded-xl p-2 grid grid-cols-6 gap-1 shadow-xl z-20">
                  {EMOJIS.map((em) => (
                    <button
                      type="button"
                      key={em}
                      onClick={() => {
                        setMsgText((t) => t + em);
                        setShowEmoji(false);
                      }}
                      className="w-8 h-8 rounded hover:bg-[#35373c] text-lg"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
              <div
                className={`flex items-center gap-2 rounded-lg px-3 py-2 ${
                  dark ? "bg-[#383a40]" : "bg-[#ebedef]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setShowEmoji((v) => !v)}
                  className="text-lg opacity-80 hover:opacity-100"
                  title="Эмодзи"
                >
                  😊
                </button>
                <input
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  disabled={!activeChannelId}
                  placeholder={
                    activeChannel
                      ? `Написать в #${activeChannel.name} (**жирный**, *курсив*, \`код\`, @имя)`
                      : "Выберите канал"
                  }
                  className="flex-1 bg-transparent outline-none text-sm placeholder:text-[#6d737a]"
                />
                <button
                  type="submit"
                  disabled={!activeChannelId || !msgText.trim()}
                  className="bg-[#5865f2] hover:bg-[#4752c4] disabled:opacity-40 text-white text-xs font-semibold px-3 py-1.5 rounded"
                >
                  {editingMsgId ? "Сохранить" : "Отправить"}
                </button>
              </div>
            </form>
          </section>

          {/* Members */}
          {showMembers && (
            <aside className={`hidden md:block w-52 shrink-0 ${bgSide} p-3 overflow-y-auto border-l ${borderCol}`}>
              <div className="text-[11px] font-bold uppercase text-[#949ba4] mb-2">
                Участники — {profiles.length}
              </div>
              <div className="space-y-1">
                {profiles.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-2.5 p-1.5 rounded hover:bg-black/10"
                  >
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 relative"
                      style={{ background: p.avatar_color }}
                    >
                      {p.display_name[0]?.toUpperCase()}
                      <span
                        className={`w-2.5 h-2.5 rounded-full absolute -right-0.5 -bottom-0.5 border-2 border-[#2b2d31] ${
                          STATUS_DOT[p.status] ?? "bg-[#23a55a]"
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm truncate">{p.display_name}</div>
                      {p.custom_status && (
                        <div className="text-[10px] text-[#949ba4] truncate">
                          {p.custom_status}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </aside>
          )}
        </div>
      </main>

      {/* Modal: Create Server */}
      {showServerModal && (
        <div
          className="fixed inset-0 bg-black/60 flex items-center justify-center z-50"
          onClick={() => setShowServerModal(false)}
        >
          <div
            className="w-96 max-w-[92vw] bg-[#313338] text-white rounded-xl p-5 border border-[#3f4147]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-3">Создать сервер</h3>
            <input
              value={newServerName}
              onChange={(e) => setNewServerName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreateServer()}
              placeholder="Название сервера"
              className="w-full px-3 py-2 rounded bg-[#1e1f22] text-sm outline-none mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowServerModal(false)}
                className="px-3 py-1.5 text-sm text-[#949ba4]"
              >
                Отмена
              </button>
              <button
                onClick={handleCreateServer}
                className="px-4 py-1.5 text-sm rounded bg-[#5865f2] hover:bg-[#4752c4] font-semibold"
              >
                Создать
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create Channel */}
      {showChannelModal && (
        <div
          className="fixed inset-0 bg-black/60 flex items-center justify-center z-50"
          onClick={() => setShowChannelModal(false)}
        >
          <div
            className="w-96 max-w-[92vw] bg-[#313338] text-white rounded-xl p-5 border border-[#3f4147]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-3">Создать канал</h3>
            <select
              value={newChannelType}
              onChange={(e) => setNewChannelType(e.target.value as "text" | "voice")}
              className="w-full px-3 py-2 rounded bg-[#1e1f22] text-sm outline-none mb-3"
            >
              <option value="text"># Текстовый</option>
              <option value="voice">🔊 Голосовой</option>
            </select>
            <input
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreateChannel()}
              placeholder="Название канала"
              className="w-full px-3 py-2 rounded bg-[#1e1f22] text-sm outline-none mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowChannelModal(false)}
                className="px-3 py-1.5 text-sm text-[#949ba4]"
              >
                Отмена
              </button>
              <button
                onClick={handleCreateChannel}
                className="px-4 py-1.5 text-sm rounded bg-[#5865f2] hover:bg-[#4752c4] font-semibold"
              >
                Создать
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Profile */}
      {showProfileModal && (
        <div
          className="fixed inset-0 bg-black/60 flex items-center justify-center z-50"
          onClick={() => setShowProfileModal(false)}
        >
          <div
            className="w-96 max-w-[92vw] bg-[#313338] text-white rounded-xl p-5 border border-[#3f4147]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-3">Профиль</h3>
            <label className="block text-xs font-bold uppercase text-[#949ba4] mb-1">
              Имя
            </label>
            <input
              value={profName}
              onChange={(e) => setProfName(e.target.value)}
              className="w-full px-3 py-2 rounded bg-[#1e1f22] text-sm outline-none mb-3"
            />
            <label className="block text-xs font-bold uppercase text-[#949ba4] mb-1">
              Статус
            </label>
            <select
              value={profStatus}
              onChange={(e) => setProfStatus(e.target.value as UserStatus)}
              className="w-full px-3 py-2 rounded bg-[#1e1f22] text-sm outline-none mb-3"
            >
              <option value="online">🟢 В сети</option>
              <option value="idle">🟡 Неактивен</option>
              <option value="dnd">🔴 Не беспокоить</option>
              <option value="invisible">⚫ Невидимка</option>
            </select>
            <label className="block text-xs font-bold uppercase text-[#949ba4] mb-1">
              Кастомный статус
            </label>
            <input
              value={profCustom}
              onChange={(e) => setProfCustom(e.target.value)}
              placeholder="Чем занимаешься?"
              className="w-full px-3 py-2 rounded bg-[#1e1f22] text-sm outline-none mb-3"
            />
            <label className="block text-xs font-bold uppercase text-[#949ba4] mb-1">
              Цвет аватара
            </label>
            <div className="flex gap-2 mb-4">
              {AVATAR_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setProfColor(col)}
                  className={`w-7 h-7 rounded-full ${
                    profColor === col ? "ring-2 ring-white" : ""
                  }`}
                  style={{ background: col }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowProfileModal(false)}
                className="px-3 py-1.5 text-sm text-[#949ba4]"
              >
                Отмена
              </button>
              <button
                onClick={saveProfile}
                className="px-4 py-1.5 text-sm rounded bg-[#5865f2] hover:bg-[#4752c4] font-semibold"
              >
                Сохранить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
