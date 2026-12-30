import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiBase = process.env.CORATIDE_API ?? "http://127.0.0.1:8787";
const clientBase = process.env.CORATIDE_CLIENT ?? "http://127.0.0.1:5173";
const artifactDir = "/opt/cursor/artifacts";
const playerId = `ac8-${Date.now().toString(36)}`;

async function api(pathname, init) {
  const res = await fetch(`${apiBase}${pathname}`, init);
  const body = await res.json();
  return { res, body };
}

async function act(type, extra = {}) {
  const state = await api(`/api/player/${playerId}/state`);
  const seq = (state.body.combat?.lastSeq ?? 0) + 1;
  const result = await api(`/api/player/${playerId}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type, seq, ...extra }),
  });
  if (!result.res.ok) {
    const reason = String(result.body.error ?? result.body.reason ?? "");
    if (/already/i.test(reason)) return state.body;
    throw new Error(`${type} failed: ${reason}`);
  }
  return result.body;
}

async function ensureWorker() {
  try {
    const health = await api("/api/health");
    if (health.body.ok) return null;
  } catch {
    // start local worker
  }
  const child = spawn("npm", ["run", "dev:worker"], { cwd: root, stdio: "ignore", detached: true });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const health = await api("/api/health");
      if (health.body.ok) return child;
    } catch {
      // retry
    }
  }
  throw new Error("Worker did not become healthy");
}

async function ensureClient() {
  try {
    const res = await fetch(`${clientBase}/`);
    if (res.ok) return null;
  } catch {
    // start vite
  }
  const child = spawn("npm", ["run", "dev:client"], { cwd: root, stdio: "ignore", detached: true });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const res = await fetch(`${clientBase}/`);
      if (res.ok) return child;
    } catch {
      // retry
    }
  }
  throw new Error("Client did not become ready");
}

async function cdp(ws, method, params = {}) {
  const id = ++cdp.seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    const onMessage = (event) => {
      const msg = JSON.parse(typeof event.data === "string" ? event.data : event.data.toString());
      if (msg.id !== id) return;
      ws.removeEventListener("message", onMessage);
      if (msg.error) reject(new Error(msg.error.message ?? JSON.stringify(msg.error)));
      else resolve(msg.result);
    };
    ws.addEventListener("message", onMessage);
  });
}
cdp.seq = 0;

async function waitReady(ws) {
  for (let i = 0; i < 80; i++) {
    const evalReady = await cdp(ws, "Runtime.evaluate", {
      expression: `Boolean(
        window.__ABYSSAL__ &&
        window.__ABYSSAL__.getLoadedModels().length >= 7 &&
        window.__ABYSSAL__.getSnapshot() &&
        (document.querySelector("#status-bar")?.textContent ?? "").includes("models")
      )`,
      returnByValue: true,
    });
    if (evalReady.result?.value) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Client scene did not finish loading");
}

async function evaluate(ws, expression) {
  const result = await cdp(ws, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? "evaluate failed");
  }
  return result.result?.value;
}

function snapshotKey(snap) {
  return {
    playerId: snap.playerId,
    zoneId: snap.zoneId,
    coralOre: snap.coralOre,
    drones: Object.fromEntries(Object.entries(snap.drones).map(([role, drone]) => [role, drone.status])),
    skills: snap.skills.injectedTrees,
    training: snap.training?.skillId ?? null,
    cargo: snap.derived.cargoCapacity,
    cosmetics: snap.cosmetics,
  };
}

async function run() {
  await mkdir(artifactDir, { recursive: true });
  const worker = await ensureWorker();
  const client = await ensureClient();
  await api(`/api/player/${playerId}/state`);
  await act("claimStarter");
  const start = (await api(`/api/player/${playerId}/state`)).body;
  const weapons = start.skills.manuals.find((manual) => manual.treeId === "weapons");
  if (weapons) await act("injectManual", { manualId: weapons.id });
  const hauling = start.skills.manuals.find((manual) => manual.treeId === "hauling_cargo");
  if (hauling) await act("injectManual", { manualId: hauling.id });
  await act("fitBay", { bayIndex: 3, fitting: "cargo_pod" });

  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let zeros = 0;
  while (zeros < raw.length && raw[zeros] === 0) zeros++;
  const digits = [0];
  for (let i = zeros; i < raw.length; i++) {
    let carry = raw[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  const pubkey = "1".repeat(zeros) + digits.reverse().map((d) => alphabet[d]).join("");
  const linked = await api("/api/fixtures/link-wallet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ playerId, pubkey }),
  });
  if (!linked.res.ok) throw new Error(`wallet fixture link failed: ${linked.body.error ?? linked.res.status}`);

  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu=false",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--autoplay-policy=no-user-gesture-required",
      "--no-sandbox",
      "--remote-debugging-port=9224",
      "--user-data-dir=/tmp/coratide-ac8-chrome",
      "--window-size=1440,900",
      `${clientBase}/?player=${playerId}`,
    ],
    { stdio: "ignore" },
  );

  let ws;
  const proof = {
    playerId,
    volumePersisted: false,
    mutePersisted: false,
    reconnect: false,
    walletRestored: false,
    dronesRestored: false,
    skillsRestored: false,
    socketCount: 0,
    consoleErrors: [],
    webglErrors: [],
    mapWarnings: 0,
    fps: 0,
    audio: null,
    link: null,
  };

  try {
    let version;
    for (let i = 0; i < 30; i++) {
      try {
        version = await (await fetch("http://127.0.0.1:9224/json/version")).json();
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (!version?.webSocketDebuggerUrl) throw new Error("Chrome DevTools did not start");
    const pages = await (await fetch("http://127.0.0.1:9224/json/list")).json();
    const page = pages.find((entry) => entry.type === "page") ?? pages[0];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });
    await cdp(ws, "Runtime.enable");
    await cdp(ws, "Page.enable");
    await waitReady(ws);

    await evaluate(ws, `document.querySelector("#audio-volume").value = "0.37"; document.querySelector("#audio-volume").dispatchEvent(new Event("input"));`);
    await evaluate(ws, `document.querySelector("#audio-mute").click()`);
    await evaluate(ws, `window.__ABYSSAL__.unlockAudio()`);
    await new Promise((r) => setTimeout(r, 400));

    const stored = await evaluate(ws, `JSON.parse(localStorage.getItem("coratide-audio") || "{}")`);
    if (Math.abs((stored.volume ?? 0) - 0.37) > 0.001) throw new Error(`volume was not stored: ${JSON.stringify(stored)}`);
    if (!stored.muted) throw new Error("mute was not stored");

    await cdp(ws, "Page.reload", { ignoreCache: true });
    await new Promise((r) => setTimeout(r, 800));
    await waitReady(ws);
    const afterReloadAudio = await evaluate(
      ws,
      `({
        stored: JSON.parse(localStorage.getItem("coratide-audio") || "{}"),
        volume: document.querySelector("#audio-volume")?.value,
        mute: document.querySelector("#audio-mute")?.textContent,
        audio: window.__ABYSSAL__.getAudio(),
      })`,
    );
    proof.volumePersisted = Math.abs(Number(afterReloadAudio.volume) - 0.37) < 0.001 && Math.abs((afterReloadAudio.stored.volume ?? 0) - 0.37) < 0.001;
    proof.mutePersisted = Boolean(afterReloadAudio.stored.muted) && /unmute/i.test(afterReloadAudio.mute ?? "");
    if (!proof.volumePersisted) throw new Error(`volume did not persist: ${JSON.stringify(afterReloadAudio)}`);
    if (!proof.mutePersisted) throw new Error(`mute did not persist: ${JSON.stringify(afterReloadAudio)}`);

    await evaluate(ws, `document.querySelector("#audio-mute").click()`);
    await evaluate(ws, `window.__ABYSSAL__.unlockAudio()`);

    for (const role of ["miner", "missile", "ewar", "scanner", "guard"]) {
      await evaluate(ws, `window.__ABYSSAL__.act({ type: "launchDrone", role: ${JSON.stringify(role)} })`);
    }
    await evaluate(ws, `window.__ABYSSAL__.act({ type: "sweep" })`);
    await evaluate(ws, `window.__ABYSSAL__.act({ type: "lockTarget", targetId: window.__ABYSSAL__.getSnapshot()?.nearby?.[0]?.id ?? "none" })`).catch(() => undefined);
    await cdp(ws, "Input.dispatchKeyEvent", { type: "keyDown", key: "w", code: "KeyW", windowsVirtualKeyCode: 87 });
    await new Promise((r) => setTimeout(r, 700));
    await cdp(ws, "Input.dispatchKeyEvent", { type: "keyUp", key: "w", code: "KeyW", windowsVirtualKeyCode: 87 });
    await evaluate(ws, `document.querySelector("[data-sweep]")?.click()`);
    await evaluate(ws, `document.querySelector("#left-panel")?.scrollTo(0, 200)`);
    await evaluate(ws, `document.querySelector("#right-panel")?.scrollTo(0, 200)`);

    for (const role of ["miner", "missile", "ewar", "scanner", "guard"]) {
      await evaluate(ws, `window.__ABYSSAL__.act({ type: "recallDrone", role: ${JSON.stringify(role)} })`);
    }
    for (const role of ["miner", "missile", "ewar", "scanner", "guard"]) {
      await evaluate(ws, `window.__ABYSSAL__.act({ type: "launchDrone", role: ${JSON.stringify(role)} })`);
    }

    const before = await evaluate(
      ws,
      `({
        snap: window.__ABYSSAL__.getSnapshot(),
        wallet: window.__ABYSSAL__.getWallet(),
        link: window.__ABYSSAL__.getLink(),
        fps: window.__ABYSSAL__.getFps(),
      })`,
    );
    const beforeKey = snapshotKey(before.snap);

    await cdp(ws, "Page.reload", { ignoreCache: true });
    await new Promise((r) => setTimeout(r, 800));
    await waitReady(ws);
    await new Promise((r) => setTimeout(r, 1200));
    const after = await evaluate(
      ws,
      `({
        snap: window.__ABYSSAL__.getSnapshot(),
        wallet: window.__ABYSSAL__.getWallet(),
        link: window.__ABYSSAL__.getLink(),
        errors: window.__ABYSSAL__.getConsoleErrors(),
        warnings: window.__ABYSSAL__.getConsoleWarnings?.() ?? [],
        webgl: window.__ABYSSAL__.getWebglErrors(),
        fps: window.__ABYSSAL__.getFps(),
        audio: window.__ABYSSAL__.getAudio(),
      })`,
    );
    const afterKey = snapshotKey(after.snap);
    proof.reconnect = JSON.stringify(beforeKey) === JSON.stringify(afterKey);
    proof.walletRestored = Boolean(after.wallet?.linked) && after.wallet.pubkey === pubkey;
    proof.dronesRestored = Object.values(afterKey.drones).every((status) => status !== "docked");
    proof.skillsRestored = (afterKey.skills ?? []).includes("weapons") && (afterKey.skills ?? []).includes("hauling_cargo");
    proof.socketCount = after.link?.socketCount ?? 0;
    proof.consoleErrors = after.errors ?? [];
    proof.webglErrors = after.webgl ?? [];
    proof.mapWarnings = (after.warnings ?? []).filter((text) => /parameter 'map' has value of undefined/.test(text)).length;
    proof.fps = after.fps ?? 0;
    proof.audio = after.audio;
    proof.link = after.link;
    proof.before = beforeKey;
    proof.after = afterKey;

    const image = await cdp(ws, "Page.captureScreenshot", { format: "png" });
    await writeFile(path.join(artifactDir, "ac8_session_after_reconnect.png"), Buffer.from(image.data, "base64"));
    await evaluate(ws, `window.__ABYSSAL__.frameShot("ui")`);
    const settingsShot = await cdp(ws, "Page.captureScreenshot", { format: "png" });
    await writeFile(path.join(artifactDir, "ac8_settings_audio.png"), Buffer.from(settingsShot.data, "base64"));

    if (!proof.reconnect) throw new Error(`reconnect state mismatch: ${JSON.stringify({ before: beforeKey, after: afterKey })}`);
    if (!proof.walletRestored) throw new Error(`wallet link did not persist: ${JSON.stringify(after.wallet)}`);
    if (!proof.dronesRestored) throw new Error("drones did not restore after refresh");
    if (!proof.skillsRestored) throw new Error("skills did not restore after refresh");
    if (proof.socketCount !== 1) throw new Error(`expected 1 live socket, got ${proof.socketCount}`);
    if (proof.consoleErrors.length) throw new Error(`console errors: ${proof.consoleErrors.join(" | ")}`);
    if (proof.webglErrors.length) throw new Error(`webgl errors: ${proof.webglErrors.join(" | ")}`);
    if (proof.mapWarnings) throw new Error(`map warnings remain: ${proof.mapWarnings}`);

    await writeFile(path.join(artifactDir, "ac8-proof.json"), JSON.stringify(proof, null, 2));
    console.log(JSON.stringify(proof, null, 2));
  } finally {
    try {
      ws?.close();
    } catch {
      // ignore
    }
    chrome.kill();
    if (client) {
      try {
        process.kill(-client.pid);
      } catch {
        client.kill();
      }
    }
    if (worker) {
      try {
        process.kill(-worker.pid);
      } catch {
        worker.kill();
      }
    }
  }
}

await run();
