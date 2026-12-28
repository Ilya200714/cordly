"use client";

import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type { Channel, Message, Profile, Server } from "@/types/db";
import { VoicePanel } from "@/components/VoicePanel";

function formatTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

export function CordlyApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Auth form state
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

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
  const [newServerName, setNewServerName] = useState("");
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelType, setNewChannelType] = useState<"text" | "voice">("text");
  const [showServerModal, setShowServerModal] = useState(false);
  const [showChannelModal, setShowChannelModal] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  // 1. Auth session listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  // 2. Load initial data when signed in
  useEffect(() => {
    if (!session?.user) {
      setMe(null);
      setServers([]);
      setChannels([]);
      setMessages([]);
      return;
    }

    const userId = session.user.id;
    (async () => {
      const [{ data: myProfile }, { data: allProfiles }, { data: srvList }] =
        await Promise.all([
          supabase.from("profiles").select("*").eq("id", userId).single(),
          supabase.from("profiles").select("*").order("display_name"),
          supabase.from("servers").select("*").order("created_at"),
        ]);

      if (myProfile) setMe(myProfile as Profile);
      if (allProfiles) setProfiles(allProfiles as Profile[]);
      if (srvList && srvList.length > 0) {
        setServers(srvList as Server[]);
        setActiveServerId((prev) => prev ?? srvList[0].id);
      }
    })();
  }, [session]);

  // 3. Load channels when server changes
  useEffect(() => {
    if (!session?.user || !activeServerId) {
      setChannels([]);
      return;
    }
    (async () => {
      const { data } = await supabase
        .from("channels")
        .select("*")
        .eq("server_id", activeServerId)
        .order("position")
        .order("created_at");
      const list = (data ?? []) as Channel[];
      setChannels(list);
      const firstText = list.find((c) => c.type === "text");
      setActiveChannelId(firstText ? firstText.id : null);
    })();
  }, [session, activeServerId]);

  // 4. Load messages + subscribe to Supabase Realtime for active channel
  useEffect(() => {
    if (!session?.user || !activeChannelId) {
      setMessages([]);
      return;
    }

    const loadMessages = async () => {
      const { data } = await supabase
        .from("messages")
        .select("*, profiles(*)")
        .eq("channel_id", activeChannelId)
        .order("created_at", { ascending: true })
        .limit(100);
      setMessages((data ?? []) as Message[]);
    };

    loadMessages();

    const channel = supabase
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
            .single();
          setMessages((prev) => {
            if (prev.some((m) => m.id === newRow.id)) return prev;
            return [...prev, { ...newRow, profiles: author as Profile | null }];
          });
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
      supabase.removeChannel(channel);
    };
  }, [session, activeChannelId]);

  // 5. Realtime servers & channels updates
  useEffect(() => {
    if (!session?.user) return;
    const sub = supabase
      .channel("workspace:meta")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "servers" }, (p) => {
        const srv = p.new as Server;
        setServers((prev) => (prev.some((s) => s.id === srv.id) ? prev : [...prev, srv]));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "channels" }, (p) => {
        const ch = p.new as Channel;
        if (ch.server_id === activeServerId) {
          setChannels((prev) => (prev.some((c) => c.id === ch.id) ? prev : [...prev, ch]));
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, [session, activeServerId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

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
          options: { data: { display_name: displayName || email.split("@")[0] } },
        });
        if (error) throw error;
        setAuthInfo("Аккаунт создан! Если включено подтверждение email — проверьте почту, иначе можно сразу войти.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Ошибка авторизации");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCreateServer = async () => {
    if (!newServerName.trim() || !session?.user) return;
    const name = newServerName.trim();
    const { data: srv, error } = await supabase
      .from("servers")
      .insert({
        name,
        short: name.slice(0, 2).toUpperCase(),
        owner_id: session.user.id,
      })
      .select()
      .single();
    if (!error && srv) {
      await supabase.from("channels").insert([
        { server_id: srv.id, name: "general", type: "text", topic: "Общий чат", position: 0 },
        { server_id: srv.id, name: "Общий голосовой", type: "voice", position: 1 },
      ]);
      setServers((prev) => (prev.some((s) => s.id === srv.id) ? prev : [...prev, srv as Server]));
      setActiveServerId(srv.id);
    }
    setNewServerName("");
    setShowServerModal(false);
  };

  const handleCreateChannel = async () => {
    if (!newChannelName.trim() || !activeServerId) return;
    const { data: ch } = await supabase
      .from("channels")
      .insert({
        server_id: activeServerId,
        name: newChannelName.trim(),
        type: newChannelType,
        position: channels.length,
      })
      .select()
      .single();
    if (ch) {
      setChannels((prev) => (prev.some((c) => c.id === ch.id) ? prev : [...prev, ch as Channel]));
      if (ch.type === "text") setActiveChannelId(ch.id);
    }
    setNewChannelName("");
    setShowChannelModal(false);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = msgText.trim();
    if (!text || !activeChannelId || !session?.user) return;
    setMsgText("");
    await supabase.from("messages").insert({
      channel_id: activeChannelId,
      author_id: session.user.id,
      content: text,
    });
  };

  const handleDeleteMessage = async (id: string) => {
    await supabase.from("messages").delete().eq("id", id);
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

  // Auth screen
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

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#313338] text-[#f2f3f5]">
      {/* Servers rail */}
      <nav className="w-[72px] shrink-0 bg-[#1e1f22] flex flex-col items-center py-3 gap-2 overflow-y-auto">
        {servers.map((s) => (
          <button
            key={s.id}
            title={s.name}
            onClick={() => setActiveServerId(s.id)}
            className={`w-12 h-12 font-bold text-sm transition-all flex items-center justify-center ${
              s.id === activeServerId
                ? "rounded-2xl bg-[#5865f2] text-white"
                : "rounded-3xl bg-[#313338] hover:rounded-2xl hover:bg-[#5865f2]"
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
      <aside className="w-60 shrink-0 bg-[#2b2d31] flex flex-col border-r border-black/20">
        <div className="h-12 px-4 flex items-center justify-between font-bold text-sm border-b border-[#3f4147]">
          <span className="truncate">{activeServer?.name ?? "Нет серверов"}</span>
          {activeServer && (
            <button
              title="Создать канал"
              onClick={() => setShowChannelModal(true)}
              className="text-[#949ba4] hover:text-white text-lg px-1"
            >
              +
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-4">
          {textChannels.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase text-[#949ba4] px-2 mb-1">
                Текстовые каналы
              </div>
              {textChannels.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setActiveChannelId(c.id)}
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
        <div className="h-[52px] bg-[#232428] px-2.5 flex items-center justify-between border-t border-[#3f4147]">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0"
              style={{ background: me?.avatar_color ?? "#5865f2" }}
            >
              {(me?.display_name ?? "U")[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{me?.display_name ?? "User"}</div>
              <div className="text-[10px] text-[#23a55a]">В сети</div>
            </div>
          </div>
          <button
            onClick={handleSignOut}
            title="Выйти"
            className="text-xs text-[#949ba4] hover:text-[#f23f43] px-2 py-1 rounded hover:bg-[#35373c]"
          >
            Выйти
          </button>
        </div>
      </aside>

      {/* Main chat */}
      <main className="flex-1 flex flex-col min-w-0">
        <header className="h-12 px-4 flex items-center gap-2 border-b border-[#3f4147] shrink-0">
          <span className="text-[#949ba4]">#</span>
          <span className="font-bold text-sm">{activeChannel?.name ?? "Выберите или создайте сервер"}</span>
          {activeChannel?.topic && (
            <span className="text-xs text-[#949ba4] truncate ml-2">{activeChannel.topic}</span>
          )}
        </header>

        <div className="flex-1 flex min-h-0">
          <section className="flex-1 flex flex-col min-w-0">
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {!activeServer && (
                <div className="text-sm text-[#949ba4] p-6 text-center">
                  Нажмите <strong>+</strong> на левой панели, чтобы создать первый сервер.
                </div>
              )}
              {activeServer && messages.length === 0 && (
                <div className="text-sm text-[#949ba4] p-4">
                  Сообщений пока нет. Напишите первым!
                </div>
              )}
              {messages.map((m) => {
                const author = m.profiles;
                const isMine = m.author_id === session.user.id;
                return (
                  <div
                    key={m.id}
                    className="group flex gap-3 px-2 py-1 rounded hover:bg-[#35373c]/60 relative"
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
                          style={{ color: author?.avatar_color ?? "#f2f3f5" }}
                        >
                          {author?.display_name ?? "Пользователь"}
                        </span>
                        <span className="text-[11px] text-[#6d737a]">
                          {formatTime(m.created_at)}
                        </span>
                      </div>
                      <p className="text-sm text-[#dbdee1] break-words whitespace-pre-wrap">
                        {m.content}
                      </p>
                    </div>
                    {isMine && (
                      <button
                        onClick={() => handleDeleteMessage(m.id)}
                        title="Удалить"
                        className="opacity-0 group-hover:opacity-100 absolute right-2 top-1 text-xs text-[#949ba4] hover:text-[#f23f43] px-1.5 py-0.5 rounded bg-[#232428]"
                      >
                        🗑
                      </button>
                    )}
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            <form onSubmit={handleSendMessage} className="p-4 pt-0">
              <div className="flex items-center gap-2 bg-[#383a40] rounded-lg px-3 py-2">
                <input
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  disabled={!activeChannelId}
                  placeholder={
                    activeChannel
                      ? `Написать в #${activeChannel.name}`
                      : "Выберите канал"
                  }
                  className="flex-1 bg-transparent outline-none text-sm placeholder:text-[#6d737a]"
                />
                <button
                  type="submit"
                  disabled={!activeChannelId || !msgText.trim()}
                  className="bg-[#5865f2] hover:bg-[#4752c4] disabled:opacity-40 text-white text-xs font-semibold px-3 py-1.5 rounded"
                >
                  Отправить
                </button>
              </div>
            </form>
          </section>

          {/* Members */}
          <aside className="hidden md:block w-52 shrink-0 bg-[#2b2d31] p-3 overflow-y-auto border-l border-[#3f4147]">
            <div className="text-[11px] font-bold uppercase text-[#949ba4] mb-2">
              Участники — {profiles.length}
            </div>
            <div className="space-y-1">
              {profiles.map((p) => (
                <div key={p.id} className="flex items-center gap-2.5 p-1.5 rounded hover:bg-[#35373c]">
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                    style={{ background: p.avatar_color }}
                  >
                    {p.display_name[0]?.toUpperCase()}
                  </div>
                  <span className="text-sm truncate">{p.display_name}</span>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </main>

      {/* Modal: Create Server */}
      {showServerModal && (
        <div
          className="fixed inset-0 bg-black/60 flex items-center justify-center z-50"
          onClick={() => setShowServerModal(false)}
        >
          <div
            className="w-96 max-w-[92vw] bg-[#313338] rounded-xl p-5 border border-[#3f4147]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold mb-3">Создать сервер</h3>
            <input
              value={newServerName}
              onChange={(e) => setNewServerName(e.target.value)}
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
            className="w-96 max-w-[92vw] bg-[#313338] rounded-xl p-5 border border-[#3f4147]"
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
    </div>
  );
}
