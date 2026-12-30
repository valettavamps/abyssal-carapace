import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifactDir = "/opt/cursor/artifacts";
const playerId = process.argv[2];
if (!playerId) {
  console.error("player id required");
  process.exit(1);
}

async function api(pathname, init) {
  const res = await fetch(`http://127.0.0.1:8787${pathname}`, init);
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
    if (/already claimed|already fitted|already launched|already/i.test(reason)) return state.body;
    throw new Error(`${type} failed: ${reason}`);
  }
  return result.body;
}

async function ensureClient() {
  try {
    const res = await fetch("http://127.0.0.1:5173/");
    if (res.ok) return null;
  } catch {
    // start vite
  }
  const child = spawn("npm", ["run", "dev:client"], { cwd: root, stdio: "ignore", detached: true });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const res = await fetch("http://127.0.0.1:5173/");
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

async function capture() {
  await mkdir(artifactDir, { recursive: true });
  await act("claimStarter");
  const state = (await api(`/api/player/${playerId}/state`)).body;
  const hauling = state.skills?.manuals?.find((manual) => manual.treeId === "hauling_cargo");
  if (hauling) await act("injectManual", { manualId: hauling.id });
  await act("fitBay", { bayIndex: 3, fitting: "cargo_pod" });
  await act("launchDrone", { role: "miner" });
  await act("launchDrone", { role: "guard" });

  const client = await ensureClient();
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
      "--remote-debugging-port=9223",
      "--window-size=1440,900",
      `http://127.0.0.1:5173/?player=${playerId}`,
    ],
    { stdio: "ignore" },
  );

  let ws;
  try {
    let version;
    for (let i = 0; i < 30; i++) {
      try {
        version = await (await fetch("http://127.0.0.1:9223/json/version")).json();
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (!version?.webSocketDebuggerUrl) throw new Error("Chrome DevTools did not start");
    const pages = await (await fetch("http://127.0.0.1:9223/json/list")).json();
    const page = pages.find((entry) => entry.type === "page") ?? pages[0];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });
    await cdp(ws, "Runtime.enable");
    await cdp(ws, "Page.enable");

    let ready = false;
    for (let i = 0; i < 60; i++) {
      const evalReady = await cdp(ws, "Runtime.evaluate", {
        expression: `(() => {
          const status = document.querySelector("#status-bar")?.textContent ?? "";
          const snap = window.__ABYSSAL__?.getSnapshot?.();
          const skins = snap?.cosmetics;
          return Boolean(
            window.__ABYSSAL__ &&
            window.__ABYSSAL__.getLoadedModels().length >= 7 &&
            status.includes("models loaded") &&
            skins?.carapace && skins?.droneBay && skins?.drone && skins?.cargoPod && skins?.station
          );
        })()`,
        returnByValue: true,
      });
      if (evalReady.result?.value) {
        ready = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!ready) throw new Error("Client scene did not finish loading");
    await new Promise((r) => setTimeout(r, 2000));

    const shots = [
      ["skin-carapace", "gate3-ac7-skin-carapace.png"],
      ["skin-bay", "gate3-ac7-skin-bay.png"],
      ["skin-drone", "gate3-ac7-skin-drone.png"],
      ["skin-cargo", "gate3-ac7-skin-cargo.png"],
      ["skin-station", "gate3-ac7-skin-station.png"],
    ];
    await new Promise((r) => setTimeout(r, 1200));
    const files = [];
    for (const [shot, file] of shots) {
      await cdp(ws, "Runtime.evaluate", {
        expression: `window.__ABYSSAL__.frameShot(${JSON.stringify(shot)})`,
      });
      await new Promise((r) => setTimeout(r, 1500));
      const image = await cdp(ws, "Page.captureScreenshot", { format: "png" });
      const dest = path.join(artifactDir, file);
      await writeFile(dest, Buffer.from(image.data, "base64"));
      files.push(dest);
    }
    const errors = await cdp(ws, "Runtime.evaluate", {
      expression: "({ console: window.__ABYSSAL__.getConsoleErrors(), webgl: window.__ABYSSAL__.getWebglErrors() })",
      returnByValue: true,
    });
    return { files, errors: errors.result?.value ?? null };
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
  }
}

const result = await capture();
console.log(JSON.stringify(result, null, 2));
if ((result.errors?.console ?? []).length || (result.errors?.webgl ?? []).length) process.exitCode = 1;
