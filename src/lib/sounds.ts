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
