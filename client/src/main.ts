import "./style.css";
import { fetchState, getOrCreatePlayerId, sendAction } from "./api.js";
import { UnderwaterScene } from "./scene.js";
import { renderHud, renderLeft, renderRight } from "./ui.js";
import type { GameAction, PlayerSnapshot, QualityLevel } from "@abyssal/shared";

const canvas = document.querySelector<HTMLCanvasElement>("#viewport")!;
const hud = document.querySelector<HTMLElement>("#hud-stats")!;
const left = document.querySelector<HTMLElement>("#left-panel")!;
const right = document.querySelector<HTMLElement>("#right-panel")!;
const status = document.querySelector<HTMLElement>("#status-bar")!;
const qualityToggle = document.querySelector<HTMLElement>("#quality-toggle")!;

const consoleErrors: string[] = [];
const origError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  consoleErrors.push(args.map(String).join(" "));
  origError(...args);
};
window.addEventListener("error", (e) => consoleErrors.push(e.message));
window.addEventListener("unhandledrejection", (e) => consoleErrors.push(String(e.reason)));

const playerId = getOrCreatePlayerId();
const scene = new UnderwaterScene(canvas);
const selected = { a: "", b: "" };
let snapshot: PlayerSnapshot | null = null;
let lastError = "";

async function refresh(): Promise<void> {
  snapshot = await fetchState(playerId);
  scene.applySnapshot(snapshot);
}

async function act(action: GameAction): Promise<void> {
  try {
    snapshot = await sendAction(playerId, action);
    scene.applySnapshot(snapshot);
    lastError = "";
    paint();
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    status.innerHTML = `<span class="error">${lastError}</span>`;
  }
}

function paint(): void {
  renderHud(hud, snapshot, scene.fps);
  renderLeft(left, snapshot, { act });
  renderRight(right, snapshot, { act }, selected);
  if (snapshot) {
    status.textContent = lastError
      ? lastError
      : `Guest ${playerId} · ore ${snapshot.coralOre.toFixed(1)} · pilots ${snapshot.hatchery.pilots.length}/12 · models ${scene.loadedModels.size}/7`;
  }
}

async function probeQuality(): Promise<void> {
  if (localStorage.getItem("abyssal-carapace-quality")) return;
  const samples: number[] = [];
  const started = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      samples.push(scene.fps);
      if (performance.now() - started > 1200) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const measured = samples.filter((fps) => fps > 0);
  const probeFps = measured.length ? measured.reduce((a, b) => a + b, 0) / measured.length : scene.fps;
  if (localStorage.getItem("abyssal-carapace-quality")) return;
  if (probeFps > 0 && probeFps < 30 && scene.getQuality() !== "low") {
    scene.setQuality("low", false);
    syncQualityButtons();
  }
}

function syncQualityButtons(): void {
  const level = scene.getQuality();
  qualityToggle.querySelectorAll<HTMLButtonElement>("[data-quality]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.quality === level);
  });
}

qualityToggle.querySelectorAll<HTMLButtonElement>("[data-quality]").forEach((btn) => {
  btn.onclick = () => {
    scene.setQuality(btn.dataset.quality as QualityLevel, true);
    syncQualityButtons();
  };
});

async function boot(): Promise<void> {
  status.textContent = "Loading Sunlit Shallows and .glb roster…";
  await scene.loadModels();
  syncQualityButtons();
  await refresh();
  paint();
  status.textContent = `Sunlit Shallows online · ${scene.loadedModels.size} .glb models loaded`;

  let lastHud = 0;
  const loop = (now: number) => {
    scene.update();
    if (now - lastHud > 250) {
      renderHud(hud, snapshot, scene.fps);
      lastHud = now;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  await probeQuality();
  syncQualityButtons();

  setInterval(() => {
    refresh()
      .then(() => {
        paint();
      })
      .catch((err) => {
        lastError = err instanceof Error ? err.message : String(err);
      });
  }, 2000);

  setInterval(() => {
    if (!snapshot) return;
    const pos = scene.carrierPosition();
    sendAction(playerId, { type: "setPosition", position: pos }).catch(() => undefined);
  }, 2000);
}

boot().catch((err) => {
  lastError = err instanceof Error ? err.message : String(err);
  status.innerHTML = `<span class="error">${lastError}</span>`;
  console.error(err);
});

declare global {
  interface Window {
    __ABYSSAL__: {
      playerId: string;
      getSnapshot: () => PlayerSnapshot | null;
      getFps: () => number;
      getRenderStats: () => {
        ms: number;
        updateMs: number;
        calls: number;
        triangles: number;
        passes: number;
        pixelRatio: number;
        bufferWidth: number;
        bufferHeight: number;
        antialias: boolean;
        samples: number;
      };
      frameForCapture: () => void;
      getLoadedModels: () => string[];
      getConsoleErrors: () => string[];
      getWebglErrors: () => string[];
      act: (action: GameAction) => Promise<void>;
      repaint: () => void;
      setQuality: (level: QualityLevel) => void;
      getQuality: () => QualityLevel;
      getDetectedQuality: () => QualityLevel;
    };
  }
}

window.__ABYSSAL__ = {
  playerId,
  getSnapshot: () => snapshot,
      getFps: () => scene.fps,
      getRenderStats: () => ({
        ms: scene.lastRenderMs,
        updateMs: scene.lastUpdateMs,
        calls: scene.drawCalls,
        triangles: scene.triangles,
        passes: scene.renderPasses,
        pixelRatio: scene.pixelRatio,
        bufferWidth: scene.renderer.domElement.width,
        bufferHeight: scene.renderer.domElement.height,
        antialias: scene.antialias,
        samples: scene.renderer.getContext().getParameter(scene.renderer.getContext().SAMPLES) as number,
      }),
      frameForCapture: () => scene.frameForCapture(),
      getLoadedModels: () => [...scene.loadedModels],
  getConsoleErrors: () => consoleErrors,
  getWebglErrors: () => scene.webglErrors,
      act,
      repaint: () => paint(),
      setQuality: (level) => {
        scene.setQuality(level, true);
        syncQualityButtons();
      },
      getQuality: () => scene.getQuality(),
      getDetectedQuality: () => scene.getDetectedQuality(),

    };
