// Realistic Discord-inspired sound engine using layered Web Audio synthesis.
// Звонки звучат как в Discord: длинный мелодичный рингтон входящего,
// классические гудки исходящего, тёплый аккорд при соединении.

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playMarimba(
  freq: number,
  duration: number,
  delay = 0,
  volume = 0.14
) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc1.type = "sine";
  osc1.frequency.setValueAtTime(freq, now);
  osc2.type = "triangle";
  osc2.frequency.setValueAtTime(freq * 2, now);

  filter.type = "lowpass";
  filter.frequency.setValueAtTime(Math.min(freq * 4, 3200), now);
  filter.frequency.exponentialRampToValueAtTime(freq * 1.4, now + duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc1.connect(filter);
  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(0.22, now);
  osc2.connect(osc2Gain);
  osc2Gain.connect(filter);

  filter.connect(gain);
  gain.connect(ctx.destination);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + duration + 0.03);
  osc2.stop(now + duration + 0.03);
}

function playClick(startFreq: number, endFreq: number, duration = 0.065, delay = 0, volume = 0.12) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

// Классический телефонный гудок: 440+480 Гц одновременно
function playRingTone(delay = 0, duration = 1.0, volume = 0.05) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.02);
  gain.gain.setValueAtTime(volume, now + duration - 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  gain.connect(ctx.destination);
  [440, 480].forEach((f) => {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f, now);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  });
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem("cordly_sounds") !== "off";
}

export function setSoundEnabled(on: boolean) {
  if (typeof window === "undefined") return;
  localStorage.setItem("cordly_sounds", on ? "on" : "off");
}

// --- Петли звонка (длинные, как в Discord) ---
let incomingTimer: ReturnType<typeof setInterval> | null = null;
let outgoingTimer: ReturnType<typeof setInterval> | null = null;

function incomingRingOnce() {
  if (!isSoundEnabled()) return;
  // Длинная мелодия входящего: подъём, пауза и мягкое эхо — повтор каждые ~3.4 с,
  // пока звонок не примут/не отклонят. Звучит всё время ожидания, а не один раз.
  playMarimba(523.25, 0.34, 0, 0.16); // C5
  playMarimba(659.25, 0.34, 0.13, 0.16); // E5
  playMarimba(783.99, 0.42, 0.26, 0.17); // G5
  playMarimba(1046.5, 0.55, 0.4, 0.13); // C6
  playMarimba(659.25, 0.3, 1.15, 0.09);
  playMarimba(783.99, 0.38, 1.28, 0.09);
}

function outgoingRingOnce() {
  if (!isSoundEnabled()) return;
  playRingTone(0, 1.1, 0.045);
}

export function startIncomingRing() {
  if (incomingTimer) return;
  incomingRingOnce();
  incomingTimer = setInterval(incomingRingOnce, 3400);
}

export function stopIncomingRing() {
  if (incomingTimer) {
    clearInterval(incomingTimer);
    incomingTimer = null;
  }
}

export function startOutgoingRing() {
  if (outgoingTimer) return;
  outgoingRingOnce();
  outgoingTimer = setInterval(outgoingRingOnce, 4000);
}

export function stopOutgoingRing() {
  if (outgoingTimer) {
    clearInterval(outgoingTimer);
    outgoingTimer = null;
  }
}

export function stopAllRings() {
  stopIncomingRing();
  stopOutgoingRing();
}

