"use client";

import { useEffect, useRef, useState } from "react";
import type { Profile, UserStatus } from "@/types/db";
import { supabase } from "@/lib/supabase";
import { isSoundEnabled, setSoundEnabled, sounds } from "@/lib/sounds";
import {
  isPushSupported,
  isPushSubscribed,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push";

const AVATAR_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899"];
const PRESET_GIFS = [
  "https://media.giphy.com/media/v1.Y2lkPTc5MGI3NjExaG5tYnQ4Zm9tZGd5YnQ5a3h4b2R5eG5xY2x4b2R5eG5xY2x4b2R5/JIX9t2j0ZTN9S/giphy.gif",
  "https://media.giphy.com/media/3o7aD2saalBwwftBIY/giphy.gif",
  "https://media.giphy.com/media/l0HlBO7eyXzSZkJri/giphy.gif",
  "https://media.giphy.com/media/26tn33aiTi1jkl6H6/giphy.gif",
  "https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif",
  "https://media.giphy.com/media/3oriO0OEd9QIDdllqo/giphy.gif",
];

interface SettingsModalProps {
  me: Profile;
  dark: boolean;
  setDark: (v: boolean) => void;
  onSaveProfile: (patch: {
    display_name: string;
    status: UserStatus;
    custom_status: string;
    avatar_color: string;
    avatar_url: string | null;
    bio?: string;
    banner_url?: string | null;
    activity_text?: string | null;
  }) => Promise<void>;
  onSignOut: () => void;
  onClose: () => void;
}

type Tab = "account" | "appearance" | "voice" | "notifications" | "keybinds";

export function SettingsModal({
  me,
  dark,
  setDark,
  onSaveProfile,
  onSignOut,
  onClose,
}: SettingsModalProps) {
  const [tab, setTab] = useState<Tab>("account");
  const [name, setName] = useState(me.display_name);
  const [status, setStatus] = useState<UserStatus>(me.status);
  const [custom, setCustom] = useState(me.custom_status || "");
  const [color, setColor] = useState(me.avatar_color);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(me.avatar_url ?? null);
  const [bio, setBio] = useState(me.bio || "");
  const [activity, setActivity] = useState(me.activity_text || "");
  const [pushOn, setPushOn] = useState<boolean | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  useEffect(() => {
    if (isPushSupported()) {
      void isPushSubscribed().then((v) => setPushOn(v));
    } else {
      setPushOn(false);
    }
  }, []);
  const [bannerUrl, setBannerUrl] = useState<string | null>(me.banner_url ?? null);
  const [uploading, setUploading] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const [soundOn, setSoundOn] = useState(isSoundEnabled());
  const [saving, setSaving] = useState(false);

  // Audio/Video devices & noise suppression
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem("cordly_mic_id") || "" : ""
  );
  const [selectedSpeaker, setSelectedSpeaker] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem("cordly_speaker_id") || "" : ""
  );
  const [selectedCam, setSelectedCam] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem("cordly_cam_id") || "" : ""
  );
  const [noiseSuppression, setNoiseSuppression] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem("cordly_noise") !== "off" : true
  );
  const [echoCancel, setEchoCancel] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem("cordly_echo") !== "off" : true
  );

  useEffect(() => {
    if (tab !== "voice" || typeof navigator === "undefined" || !navigator.mediaDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((list) => {
        setMics(list.filter((d) => d.kind === "audioinput"));
        setSpeakers(list.filter((d) => d.kind === "audiooutput"));
        setCameras(list.filter((d) => d.kind === "videoinput"));
      })
      .catch(() => {});
  }, [tab]);

  const toggleSounds = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) sounds.unmute();
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setUploading(true);
    try {
      const ext = file.name.split(".").pop() || "png";
      const path = `avatars/${me.id}_${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("chat-images")
        .upload(path, file, { upsert: true });
      if (!error) {
        const { data } = supabase.storage.from("chat-images").getPublicUrl(path);
        setAvatarUrl(data.publicUrl);
      } else {
        // Fallback to local data URL preview if Storage isn't set up yet
        const reader = new FileReader();
        reader.onload = () => setAvatarUrl(String(reader.result));
        reader.readAsDataURL(file);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setUploading(true);
    try {
      const ext = file.name.split(".").pop() || "png";
      const path = `banners/${me.id}_${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from("chat-images")
        .upload(path, file, { upsert: true });
      if (!error) {
        const { data } = supabase.storage.from("chat-images").getPublicUrl(path);
        setBannerUrl(data.publicUrl);
      } else {
        const reader = new FileReader();
        reader.onload = () => setBannerUrl(String(reader.result));
        reader.readAsDataURL(file);
      }
    } finally {
      setUploading(false);
    }
  };

  const enableNotifications = async () => {
    if (typeof Notification === "undefined") return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === "granted" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
      try {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification("Cordly: уведомления включены 🔔", {
          body: "Теперь звонки и сообщения прилетят, даже если вкладка в фоне.",
        });
      } catch {}
    }
  };

  const handleSave = async () => {
    setSaving(true);
    await onSaveProfile({
      display_name: name.trim() || me.display_name,
      status,
      custom_status: custom.trim(),
      avatar_color: color,
      avatar_url: avatarUrl,
      bio: bio.trim().slice(0, 190),
      banner_url: bannerUrl,
      activity_text: activity.trim().slice(0, 80) || null,
    });
    setSaving(false);
  };

  const togglePush = async () => {
    setPushBusy(true);
    setPushError(null);
    try {
      if (pushOn) {
        await unsubscribeFromPush();
        setPushOn(false);
      } else {
        await subscribeToPush();
        setPushOn(true);
        setNotifPerm(
          typeof Notification !== "undefined" ? Notification.permission : "default"
        );
      }
    } catch (e) {
      setPushError(e instanceof Error ? e.message : "Ошибка Web Push");
    } finally {
      setPushBusy(false);
    }
  };

  const navItem = (id: Tab, label: string, icon: string) => (
    <button
      onClick={() => setTab(id)}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-left transition ${
        tab === id
          ? "bg-white/10 text-white font-medium"
          : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
      }`}
    >
      <span>{icon}</span>
      <span>{label}</span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-[90] flex bg-[#111216] text-zinc-100">
      {/* Left Settings Sidebar */}
      <aside className="w-60 shrink-0 bg-[#16171d] border-r border-white/[0.06] p-4 flex flex-col">
        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 px-3 mb-2">
          Настройки пользователя
        </div>
        <div className="space-y-0.5 flex-1">
          {navItem("account", "Моя учётная запись", "👤")}
          {navItem("appearance", "Внешний вид", "🎨")}
          {navItem("voice", "Голос и звуки", "🎧")}
          {navItem("notifications", "Уведомления", "🔔")}
          {navItem("keybinds", "Горячие клавиши", "⌨️")}
        </div>
        <div className="border-t border-white/[0.06] pt-3">
          <button
            onClick={onSignOut}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-rose-400 hover:bg-rose-500/10 transition"
          >
            <span>↪</span>
            <span>Выйти из аккаунта</span>
          </button>
        </div>
      </aside>

      {/* Main Settings Content */}
      <main className="flex-1 overflow-y-auto p-8 md:p-12 relative">
        <button
          onClick={onClose}
          title="Закрыть (Esc)"
          className="fixed top-6 right-6 w-10 h-10 rounded-full border border-white/15 flex items-center justify-center text-zinc-300 hover:bg-white/10 hover:text-white transition"
        >
          ✕
        </button>

        <div className="max-w-xl">
          {tab === "account" && (
            <div className="space-y-5">
              <h2 className="text-xl font-bold">Моя учётная запись</h2>
              <div className="bg-[#181920] border border-white/10 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-4">
                  <div
                    className="w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold text-white overflow-hidden shrink-0"
                    style={{ background: color }}
                  >
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      (name || "U")[0].toUpperCase()
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <div className="font-bold text-lg">{name}</div>
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*,.gif"
                      className="hidden"
                      onChange={handleAvatarUpload}
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => avatarInputRef.current?.click()}
                        disabled={uploading}
                        className="px-3 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold"
                      >
                        {uploading ? "Загрузка…" : "📷 Загрузить фото / GIF"}
                      </button>
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={() => setAvatarUrl(null)}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-zinc-300"
                        >
                          Убрать
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-2">
                    Или выберите готовую GIF-аватарку
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {PRESET_GIFS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setAvatarUrl(g)}
                        className={`w-11 h-11 rounded-full overflow-hidden border-2 transition ${
                          avatarUrl === g ? "border-indigo-400 scale-110" : "border-white/10 hover:border-white/40"
                        }`}
                      >
                        <img src={g} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Отображаемое имя
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Статус
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as UserStatus)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  >
                    <option value="online">🟢 В сети</option>
                    <option value="idle">🟡 Неактивен</option>
                    <option value="dnd">🔴 Не беспокоить</option>
                    <option value="invisible">⚫ Невидимка</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Кастомный статус
                  </label>
                  <input
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                    placeholder="Чем занимаешься?"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    О себе (био) — видна в профиле
                  </label>
                  <textarea
                    value={bio}
                    onChange={(e) => setBio(e.target.value.slice(0, 190))}
                    rows={3}
                    placeholder="Расскажи о себе…"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none resize-none"
                  />
                  <div className="text-right text-[11px] text-zinc-500">
                    {bio.length}/190
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Активность — видна в профиле 🎮
                  </label>
                  <input
                    value={activity}
                    onChange={(e) => setActivity(e.target.value.slice(0, 80))}
                    placeholder="Играю в CS2"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-2">
                    Баннер профиля
                  </label>
                  <div className="h-24 rounded-xl overflow-hidden border border-white/10 bg-gradient-to-br from-indigo-600 to-violet-700 flex items-center justify-center">
                    {bannerUrl ? (
                      <img src={bannerUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs text-white/70">
                        Баннера нет — будет градиент
                      </span>
                    )}
                  </div>
                  <input
                    ref={bannerInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleBannerUpload}
                  />
                  <div className="flex gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => bannerInputRef.current?.click()}
                      disabled={uploading}
                      className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold"
                    >
                      {uploading ? "Загрузка…" : "🖼 Загрузить баннер"}
                    </button>
                    {bannerUrl && (
                      <button
                        type="button"
                        onClick={() => setBannerUrl(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-zinc-300"
                      >
                        Убрать
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-2">
                    Цвет аватара
                  </label>
                  <div className="flex gap-2">
                    {AVATAR_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setColor(col)}
                        className={`w-8 h-8 rounded-full transition ${
                          color === col ? "ring-2 ring-white scale-110" : ""
                        }`}
                        style={{ background: col }}
                      />
                    ))}
                  </div>
                </div>

                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-sm font-semibold transition"
                >
                  {saving ? "Сохранение…" : "Сохранить изменения"}
                </button>
              </div>
            </div>
          )}

          {tab === "appearance" && (
            <div className="space-y-5">
              <h2 className="text-xl font-bold">Внешний вид</h2>
              <div className="bg-[#181920] border border-white/10 rounded-2xl p-5 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-sm">Тема оформления</div>
                  <div className="text-xs text-zinc-400">
                    Текущая: {dark ? "Тёмная" : "Светлая"}
                  </div>
                </div>
                <button
                  onClick={() => setDark(!dark)}
                  className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold"
                >
                  Переключить на {dark ? "светлую" : "тёмную"}
                </button>
              </div>
            </div>
          )}

          {tab === "voice" && (
            <div className="space-y-5">
              <h2 className="text-xl font-bold">Голос, устройства и звуки</h2>
              <div className="bg-[#181920] border border-white/10 rounded-2xl p-5 space-y-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Микрофон (ввод)
                  </label>
                  <select
                    value={selectedMic}
                    onChange={(e) => {
                      setSelectedMic(e.target.value);
                      localStorage.setItem("cordly_mic_id", e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  >
                    <option value="">По умолчанию</option>
                    {mics.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Микрофон ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Наушники / динамики (вывод)
                  </label>
                  <select
                    value={selectedSpeaker}
                    onChange={(e) => {
                      setSelectedSpeaker(e.target.value);
                      localStorage.setItem("cordly_speaker_id", e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  >
                    <option value="">По умолчанию</option>
                    {speakers.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Динамики ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-zinc-400 mb-1">
                    Камера
                  </label>
                  <select
                    value={selectedCam}
                    onChange={(e) => {
                      setSelectedCam(e.target.value);
                      localStorage.setItem("cordly_cam_id", e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm outline-none"
                  >
                    <option value="">По умолчанию</option>
                    {cameras.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Камера ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="border-t border-white/10 pt-4 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-sm">Шумоподавление</div>
                    <div className="text-xs text-zinc-400">
                      Убирает фоновый шум с микрофона
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      const next = !noiseSuppression;
                      setNoiseSuppression(next);
                      localStorage.setItem("cordly_noise", next ? "on" : "off");
                    }}
                    className={`w-12 h-7 rounded-full transition relative ${
                      noiseSuppression ? "bg-emerald-500" : "bg-zinc-600"
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full bg-white absolute top-1 transition-all ${
                        noiseSuppression ? "left-6" : "left-1"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-sm">Подавление эха</div>
                    <div className="text-xs text-zinc-400">
                      Предотвращает эхо при разговоре без наушников
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      const next = !echoCancel;
                      setEchoCancel(next);
                      localStorage.setItem("cordly_echo", next ? "on" : "off");
                    }}
                    className={`w-12 h-7 rounded-full transition relative ${
                      echoCancel ? "bg-emerald-500" : "bg-zinc-600"
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full bg-white absolute top-1 transition-all ${
                        echoCancel ? "left-6" : "left-1"
                      }`}
                    />
                  </button>
                </div>

                <div className="border-t border-white/10 pt-4 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-sm">Звуки как в Discord</div>
                    <div className="text-xs text-zinc-400">
                      Вход/выход из канала, мут, звук, демонстрация экрана
                    </div>
                  </div>
                  <button
                    onClick={toggleSounds}
                    className={`w-12 h-7 rounded-full transition relative ${
                      soundOn ? "bg-emerald-500" : "bg-zinc-600"
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full bg-white absolute top-1 transition-all ${
                        soundOn ? "left-6" : "left-1"
                      }`}
                    />
                  </button>
                </div>

                <div className="border-t border-white/10 pt-4">
                  <div className="text-xs font-bold uppercase text-zinc-400 mb-2">
                    Проверить звуки
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => sounds.joinVoice()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      🔊 Вход в канал
                    </button>
                    <button onClick={() => sounds.leaveVoice()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      📞 Выход
                    </button>
                    <button onClick={() => sounds.mute()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      🔇 Мут
                    </button>
                    <button onClick={() => sounds.unmute()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      🎤 Анмут
                    </button>
                    <button onClick={() => sounds.screenShareStart()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      🖥 Старт демки
                    </button>
                    <button onClick={() => sounds.incomingRingTest()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      📲 Входящий звонок
                    </button>
                    <button onClick={() => sounds.outgoingRingTest()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      ☎️ Гудки исходящего
                    </button>
                    <button onClick={() => sounds.callConnected()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      ✅ Соединение
                    </button>
                    <button onClick={() => sounds.callEnded()} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs">
                      📴 Завершение
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "notifications" && (
            <div className="space-y-5">
              <h2 className="text-xl font-bold">Уведомления</h2>
              <div className="bg-[#181920] border border-white/10 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm">
                      Браузерные уведомления
                    </div>
                    <div className="text-xs text-zinc-400 leading-relaxed">
                      Входящие звонки и сообщения будут приходить уведомлением
                      Windows/браузера, даже когда вкладка Cordly в фоне. Сейчас:{" "}
                      <span className="text-zinc-200 font-semibold">
                        {notifPerm === "granted"
                          ? "включены ✅"
                          : notifPerm === "denied"
                          ? "запрещены в браузере ⛔"
                          : "выключены"}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => void enableNotifications()}
                    className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold shrink-0"
                  >
                    Включить 🔔
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  С открытым сайтом (даже в другой вкладке/в фоне) работает
                  всё. Для полностью закрытого браузера включи серверные пуши
                  ниже.
                </p>
              </div>
              <div className="bg-[#181920] border border-white/10 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm">
                      Пуши при закрытом браузере 📬
                    </div>
                    <div className="text-xs text-zinc-400 leading-relaxed">
                      Настоящие серверные уведомления: личные сообщения,
                      упоминания и входящие звонки прилетят, даже если сайт
                      не открыт. Сейчас:{" "}
                      <span className="text-zinc-200 font-semibold">
                        {pushOn === null
                          ? "…"
                          : pushOn
                          ? "включены ✅"
                          : "выключены"}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => void togglePush()}
                    disabled={pushBusy || !isPushSupported()}
                    className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-xs font-semibold shrink-0 transition"
                  >
                    {pushBusy ? "…" : pushOn ? "Выключить" : "Включить 🚀"}
                  </button>
                </div>
                {pushError && (
                  <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-xl">
                    {pushError}
                  </div>
                )}
                {!isPushSupported() && (
                  <div className="text-xs text-zinc-500">
                    Этот браузер не поддерживает Web Push (нужен Chrome, Edge
                    или Firefox).
                  </div>
                )}
                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  Работает через Supabase Edge Function: нужен upgrade_v7.sql
                  и задеплоенная функция «push» (инструкция в README).
                </p>
              </div>
              <div className="bg-[#181920] border border-white/10 rounded-2xl p-5 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-sm">Звук новых сообщений</div>
                  <div className="text-xs text-zinc-400">
                    Короткий сигнал при получении сообщения
                  </div>
                </div>
                <button
                  onClick={() => sounds.message()}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs"
                >
                  Тест
                </button>
              </div>
            </div>
          )}

          {tab === "keybinds" && (
            <div className="space-y-5">
              <h2 className="text-xl font-bold">Горячие клавиши</h2>
              <div className="bg-[#181920] border border-white/10 rounded-2xl p-5 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-zinc-300">Отправить сообщение</span>
                  <kbd className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-xs">Enter</kbd>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-300">Закрыть окно / настройки</span>
                  <kbd className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-xs">Esc</kbd>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-300">Быстрый переход к каналу/другу</span>
                  <kbd className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-xs">Ctrl+K</kbd>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-300">Вставить картинку из буфера</span>
                  <kbd className="px-2 py-0.5 rounded bg-black/40 border border-white/10 text-xs">Ctrl+V</kbd>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
