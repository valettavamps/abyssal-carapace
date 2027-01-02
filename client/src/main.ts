import "./style.css";
import { getOrCreatePlayerId, sendAction, syncSeq } from "./api.js";
import { UnderwaterScene } from "./scene.js";
import { renderContextMenu, renderHud, renderLeft, renderRight, renderZoneMap } from "./ui.js";
import { connectAndLinkWallet, emptyWalletUi, fetchWalletLink, type WalletUiState } from "./wallet.js";
import { activateNftSkin, loadOwnedNfts, loadPaintBayReceipts } from "./paint-bay.js";
import { CarrierLink, fetchStateWithBackoff } from "./link.js";
import { mountAudioSettings } from "./settings-ui.js";
import { loadAudioSettings, type AudioSettings } from "./audio-settings.js";
import type { AudioDebugState } from "./audio.js";
import type { OwnedNftView } from "./ui.js";
import type { GameAction, PlayerSnapshot, QualityLevel } from "@abyssal/shared";
import { applyPhoneShell, detectPhoneLike, mountPhoneControls, resolveHudLayout } from "./phone.js";

const canvas = document.querySelector<HTMLCanvasElement>("#viewport")!;
const hud = document.querySelector<HTMLElement>("#hud-stats")!;
const left = document.querySelector<HTMLElement>("#left-panel")!;
const right = document.querySelector<HTMLElement>("#right-panel")!;
const status = document.querySelector<HTMLElement>("#status-bar")!;
const qualityToggle = document.querySelector<HTMLElement>("#quality-toggle")!;
const audioSettings = document.querySelector<HTMLElement>("#audio-settings")!;
const brandZone = document.querySelector<HTMLElement>("#brand-zone")!;
const zoneMapEl = document.querySelector<HTMLElement>("#zone-map")!;
const contextMenu = document.querySelector<HTMLElement>("#context-menu")!;

const consoleErrors: string[] = [];
const consoleWarnings: string[] = [];
const origError = console.error.bind(console);
const origWarn = console.warn.bind(console);
console.error = (...args: unknown[]) => {
  consoleErrors.push(args.map(String).join(" "));
  origError(...args);
};
console.warn = (...args: unknown[]) => {
  consoleWarnings.push(args.map(String).join(" "));
  origWarn(...args);
};
window.addEventListener("error", (e) => consoleErrors.push(e.message));
window.addEventListener("unhandledrejection", (e) => consoleErrors.push(String(e.reason)));

const playerId = getOrCreatePlayerId();
const phoneLike = detectPhoneLike();
const hudLayout = resolveHudLayout();
applyPhoneShell(phoneLike, hudLayout);
const scene = new UnderwaterScene(canvas);
const selected = { a: "", b: "" };
let snapshot: PlayerSnapshot | null = null;
let walletUi: WalletUiState = emptyWalletUi();
let ownedNfts: OwnedNftView[] = [];
let receiptNote = "";
let lastError = "";
let lastPaintKey = "";
let lastCombatSfx = "";
const link = new CarrierLink(playerId, (next) => {
  snapshot = next;
  syncSeq(next.combat?.lastSeq);
  scene.applySnapshot(next);
  maybePlayCombatSfx(next);
  paint();
});

function applySnapshot(next: PlayerSnapshot): void {
  snapshot = next;
  syncSeq(next.combat?.lastSeq);
  scene.applySnapshot(next);
  maybePlayCombatSfx(next);
}

async function audioApi() {
  return import("./audio.js");
}

function playUiClick(): void {
  void audioApi().then((mod) => mod.playUiClick());
}

function maybePlayCombatSfx(next: PlayerSnapshot): void {
  const key = `${next.combatLog?.length ?? 0}:${next.combatLog?.at(-1)?.note ?? ""}`;
  if (!lastCombatSfx) {
    lastCombatSfx = key;
    return;
  }
  if (key === lastCombatSfx) return;
  lastCombatSfx = key;
  const note = next.combatLog?.at(-1)?.note ?? "";
  if (/volley|missile|torpedo|fire|hit|damage/i.test(note)) {
    void audioApi().then(async (mod) => (await mod.loadAudio()).playVolley(/heavy/i.test(note)));
  }
}

async function refresh(): Promise<void> {
  applySnapshot(await fetchStateWithBackoff(playerId));
}

async function act(action: GameAction): Promise<void> {
  try {
    playUiClick();
    if (action.type === "fire") {
      void audioApi().then(async (mod) => (await mod.loadAudio()).playVolley(action.volley === "heavy"));
    }
    if (action.type === "sweep") {
      void audioApi().then(async (mod) => (await mod.loadAudio()).playSonar());
    }
    if (action.type === "saveBookmark" && action.bookmarkScope === "guild" && !snapshot?.guildId) {
      snapshot = await sendAction(playerId, { type: "createGuild", guildName: "Reef Compact" });
    }
    applySnapshot(await sendAction(playerId, action));
    lastError = "";
    paint();
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    status.innerHTML = `<span class="error">${lastError}</span>`;
  }
}

function openMenu(landmarkId: string, x: number, y: number): void {
  renderContextMenu(contextMenu, landmarkId, x, y, { act });
}

