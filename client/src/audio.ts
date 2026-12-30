import { loadAudioSettings, saveAudioSettings, type AudioSettings } from "./audio-settings.js";

export type { AudioSettings };

export interface AudioDebugState extends AudioSettings {
  unlocked: boolean;
  contextState: string;
  ambiencePlaying: boolean;
  lastCue: string | null;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export { loadAudioSettings };

class CoratideAudio {
  private settings: AudioSettings = loadAudioSettings();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceNodes: AudioNode[] = [];
  private ambiencePlaying = false;
  private unlocked = false;
  private lastCue: string | null = null;
  private unlocking: Promise<void> | null = null;

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  getDebugState(): AudioDebugState {
    return {
      ...this.settings,
      unlocked: this.unlocked,
      contextState: this.ctx?.state ?? "none",
      ambiencePlaying: this.ambiencePlaying,
      lastCue: this.lastCue,
    };
  }

  setVolume(volume: number): void {
    this.settings.volume = clamp01(volume);
    this.persistAndApply();
  }

  setMuted(muted: boolean): void {
    this.settings.muted = muted;
    this.persistAndApply();
  }

  setSfx(sfx: number): void {
    this.settings.sfx = clamp01(sfx);
    this.persistAndApply();
  }

  setAmbience(ambience: number): void {
    this.settings.ambience = clamp01(ambience);
    this.persistAndApply();
  }

  async unlock(): Promise<void> {
    if (this.unlocking) return this.unlocking;
    this.unlocking = this.unlockInternal();
    try {
      await this.unlocking;
    } finally {
      this.unlocking = null;
    }
  }

  playClick(): void {
    this.lastCue = "click";
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.sfxGain!);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  playVolley(heavy = false): void {
    this.lastCue = heavy ? "volley-heavy" : "volley";
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const duration = heavy ? 0.28 : 0.18;
    const noise = this.noiseBuffer(duration);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(heavy ? 280 : 420, now);
    filter.frequency.exponentialRampToValueAtTime(90, now + duration);
    filter.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(heavy ? 0.42 : 0.28, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain!);
    src.start(now);
    src.stop(now + duration);

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(heavy ? 140 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + duration);
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.exponentialRampToValueAtTime(heavy ? 0.16 : 0.1, now + 0.01);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(oscGain);
    oscGain.connect(this.sfxGain!);
    osc.start(now);
    osc.stop(now + duration);
  }

  playSonar(): void {
    this.lastCue = "sonar";
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    for (const [delay, freq, amp] of [
      [0, 880, 0.22],
      [0.16, 660, 0.12],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + delay + 0.22);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(amp, now + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.28);
      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(now + delay);
      osc.stop(now + delay + 0.3);
    }
  }

  private persistAndApply(): void {
    saveAudioSettings(this.settings);
    this.applyGains();
  }

  private applyGains(): void {
    if (!this.master || !this.sfxGain || !this.ambienceGain || !this.ctx) return;
    const master = this.settings.muted ? 0 : this.settings.volume;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(master, now, 0.02);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfx, now, 0.02);
    this.ambienceGain.gain.setTargetAtTime(this.settings.ambience, now, 0.04);
  }

  private ready(): boolean {
    return Boolean(this.unlocked && this.ctx && this.ctx.state === "running" && this.sfxGain);
  }

  private async unlockInternal(): Promise<void> {
    const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!this.ctx) {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambienceGain = this.ctx.createGain();
      this.sfxGain.connect(this.master);
      this.ambienceGain.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.applyGains();
    }
    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
    this.unlocked = this.ctx.state === "running";
    if (this.unlocked) this.startAmbience();
  }

  private startAmbience(): void {
    if (!this.ctx || !this.ambienceGain || this.ambiencePlaying) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const rumble = ctx.createBufferSource();
    rumble.buffer = this.noiseBuffer(2.4, true);
    rumble.loop = true;
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.value = 180;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.22;
    rumble.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(this.ambienceGain);
    rumble.start(now);

    const wash = ctx.createBufferSource();
    wash.buffer = this.noiseBuffer(3.1, true);
    wash.loop = true;
    const washFilter = ctx.createBiquadFilter();
    washFilter.type = "bandpass";
    washFilter.frequency.value = 640;
    washFilter.Q.value = 0.55;
    const washGain = ctx.createGain();
    washGain.gain.value = 0.05;
    wash.connect(washFilter);
    washFilter.connect(washGain);
    washGain.connect(this.ambienceGain);
    wash.start(now);

    const drone = ctx.createOscillator();
    drone.type = "sine";
    drone.frequency.value = 58;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.045;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.018;
    lfo.connect(lfoGain);
    lfoGain.connect(droneGain.gain);
    drone.connect(droneGain);
    droneGain.connect(this.ambienceGain);
    drone.start(now);
    lfo.start(now);

    this.ambienceNodes = [rumble, wash, drone, lfo];
    this.ambiencePlaying = true;
  }

  private noiseBuffer(seconds: number, brown = false): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.5;
      } else {
        data[i] = white;
      }
    }
    return buffer;
  }
}

let singleton: CoratideAudio | null = null;
let loadPromise: Promise<CoratideAudio> | null = null;

export function peekAudio(): CoratideAudio | null {
  return singleton;
}

export async function loadAudio(): Promise<CoratideAudio> {
  if (singleton) return singleton;
  if (!loadPromise) {
    loadPromise = Promise.resolve().then(() => {
      singleton = new CoratideAudio();
      return singleton;
    });
  }
  return loadPromise;
}

export function bindAudioUnlock(target: Window | Document | HTMLElement = window): void {
  const unlock = () => {
    void loadAudio().then((audio) => audio.unlock());
  };
  target.addEventListener("pointerdown", unlock, { once: true });
  target.addEventListener("keydown", unlock, { once: true });
}

export function playUiClick(): void {
  void loadAudio().then((audio) => {
    void audio.unlock().then(() => audio.playClick());
  });
}