export const sounds = {
  // Warm ascending 2-note pop like Discord join
  joinVoice() {
    if (!isSoundEnabled()) return;
    playMarimba(440, 0.16, 0, 0.14);
    playMarimba(587.33, 0.24, 0.075, 0.16);
  },
  // Soft descending 2-note drop like Discord leave
  leaveVoice() {
    if (!isSoundEnabled()) return;
    playMarimba(523.25, 0.14, 0, 0.13);
    playMarimba(329.63, 0.22, 0.08, 0.13);
  },
  mute() {
    if (!isSoundEnabled()) return;
    playClick(360, 170, 0.07, 0, 0.13);
  },
  unmute() {
    if (!isSoundEnabled()) return;
    playClick(200, 420, 0.07, 0, 0.13);
  },
  deafen() {
    if (!isSoundEnabled()) return;
    playClick(420, 240, 0.06, 0, 0.11);
    playClick(280, 140, 0.08, 0.055, 0.12);
  },
  undeafen() {
    if (!isSoundEnabled()) return;
    playClick(220, 380, 0.06, 0, 0.11);
    playClick(320, 560, 0.08, 0.055, 0.12);
  },
  screenShareStart() {
    if (!isSoundEnabled()) return;
    playMarimba(523.25, 0.18, 0, 0.11);
    playMarimba(659.25, 0.18, 0.06, 0.11);
    playMarimba(783.99, 0.28, 0.12, 0.12);
  },
  screenShareStop() {
    if (!isSoundEnabled()) return;
    playMarimba(659.25, 0.15, 0, 0.1);
    playMarimba(440, 0.22, 0.07, 0.1);
  },
  message() {
    if (!isSoundEnabled()) return;
    playMarimba(659.25, 0.1, 0, 0.08);
    playMarimba(880, 0.14, 0.05, 0.06);
  },
  // Короткий «динь» при упоминании тебя
  mention() {
    if (!isSoundEnabled()) return;
    playMarimba(880, 0.14, 0, 0.13);
    playMarimba(1318.5, 0.22, 0.07, 0.11);
  },
  // Соединение звонка: тёплый восходящий аккорд (как подключение в Discord)
  callConnected() {
    if (!isSoundEnabled()) return;
    playMarimba(440, 0.2, 0, 0.14);
    playMarimba(587.33, 0.22, 0.08, 0.15);
    playMarimba(880, 0.34, 0.16, 0.15);
  },
  // Завершение звонка: мягкий нисходящий аккорд
  callEnded() {
    if (!isSoundEnabled()) return;
    playMarimba(587.33, 0.18, 0, 0.13);
    playMarimba(440, 0.2, 0.09, 0.13);
    playMarimba(293.66, 0.34, 0.18, 0.12);
  },
  // Отклонён / занято: низкий двойной сигнал
  declined() {
    if (!isSoundEnabled()) return;
    playClick(220, 196, 0.16, 0, 0.14);
    playClick(196, 147, 0.24, 0.17, 0.14);
  },
  // Разовый проигрыватель для кнопок проверки в настройках
  incomingRingTest() {
    startIncomingRing();
    setTimeout(() => stopIncomingRing(), 7000);
  },
  outgoingRingTest() {
    startOutgoingRing();
    setTimeout(() => stopOutgoingRing(), 5000);
  },
};

// ---------------- Звуковая доска (мемные звуки всем в голосовом) ----------------
export const SOUNDBOARD_PRESETS: { id: string; label: string; icon: string }[] = [
  { id: "airhorn", label: "Клаксон", icon: "📯" },
  { id: "tada", label: "Та-дам!", icon: "🎉" },
  { id: "drumroll", label: "Барабанная дробь", icon: "🥁" },
  { id: "sad", label: "Грустный тромбон", icon: "😢" },
  { id: "pop", label: "Поп!", icon: "💥" },
  { id: "applause", label: "Аплодисменты", icon: "👏" },
];

/** Синтезирует звук звуковой доски в переданный узел (MediaStreamDestination) */
export function playSoundboardSound(
  kind: string,
  ctx: AudioContext,
  dest: AudioNode
) {
  const now = ctx.currentTime;
  const tone = (
    freq: number,
    start: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    slideTo?: number
  ) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo)
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  };
  const noise = (start: number, dur: number, vol: number, freq = 1800) => {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest);
    src.start(start);
  };

  switch (kind) {
    case "airhorn":
      tone(466, now, 0.55, "sawtooth", 0.35);
      tone(466, now, 0.55, "square", 0.18);
      tone(466, now + 0.65, 0.7, "sawtooth", 0.35);
      tone(466, now + 0.65, 0.7, "square", 0.18);
      break;
    case "tada":
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone(f, now + i * 0.13, 0.5, "triangle", 0.3)
      );
      tone(1318.5, now + 0.55, 0.8, "sine", 0.25);
      break;
    case "drumroll": {
      for (let i = 0; i < 22; i++) {
        noise(now + i * 0.09, 0.07, 0.08 + i * 0.012, 900);
      }
      noise(now + 2.05, 0.5, 0.4, 3200);
      tone(180, now + 2.05, 0.45, "sine", 0.3, 60);
      break;
    }
    case "sad":
      tone(392, now, 0.45, "sawtooth", 0.22, 370);
      tone(370, now + 0.5, 0.45, "sawtooth", 0.22, 349);
      tone(349, now + 1.0, 0.45, "sawtooth", 0.22, 330);
      tone(311, now + 1.5, 1.1, "sawtooth", 0.24, 294);
      break;
    case "pop":
      tone(300, now, 0.16, "sine", 0.5, 900);
      noise(now, 0.08, 0.25, 2500);
      break;
    case "applause":
      for (let i = 0; i < 40; i++) {
        noise(now + Math.random() * 1.6, 0.05, 0.12, 1400 + Math.random() * 1200);
      }
      break;
    default:
      tone(660, now, 0.2, "sine", 0.25);
  }
}
