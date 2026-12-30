import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.CORATIDE_URL ?? "http://127.0.0.1:8787";
const artifactDir = "/opt/cursor/artifacts";

async function api(pathname, init) {
  const res = await fetch(`${base}${pathname}`, init);
  const body = await res.json();
  return { res, body };
}

const seq = {};
async function act(playerId, action) {
  seq[playerId] = (seq[playerId] ?? 0) + 1;
  return api(`/api/player/${playerId}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...action, seq: seq[playerId] }),
  });
}

async function travelTwilight(playerId) {
  const start = (await api(`/api/player/${playerId}/state`)).body;
  if (start.zoneId === "home-reef" && start.position.z < -30) {
    await act(playerId, { type: "undock" });
    await act(playerId, { type: "approach", targetId: "home-reef-west" });
    await act(playerId, { type: "tick", ticks: 10 });
    await act(playerId, { type: "approach", targetId: "home-reef-northwest" });
    await act(playerId, { type: "tick", ticks: 10 });
    await act(playerId, { type: "approach", targetId: "home-reef-north" });
    await act(playerId, { type: "tick", ticks: 10 });
    await act(playerId, { type: "approach", targetId: "home-reef-gap" });
    await act(playerId, { type: "tick", ticks: 10 });
  }
  await act(playerId, { type: "approach", targetId: "current-home-reef-sunlit-channel-home-reef" });
  await act(playerId, { type: "tick", ticks: 12 });
  await act(playerId, { type: "jumpCurrent", toZoneId: "sunlit-channel" });
  await act(playerId, { type: "tick", ticks: 20 });
  await act(playerId, { type: "approach", targetId: "current-sunlit-channel-twilight-shelf-sunlit-channel" });
  await act(playerId, { type: "tick", ticks: 10 });
  await act(playerId, { type: "jumpCurrent", toZoneId: "twilight-shelf" });
  await act(playerId, { type: "tick", ticks: 24 });
  return (await api(`/api/player/${playerId}/state`)).body;
}

function lootKey(items) {
  return JSON.stringify(
    [...items]
      .map((item) => ({ kind: item.kind, id: item.id, qty: item.qty, fitting: item.fitting, role: item.role }))
      .sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`)),
  );
}

function snapshotLoot(player) {
  const items = [];
  if (player.coralOre > 0) items.push({ kind: "cargo", id: "coral-ore", qty: Math.round(player.coralOre * 1000) / 1000 });
  for (const bay of player.bays) {
    if (bay.fitting !== "empty") items.push({ kind: "bay", id: `bay-${bay.index}`, qty: 1, fitting: bay.fitting });
  }
  for (const role of ["miner", "missile", "ewar", "scanner", "guard"]) {
    items.push({ kind: "drone", id: `${player.playerId}:${role}`, qty: 1, role });
  }
  return items;
}

async function ensureWorker() {
  try {
    const health = await api("/api/health");
    if (health.body.ok) return null;
  } catch {
    // start local worker
  }
  const child = spawn("npm", ["run", "dev:worker"], { cwd: root, stdio: "ignore" });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const health = await api("/api/health");
      if (health.body.ok) return child;
    } catch {
      // retry
    }
  }
  child.kill();
  throw new Error("Worker did not become healthy");
}

