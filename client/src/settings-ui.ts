import { loadAudioSettings, saveAudioSettings, type AudioSettings } from "./audio-settings.js";

async function audioApi() {
  return import("./audio.js");
}

export function mountAudioSettings(root: HTMLElement): void {
  const settings = loadAudioSettings();
  root.innerHTML = `
    <label class="audio-label">Vol
      <input id="audio-volume" type="range" min="0" max="1" step="0.01" value="${settings.volume}" />
    </label>
    <label class="audio-label">SFX
      <input id="audio-sfx" type="range" min="0" max="1" step="0.01" value="${settings.sfx}" />
    </label>
    <label class="audio-label">Amb
      <input id="audio-ambience" type="range" min="0" max="1" step="0.01" value="${settings.ambience}" />
    </label>
    <button id="audio-mute" type="button">${settings.muted ? "Unmute" : "Mute"}</button>
  `;
  const volume = root.querySelector<HTMLInputElement>("#audio-volume")!;
  const sfx = root.querySelector<HTMLInputElement>("#audio-sfx")!;
  const ambience = root.querySelector<HTMLInputElement>("#audio-ambience")!;
  const mute = root.querySelector<HTMLButtonElement>("#audio-mute")!;

  const sync = (next: AudioSettings) => {
    volume.value = String(next.volume);
    sfx.value = String(next.sfx);
    ambience.value = String(next.ambience);
    mute.textContent = next.muted ? "Unmute" : "Mute";
    mute.classList.toggle("active", next.muted);
  };

  const persist = (patch: Partial<AudioSettings>) => {
    const next = { ...loadAudioSettings(), ...patch };
    saveAudioSettings(next);
    sync(next);
    return next;
  };

  volume.addEventListener("input", () => {
    persist({ volume: Number(volume.value) });
    void audioApi().then(async (mod) => {
      (await mod.loadAudio()).setVolume(Number(volume.value));
    });
  });
  sfx.addEventListener("input", () => {
    persist({ sfx: Number(sfx.value) });
    void audioApi().then(async (mod) => {
      (await mod.loadAudio()).setSfx(Number(sfx.value));
    });
  });
  ambience.addEventListener("input", () => {
    persist({ ambience: Number(ambience.value) });
    void audioApi().then(async (mod) => {
      (await mod.loadAudio()).setAmbience(Number(ambience.value));
    });
  });
  mute.addEventListener("click", () => {
    const next = persist({ muted: !loadAudioSettings().muted });
    void audioApi().then(async (mod) => {
      mod.playUiClick();
      (await mod.loadAudio()).setMuted(next.muted);
    });
  });
}