function paintKey(next: PlayerSnapshot | null): string {
  if (!next) return "";
  return [
    next.zoneId,
    next.coralOre,
    next.credits,
    next.docked,
    next.guildId ?? "",
    next.nav?.mode ?? "",
    next.derived.speed,
    next.derived.cargoUsed,
    next.overview.map((entry) => entry.id).join(","),
    Object.values(next.drones)
      .map((drone) => drone.status)
      .join(","),
    next.bays.map((bay) => bay.fitting).join(","),
    next.skills.manuals.map((manual) => `${manual.id}:${manual.injected}`).join(","),
    next.training ? `${next.training.skillId}:${Math.round(next.training.remainingMs / 1000)}` : "",
    next.mining.active,
    next.hatchery.pilots.length,
    next.personalBookmarks?.length ?? 0,
    next.guildBookmarks?.length ?? 0,
    next.combat?.cracked ?? false,
    next.combat?.awaitingChoice ?? false,
    next.nearby?.map((entry) => entry.id).join(",") ?? "",
    next.wrecks?.map((wreck) => wreck.id).join(",") ?? "",
    next.guild?.memberIds.join(",") ?? "",
    next.guild?.chat.length ?? 0,
    lastError,
    next.outposts?.map((outpost) => `${outpost.id}:${outpost.hull}`).join(",") ?? "",
    next.vulnerability?.open ?? false,
    JSON.stringify(next.cosmetics ?? {}),
    walletUi.pubkey ?? "",
    ownedNfts.map((nft) => nft.mint).join(","),
    receiptNote,
  ].join("|");
}

let lastCombatKey = "";

function paintCombat(): void {
  if (!snapshot) return;
  const key = [
    snapshot.combat?.hull ?? 0,
    snapshot.combat?.shield ?? 0,
    snapshot.combat?.guardHp ?? 0,
    snapshot.combat?.awaitingChoice ?? false,
    snapshot.combatLog?.length ?? 0,
    snapshot.combatLog?.at(-1)?.note ?? "",
  ].join("|");
  if (key === lastCombatKey) return;
  lastCombatKey = key;
  const log = left.querySelector("#combat-log");
  if (log) {
    log.innerHTML =
      (snapshot.combatLog ?? [])
        .slice(-8)
        .map((entry) => `<div class="row combat-row" data-kind="${entry.kind}"><span>${entry.note}</span><span class="pill">${entry.kind}</span></div>`)
        .join("") || `<p class="muted">No combat ticks yet. Twilight and Abyssal allow PvP.</p>`;
  }
}

async function connectWallet(preferred: "phantom" | "solflare"): Promise<void> {
  try {
    walletUi = await connectAndLinkWallet(playerId, preferred);
    lastError = "";
    lastPaintKey = "";
    paint();
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    status.innerHTML = `<span class="error">${lastError}</span>`;
  }
}

async function readNfts(): Promise<void> {
  try {
    const body = await loadOwnedNfts(playerId);
    ownedNfts = (body.nfts ?? []) as OwnedNftView[];
    lastError = "";
    lastPaintKey = "";
    paint();
  } catch (err) {
    lastError = err instanceof Error ? err.message : "devnet busy, try again";
    lastPaintKey = "";
    paint();
    status.innerHTML = `<span class="error">${lastError}</span>`;
  }
}

async function activateNft(mint: string, currency: "SOL" | "USDC"): Promise<void> {
  try {
    const body = await activateNftSkin(playerId, mint, currency);
    snapshot = body.snapshot ?? snapshot;
    if (snapshot) scene.applySnapshot(snapshot);
    receiptNote = `${body.receipt.currency} fee ${body.receipt.feeLamports ?? body.receipt.feeUsdcUnits} · ${body.receipt.signature}`;
    lastError = "";
    lastPaintKey = "";
    paint();
  } catch (err) {
    lastError = err instanceof Error ? err.message : "devnet busy, try again";
    lastPaintKey = "";
    paint();
    status.innerHTML = `<span class="error">${lastError}</span>`;
  }
}

function paint(): void {
  renderHud(hud, snapshot, scene.fps, walletUi);
  if (snapshot) {
    brandZone.textContent = walletUi.linked
      ? `${snapshot.zone.name} · Gate 3 · wallet linked`
      : `${snapshot.zone.name} · Gate 3 · no wallet`;
  }
  const key = paintKey(snapshot);
  if (key !== lastPaintKey) {
    renderLeft(
      left,
      snapshot,
      { act, onLandmarkMenu: openMenu, onConnectWallet: connectWallet, onLoadNfts: readNfts, onActivateNft: activateNft, nftError: lastError },
      walletUi,
      ownedNfts,
      receiptNote,
    );
    renderRight(right, snapshot, { act }, selected);
    renderZoneMap(zoneMapEl, snapshot);
    lastPaintKey = key;
    lastCombatKey = "";
  }
  paintCombat();
  if (snapshot) {
    status.textContent = lastError
      ? lastError
      : `Guest ${playerId} · ${snapshot.zone.name} · ore ${snapshot.coralOre.toFixed(1)} · models ${scene.loadedModels.size}`;
  }
}