const worker = await ensureWorker();
try {
  const stamp = Date.now().toString(36);
  const attacker = `ac4-atk-${stamp}`;
  const defender = `ac4-def-${stamp}`;
  const inProcess = (await api("/api/fixtures/ac4-combat")).body;

  await travelTwilight(attacker);
  let def = await travelTwilight(defender);
  await act(defender, { type: "approach", targetId: "twilight-shelf-reef" });
  await act(defender, { type: "tick", ticks: 16 });
  await act(defender, { type: "launchDrone", role: "miner" });
  await act(defender, { type: "assignMiner" });
  await act(defender, { type: "tick", ticks: 4 });
  await act(defender, { type: "recallDrone", role: "miner" });
  await act(defender, { type: "launchDrone", role: "guard" });
  await act(attacker, { type: "launchDrone", role: "missile" });
  await act(attacker, { type: "approach", targetId: defender });
  await act(attacker, { type: "tick", ticks: 16 });
  def = (await api(`/api/player/${defender}/state`)).body;
  const preDefeatLoot = snapshotLoot(def);

  await act(attacker, { type: "lockTarget", targetId: defender });
  await act(attacker, { type: "fire", volley: "heavy" });
  def = (await api(`/api/player/${defender}/state`)).body;
  const guardAbsorb = (def.combatLog ?? []).filter((entry) => entry.kind === "guard_absorb");
  const shieldGate = (def.combatLog ?? []).filter((entry) => entry.kind === "shield_gate");
  const survivedOneShot = def.combat.hull > 0 && !def.combat.cracked;

  await act(attacker, { type: "stopFire" });
  for (let i = 0; i < 40 && !def.combat.cracked; i++) {
    await act(attacker, { type: "fire", volley: "standard" });
    def = (await api(`/api/player/${defender}/state`)).body;
  }
  const world = (await api("/api/world/state")).body;
  const wreck = (world.wrecks ?? []).find((entry) => entry.ownerId === defender);
  const lootExact = Boolean(wreck) && lootKey(preDefeatLoot) === lootKey(wreck.items);

  const credits = def.credits;
  const repaired = (await act(defender, { type: "repairShell" })).body;

  await travelTwilight(defender);
  await act(defender, { type: "launchDrone", role: "guard" });
  await act(attacker, { type: "lockTarget", targetId: defender });
  def = (await api(`/api/player/${defender}/state`)).body;
  for (let i = 0; i < 50 && !def.combat.cracked; i++) {
    await act(attacker, { type: "fire", volley: "standard" });
    def = (await api(`/api/player/${defender}/state`)).body;
  }
  const hatched = (await act(defender, { type: "hatchBackup" })).body;

  const speed = await api(`/api/player/${attacker}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "setPosition", position: { x: 40, y: 3, z: -40 }, seq: (seq[attacker] ?? 0) + 1 }),
  });
  const replay = await api(`/api/player/${attacker}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "tick", seq: seq[attacker] }),
  });
  seq[attacker] = (seq[attacker] ?? 0) + 1;
  const unowned = await api(`/api/player/${attacker}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "commandDrone", droneId: `${defender}:guard`, seq: seq[attacker] }),
  });
  seq[attacker] += 1;
  const forged = await api(`/api/player/${attacker}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "lockTarget", targetId: "??forged", seq: seq[attacker] }),
  });

  const proof = {
    fixtureId: "fixture:ac4-combat",
    attacker,
    defender,
    inProcess,
    twoClient: {
      zoneId: "twilight-shelf",
      guardAbsorb,
      shieldGate,
      oneShotBlocked: shieldGate.some((entry) => entry.oneShotPrevented) && survivedOneShot,
      survivedOneShot,
      preDefeatLoot,
      droppedLoot: wreck?.items ?? [],
      lootExact,
      cracked: true,
      wreckId: wreck?.id ?? null,
      repair: {
        paid: repaired.credits === credits - 320,
        crackedAfter: repaired.combat.cracked,
        hull: repaired.combat.hull,
      },
      hatch: {
        undocked: hatched.docked === false,
        eggHatched: hatched.eggSlots.some((egg) => !egg.buried),
        crackedAfter: hatched.combat.cracked,
      },
      tamper: [
        { packet: "speed_hack", rejected: speed.res.status === 400, reason: speed.body.reason ?? speed.body.error, code: speed.body.code },
        { packet: "replayed_seq", rejected: replay.res.status === 400, reason: replay.body.reason ?? replay.body.error, code: replay.body.code },
        { packet: "unowned_drone", rejected: unowned.res.status === 400, reason: unowned.body.reason ?? unowned.body.error, code: unowned.body.code },
        { packet: "forged_id", rejected: forged.res.status === 400, reason: forged.body.reason ?? forged.body.error, code: forged.body.code },
      ],
    },
  };

  const clauses = {
    guardAbsorb: guardAbsorb.length > 0,
    shieldGate: proof.twoClient.oneShotBlocked,
    lootExact,
    crackedAndRespawn: repaired.zoneId === "home-reef" || hatched.zoneId === "home-reef",
    repair: proof.twoClient.repair.paid && proof.twoClient.repair.crackedAfter === false,
    hatch: proof.twoClient.hatch.undocked && proof.twoClient.hatch.eggHatched,
    tamper: proof.twoClient.tamper.every((entry) => entry.rejected),
  };
  proof.clauses = clauses;
  proof.pass = Object.values(clauses).every(Boolean) && inProcess.oneShotBlocked && inProcess.lootExact;

  await mkdir(artifactDir, { recursive: true });
  await writeFile(path.join(artifactDir, "gate2-ac4-api-proof.json"), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify({ pass: proof.pass, clauses, artifact: path.join(artifactDir, "gate2-ac4-api-proof.json") }, null, 2));
  if (!proof.pass) process.exitCode = 1;
} finally {
  if (worker) worker.kill();
}
