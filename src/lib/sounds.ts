// Pure Web Audio API Discord-like sound effects (zero external files)

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  freq: number,
  duration: number,
  startOffset = 0,
  type: OscillatorType = "sine",
  volume = 0.08
) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem("cordly_sounds") !== "off";
}

export function setSoundEnabled(on: boolean) {
  if (typeof window === "undefined") return;
  localStorage.setItem("cordly_sounds", on ? "on" : "off");
}

export const sounds = {
  joinVoice() {
    if (!isSoundEnabled()) return;
    playTone(523.25, 0.12, 0, "sine", 0.09); // C5
    playTone(659.25, 0.16, 0.08, "sine", 0.09); // E5
  },
  leaveVoice() {
    if (!isSoundEnabled()) return;
    playTone(587.33, 0.12, 0, "sine", 0.08); // D5
    playTone(392.0, 0.18, 0.09, "sine", 0.08); // G4
  },
  mute() {
    if (!isSoundEnabled()) return;
    playTone(340, 0.07, 0, "triangle", 0.07);
    playTone(250, 0.09, 0.05, "triangle", 0.06);
  },
  unmute() {
    if (!isSoundEnabled()) return;
    playTone(320, 0.07, 0, "triangle", 0.07);
    playTone(460, 0.09, 0.05, "triangle", 0.07);
  },
  deafen() {
    if (!isSoundEnabled()) return;
    playTone(280, 0.08, 0, "sine", 0.08);
    playTone(190, 0.12, 0.06, "sine", 0.07);
  },
  undeafen() {
    if (!isSoundEnabled()) return;
    playTone(300, 0.08, 0, "sine", 0.08);
    playTone(520, 0.12, 0.06, "sine", 0.08);
  },
  screenShareStart() {
    if (!isSoundEnabled()) return;
    playTone(440, 0.09, 0, "sine", 0.08);
    playTone(554.37, 0.09, 0.07, "sine", 0.08);
    playTone(659.25, 0.16, 0.14, "sine", 0.08);
  },
  screenShareStop() {
    if (!isSoundEnabled()) return;
    playTone(659.25, 0.09, 0, "sine", 0.07);
    playTone(440, 0.16, 0.08, "sine", 0.07);
  },
  message() {
    if (!isSoundEnabled()) return;
    playTone(720, 0.07, 0, "sine", 0.05);
  },
};