async function probeQuality(): Promise<void> {
  if (localStorage.getItem("coratide-quality") || localStorage.getItem("abyssal-carapace-quality")) return;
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
  if (localStorage.getItem("coratide-quality") || localStorage.getItem("abyssal-carapace-quality")) return;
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
    playUiClick();
    scene.setQuality(btn.dataset.quality as QualityLevel, true);
    syncQualityButtons();
  };
});

async function boot(): Promise<void> {
  status.textContent = "Loading Coratide waters and .glb roster…";
  mountAudioSettings(audioSettings);
  if (phoneLike) {
    mountPhoneControls({
      onMove: (move) => scene.setTouchMove(move),
      onMenu: () => undefined,
      onLock: () => {
        const nearest = snapshot?.nearby?.[0]?.id;
        if (nearest) void act({ type: "lockTarget", targetId: nearest });
      },
      onFire: () => void act({ type: "fire", volley: "standard" }),
    });
  }
  void audioApi().then((mod) => mod.bindAudioUnlock(window));
  scene.onContextLandmark = openMenu;
  await scene.loadModels();
  syncQualityButtons();
  await refresh();
  walletUi = await fetchWalletLink(playerId);
  link.start();
  const receipts = await loadPaintBayReceipts(playerId);
  const last = receipts.at(-1);
  if (last) {
    receiptNote = `${last.currency} fee ${last.feeLamports ?? last.feeUsdcUnits} · memo ${last.memo} · ${last.signature}`;
  }
  paint();
  status.textContent = `Sunlit Shallows online · ${scene.loadedModels.size} .glb models loaded`;

  let lastHud = 0;
  const loop = (now: number) => {
    scene.update();
    if (now - lastHud > 250) {
      const meter = hud.querySelector("#fps-meter");
      if (meter) meter.textContent = String(scene.fps);
      else renderHud(hud, snapshot, scene.fps, walletUi);
      lastHud = now;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  await probeQuality();
  syncQualityButtons();

  setInterval(() => {
    if (link.getDebugState().mode === "websocket" && link.getDebugState().connected) return;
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
    if (snapshot.nav?.mode && snapshot.nav.mode !== "idle") return;
    const pos = scene.carrierPosition();
    const drift = Math.hypot(pos.x - snapshot.position.x, pos.y - snapshot.position.y, pos.z - snapshot.position.z);
    if (drift < 0.35) return;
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
      getConsoleWarnings: () => string[];
      getWebglErrors: () => string[];
      getAudio: () => AudioDebugState | (AudioSettings & { unlocked: boolean; lastCue: string | null; ambiencePlaying: boolean; contextState: string });
      getLink: () => ReturnType<CarrierLink["getDebugState"]>;
      unlockAudio: () => Promise<void>;
      act: (action: GameAction) => Promise<void>;
      repaint: () => void;
      setQuality: (level: QualityLevel) => void;
      getQuality: () => QualityLevel;
      getDetectedQuality: () => QualityLevel;
      frameShot: (shot: string) => void;
      openMenu: (landmarkId: string, x: number, y: number) => void;
      getWorldModels: () => string[];
      getWallet: () => WalletUiState;
      getTouchMove: () => { x: number; y: number; climb: number };
      setTouchMove: (move: { x: number; y: number; climb: number }) => void;
      isPhoneLike: () => boolean;
      getHudLayout: () => string;
      getCarrierPosition: () => { x: number; y: number; z: number };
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
  getConsoleWarnings: () => consoleWarnings,
  getWebglErrors: () => scene.webglErrors,
      getAudio: () => ({
        ...loadAudioSettings(),
        unlocked: false,
        contextState: "none",
        lastCue: null,
        ambiencePlaying: false,
      }),
      getLink: () => link.getDebugState(),
      unlockAudio: async () => {
        const mod = await audioApi();
        const audio = await mod.loadAudio();
        await audio.unlock();
      },
      act,
      repaint: () => paint(),
      setQuality: (level) => {
        scene.setQuality(level, true);
        syncQualityButtons();
      },
      getQuality: () => scene.getQuality(),
      getDetectedQuality: () => scene.getDetectedQuality(),
      frameShot: (shot) => {
        document.body.classList.toggle("capture-clean", shot !== "ui" && shot !== "map" && shot !== "overview" && shot !== "anomaly" && shot !== "combat" && shot !== "guard" && shot !== "wreck" && shot !== "nest" && shot !== "guild" && shot !== "outpost" && shot !== "ac6-loop");
        document.body.classList.toggle("ac6-compare", shot === "ac6-compare");
        document.body.classList.toggle("capture-map", shot === "map");
        scene.frameShot(shot);
      },
      openMenu,
      getWorldModels: () => scene.loadedWorldModels(),
      getWallet: () => walletUi,
      getTouchMove: () => scene.getTouchMove(),
      setTouchMove: (move) => scene.setTouchMove(move),
      isPhoneLike: () => phoneLike,
      getHudLayout: () => document.body.dataset.hud ?? "desktop",
      getCarrierPosition: () => scene.carrierPosition(),
    };
