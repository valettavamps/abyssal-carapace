import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";

const apiBase = process.env.CORATIDE_API ?? "http://127.0.0.1:8787";
const clientBase = process.env.CORATIDE_CLIENT ?? "http://127.0.0.1:5173";
const artifactDir = "/opt/cursor/artifacts";
const playerId = `depth-${Date.now().toString(36)}`;
const seq = { n: 0 };

async function api(pathname, init) {
  const res = await fetch(`${apiBase}${pathname}`, init);
  const body = await res.json();
  return { res, body };
}

async function act(type, extra = {}) {
  const snap = await state();
  seq.n = (snap.combat?.lastSeq ?? seq.n) + 1;
  const result = await api(`/api/player/${playerId}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type, seq: seq.n, ...extra }),
  });
  if (!result.res.ok) {
    throw new Error(`${type} failed: ${result.body.error ?? result.body.reason ?? result.res.status}`);
  }
  return result.body;
}

async function state() {
  return (await api(`/api/player/${playerId}/state`)).body;
}

async function stepToward(target, ticks = 18) {
  await act("approach", { targetId: target });
  await act("tick", { ticks });
}

async function travelAbyss() {
  await state();
  const hops = [
    ["current-home-reef-sunlit-garden-home-reef", "sunlit-garden", 12, 20],
    ["current-sunlit-garden-twilight-canyon-sunlit-garden", "twilight-canyon", 14, 24],
    ["current-twilight-canyon-abyss-trench-twilight-canyon", "abyss-trench", 16, 28],
  ];
  for (const [landmark, dest, approachTicks, jumpTicks] of hops) {
    await stepToward(landmark, approachTicks);
    await act("jumpCurrent", { toZoneId: dest });
    await act("tick", { ticks: jumpTicks });
  }
  return state();
}

async function diveTo(y) {
  let snap = await state();
  for (let i = 0; i < 24 && Math.abs(snap.position.y - y) > 1.2; i++) {
    const nextY = snap.position.y + Math.sign(y - snap.position.y) * Math.min(6, Math.abs(y - snap.position.y));
    snap = await act("setPosition", { position: { x: snap.position.x, y: nextY, z: snap.position.z } });
    await act("tick", { ticks: 1 });
    await new Promise((r) => setTimeout(r, 400));
    snap = await state();
  }
  return snap;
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

async function evaluate(ws, expression) {
  const result = await cdp(ws, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? "evaluate failed");
  return result.result?.value;
}

async function waitReady(ws) {
  for (let i = 0; i < 80; i++) {
    const ready = await evaluate(
      ws,
      `Boolean(window.__ABYSSAL__ && window.__ABYSSAL__.getLoadedModels().length >= 7 && window.__ABYSSAL__.getSnapshot())`,
    );
    if (ready) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Client scene did not finish loading");
}

async function shot(ws, name) {
  await evaluate(ws, `window.__ABYSSAL__.frameShot(${JSON.stringify(name)})`);
  await new Promise((r) => setTimeout(r, 500));
  const png = await cdp(ws, "Page.captureScreenshot", { format: "png" });
  const path = `${artifactDir}/${name}.png`;
  await writeFile(path, Buffer.from(png.data, "base64"));
  return path;
}

await mkdir(artifactDir, { recursive: true });
const arrived = await travelAbyss();
if (arrived.zoneId !== "abyss-trench") throw new Error(`expected abyss-trench, got ${arrived.zoneId}`);

async function captureShot(name) {
  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu=false",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--no-sandbox",
      "--remote-debugging-port=9225",
      `--user-data-dir=/tmp/coratide-depth-chrome-${name}`,
      "--window-size=1440,900",
      `${clientBase}/?player=${playerId}`,
    ],
    { stdio: "ignore" },
  );
  let ws;
  try {
    let version;
    for (let i = 0; i < 30; i++) {
      try {
        version = await (await fetch("http://127.0.0.1:9225/json/version")).json();
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (!version?.webSocketDebuggerUrl) throw new Error("Chrome DevTools did not start");
    const pages = await (await fetch("http://127.0.0.1:9225/json/list")).json();
    const page = pages.find((entry) => entry.type === "page") ?? pages[0];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });
    await cdp(ws, "Runtime.enable");
    await cdp(ws, "Page.enable");
    await waitReady(ws);
    await evaluate(ws, `window.__ABYSSAL__.setQuality("high")`);
    const path = await shot(ws, name);
    const errors = await evaluate(
      ws,
      `({ console: window.__ABYSSAL__.getConsoleErrors(), webgl: window.__ABYSSAL__.getWebglErrors(), fps: window.__ABYSSAL__.getFps(), snap: window.__ABYSSAL__.getSnapshot() })`,
    );
    return { path, errors };
  } finally {
    try {
      ws?.close();
    } catch {
      // ignore
    }
    chrome.kill();
    await new Promise((r) => setTimeout(r, 600));
  }
}

const surface = await diveTo(5.2);
const surfaceShot = await captureShot("depth_surface");
const mid = await diveTo(-40);
const midShot = await captureShot("depth_mid");
const deep = await diveTo(-110);
const deepShot = await captureShot("depth_seabed");
await act("approach", { targetId: "anchor-trench" });
await act("tick", { ticks: 20 });
await diveTo(-40);
await act("orbit", { targetId: "anchor-trench", range: 12 });
await act("tick", { ticks: 6 });
const orbiting = await state();
const orbitShot = await captureShot("orbit_depth");
const upShot = await captureShot("camera_up");
const downShot = await captureShot("camera_down");

const shots = [surfaceShot, midShot, deepShot, orbitShot, upShot, downShot];
const consoleErrors = shots.flatMap((entry) => entry.errors.console ?? []);
const webglErrors = shots.flatMap((entry) => entry.errors.webgl ?? []);
const proof = {
  playerId,
  zoneId: orbiting.zoneId,
  surfaceY: surface.position.y,
  midY: mid.position.y,
  depthY: deep.position.y,
  shots: shots.map((entry) => entry.path),
  consoleErrors,
  webglErrors,
  fps: orbitShot.errors.fps,
  orbitMode: orbiting.nav?.mode,
  orbitY: orbiting.position.y,
};
await writeFile(`${artifactDir}/depth_3d_proof.json`, JSON.stringify(proof, null, 2));
if (consoleErrors.length || webglErrors.length) {
  throw new Error(`console/webgl errors: ${JSON.stringify({ consoleErrors, webglErrors })}`);
}
if (Math.abs(surface.position.y - mid.position.y) < 20 || Math.abs(mid.position.y - deep.position.y) < 20) {
  throw new Error(`depth shots did not separate: ${JSON.stringify(proof)}`);
}
console.log(JSON.stringify(proof, null, 2));
