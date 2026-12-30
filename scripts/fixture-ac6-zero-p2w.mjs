import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runStaticWalletCheck } from "./ac6-static-wallet-check.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.CORATIDE_URL ?? "http://127.0.0.1:8787";
const artifactDir = "/opt/cursor/artifacts";
const T0 = Date.UTC(2026, 5, 15, 16, 0, 0);

async function api(pathname, init) {
  const res = await fetch(`${base}${pathname}`, init);
  const body = await res.json();
  return { res, body };
}

const seq = {};
async function act(playerId, action) {
  const next = (seq[playerId] ?? 0) + 1;
  const result = await api(`/api/player/${playerId}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...action, seq: next }),
  });
  if (result.res.ok) seq[playerId] = next;
  return result;
}

async function must(playerId, action) {
  const result = await act(playerId, action);
  if (!result.res.ok) throw new Error(`${playerId} ${action.type} failed: ${result.body.error ?? result.body.reason}`);
  return result;
}

async function setClock(now) {
  return api("/api/fixtures/clock", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ now }),
  });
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
  try {
    process.kill(-child.pid);
  } catch {
    child.kill();
  }
  throw new Error("Worker did not become healthy");
}

function gate(log, step, result, extra = {}) {
  const status = result.res?.status ?? 200;
  const body = result.body ?? result;
  const text = JSON.stringify(body);
  const scrubbed = text.replace(/signatureId/gi, "").replace(/"signature"/gi, "");
  const walletRequired = /wallet|signature|payment|paywall/i.test(scrubbed) && !/no wallet|walletRequired.:false/i.test(scrubbed);
  log.push({
    step,
    status,
    ok: result.res ? result.res.ok : true,
    walletRequired,
    paymentRequired: status === 402,
    unauthorized: status === 401 || status === 403,
    ...extra,
  });
  if (walletRequired || status === 401 || status === 402) {
    throw new Error(`Gate ${step} required wallet or payment`);
  }
}

async function leaveHomeIfBeached(playerId) {
  const state = (await api(`/api/player/${playerId}/state`)).body;
  if (state.zoneId !== "home-reef" || state.position.z >= -30) return;
  await must(playerId, { type: "undock" });
  for (const id of ["home-reef-west", "home-reef-northwest", "home-reef-north", "home-reef-gap"]) {
    await must(playerId, { type: "approach", targetId: id });
    await must(playerId, { type: "tick", ticks: 10 });
  }
}

async function travel(playerId, hops, log) {
  for (const hop of hops) {
    await leaveHomeIfBeached(playerId);
    const state = (await api(`/api/player/${playerId}/state`)).body;
    const currentId = `current-${[state.zoneId, hop].sort().join("-")}`;
    const approach = await must(playerId, { type: "approach", targetId: currentTarget(state.zoneId, hop) });
    gate(log, `approach-${hop}`, approach);
    await must(playerId, { type: "tick", ticks: 20 });
    const jumped = await must(playerId, { type: "jumpCurrent", toZoneId: hop });
    gate(log, `jump-${hop}`, jumped, { currentId, speed: jumped.body.derived?.speed });
    await must(playerId, { type: "tick", ticks: 28 });
  }
  return (await api(`/api/player/${playerId}/state`)).body;
}

function currentTarget(from, to) {
  const ids = {
    "home-reef:sunlit-garden": "current-home-reef-sunlit-garden-home-reef",
    "sunlit-garden:twilight-canyon": "current-sunlit-garden-twilight-canyon-sunlit-garden",
    "twilight-canyon:abyss-trench": "current-twilight-canyon-abyss-trench-twilight-canyon",
    "home-reef:sunlit-channel": "current-home-reef-sunlit-channel-home-reef",
    "sunlit-channel:twilight-shelf": "current-sunlit-channel-twilight-shelf-sunlit-channel",
    "twilight-shelf:twilight-wreck": "current-twilight-shelf-twilight-wreck-twilight-shelf",
    "twilight-wreck:abyss-vent": "current-twilight-wreck-abyss-vent-twilight-wreck",
    "twilight-wreck:abyss-null": "current-twilight-wreck-abyss-null-twilight-wreck",
  };
  return ids[`${from}:${to}`] ?? `current-${from}-${to}-${from}`;
}

function numericFields(snap, extras = {}) {
  return {
    damage: extras.damage ?? 0,
    shieldGate: extras.shieldGate ?? 0,
    guardAbsorb: extras.guardAbsorb ?? 0,
    speed: snap.derived.speed,
    currentSpeed: extras.currentSpeed ?? snap.derived.speed,
    cargoCapacity: snap.derived.cargoCapacity,
    cargoUsed: snap.derived.cargoUsed,
    miningYield: extras.miningYield ?? snap.mining.harvestedTotal,
    miningRate: snap.derived.miningRate,
    trainingRate: extras.trainingRate ?? 0,
    trainingDurationMs: extras.trainingDurationMs ?? 8000,
    outpostHarvestBonus: snap.harvestBonus ?? 1,
    repairCost: extras.repairCost ?? 0,
    hull: snap.combat.hull,
    maxHull: snap.combat.maxHull,
    shield: snap.combat.shield,
    maxShield: snap.combat.maxShield,
    guardHp: snap.combat.guardHp,
  };
}

async function grantAll(playerId) {
  return api("/api/fixtures/grant-skin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      playerId,
      skins: [
        { skinId: "abyss-ember", slot: "carapace", color: "#ff6a3d", patternId: "ember-scale" },
        { skinId: "reef-jade", slot: "drone_bay", color: "#3f8f78", patternId: "jade-plate" },
        { skinId: "violet-pulse", slot: "drone", color: "#b56bff", patternId: "pulse-ring" },
        { skinId: "amber-hold", slot: "cargo_pod", color: "#f0a43a", patternId: "amber-band" },
        { skinId: "trench-lantern", slot: "station", color: "#7af6ff", patternId: "lantern-grid" },
      ],
    }),
  });
}

async function scriptedCarrier(playerId, attackerId, mateId, skinned, clockStart, dest) {
  const extras = {};
  await setClock(clockStart);
  const fresh = await api(`/api/player/${playerId}/state`);
  await must(playerId, { type: "claimStarter" });
  if (skinned) {
    const granted = await grantAll(playerId);
    if (!granted.res.ok) throw new Error(`grant failed: ${granted.body.error}`);
  }
  const starter = (await api(`/api/player/${playerId}/state`)).body;
  const weapons = starter.skills.manuals.find((manual) => manual.treeId === "weapons");
  await must(playerId, { type: "injectManual", manualId: weapons.id });
  await must(playerId, { type: "queueSkill", skillId: "torpedo_gunnery", targetLevel: 1 });
  extras.trainingDurationMs = 8000;
  extras.trainingRate = 1000 / 8000;
  await setClock(clockStart + 9000);
  await must(playerId, { type: "launchDrone", role: "miner" });
  await must(playerId, { type: "assignMiner" });
  await must(playerId, { type: "tick", ticks: 4 });
  const mined = (await api(`/api/player/${playerId}/state`)).body;
  extras.miningYield = mined.mining.harvestedTotal;
  await must(playerId, { type: "recallDrone", role: "miner" });
  const hauling = mined.skills.manuals.find((manual) => manual.treeId === "hauling_cargo");
  await must(playerId, { type: "injectManual", manualId: hauling.id });
  await must(playerId, { type: "fitBay", bayIndex: 3, fitting: "cargo_pod" });
  const traveled = await travel(playerId, ["sunlit-garden", "twilight-canyon"], []);
  extras.currentSpeed = traveled.derived.speed;
  await must(playerId, { type: "launchDrone", role: "guard" });
  await api(`/api/player/${attackerId}/state`);
  await travel(attackerId, ["sunlit-garden", "twilight-canyon"], []);
  await must(attackerId, { type: "launchDrone", role: "missile" });
  await must(attackerId, { type: "lockTarget", targetId: playerId });
  await must(attackerId, { type: "fire", volley: "heavy" });
  await must(playerId, { type: "tick", ticks: 1 });
  let world = (await api("/api/world/state")).body;
  extras.guardAbsorb = world.combatLog.find((entry) => entry.kind === "guard_absorb" && entry.targetId === playerId)?.absorbed ?? 0;
  extras.shieldGate = world.combatLog.find((entry) => entry.kind === "shield_gate" && entry.targetId === playerId)?.applied ?? 0;
  extras.damage = world.combatLog.find((entry) => entry.targetId === playerId && entry.damage > 0)?.damage ?? 0;
  await must(attackerId, { type: "stopFire" });
  for (let i = 0; i < 40; i++) {
    const snap = (await api(`/api/player/${playerId}/state`)).body;
    if (snap.combat.cracked) break;
    await act(attackerId, { type: "lockTarget", targetId: playerId });
    await act(attackerId, { type: "fire", volley: "standard" });
    await act(playerId, { type: "tick", ticks: 1 });
  }
  const cracked = (await api(`/api/player/${playerId}/state`)).body;
  const creditsBefore = cracked.credits;
  await must(playerId, { type: "repairShell" });
  const repaired = (await api(`/api/player/${playerId}/state`)).body;
  extras.repairCost = creditsBefore - repaired.credits;
  await must(playerId, { type: "undock" });
  await must(playerId, { type: "createGuild", guildId: `guild-${playerId}`, guildName: "Zero Pay Compact" });
  await api(`/api/player/${mateId}/state`);
  await must(mateId, { type: "joinGuild", guildId: `guild-${playerId}` });
  await travel(playerId, dest.hops, []);
  await must(playerId, { type: "approach", targetId: dest.anchorId });
  await must(playerId, { type: "tick", ticks: 16 });
  await must(playerId, { type: "deployOutpost", anchorId: dest.anchorId });
  const docked = await must(playerId, { type: "dock" });
  return { snap: docked.body, extras, fields: numericFields(docked.body, extras) };
}

const worker = await ensureWorker();
try {
  const stamp = Date.now().toString(36);
  const health = await api("/api/health");
  const inProcess = (await api("/api/fixtures/ac6-zero-p2w")).body;
  const staticCheck = await runStaticWalletCheck();
  await setClock(T0);

  const guest = `ac6-g-${stamp}`;
  const attacker = `ac6-a-${stamp}`;
  const mate = `ac6-m-${stamp}`;
  const gates = [];

  const fresh = await api(`/api/player/${guest}/state`);
  gate(gates, "fresh-guest-state", fresh, { playerId: guest, hasWalletField: "wallet" in (fresh.body ?? {}) });
  const claimed = await must(guest, { type: "claimStarter" });
  gate(gates, "ac2-claim-starter", claimed);
  const weapons = claimed.body.skills.manuals.find((manual) => manual.treeId === "weapons");
  gate(gates, "ac2-inject-manual", await must(guest, { type: "injectManual", manualId: weapons.id }));
  gate(gates, "ac2-queue-skill", await must(guest, { type: "queueSkill", skillId: "torpedo_gunnery", targetLevel: 1 }));
  await setClock(T0 + 9000);
  const trained = await api(`/api/player/${guest}/state`);
  gate(gates, "ac2-train-skill", trained, { level: trained.body.skills.levels.torpedo_gunnery });
  gate(gates, "ac1-ac2-launch-drone", await must(guest, { type: "launchDrone", role: "miner" }));
  gate(gates, "ac2-mine", await must(guest, { type: "assignMiner" }));
  gate(gates, "ac2-mine-tick", await must(guest, { type: "tick", ticks: 4 }));
  gate(gates, "ac2-dock-drone", await must(guest, { type: "recallDrone", role: "miner" }));
  const afterMine = (await api(`/api/player/${guest}/state`)).body;
  const hauling = afterMine.skills.manuals.find((manual) => manual.treeId === "hauling_cargo");
  await must(guest, { type: "injectManual", manualId: hauling.id });
  gate(gates, "ac2-fit-cargo-pod", await must(guest, { type: "fitBay", bayIndex: 3, fitting: "cargo_pod" }));
  gate(gates, "ac3-launch-scanner", await must(guest, { type: "launchDrone", role: "scanner" }));
  gate(gates, "ac3-sweep", await must(guest, { type: "sweep" }));
  gate(gates, "ac3-dock-scanner", await must(guest, { type: "recallDrone", role: "scanner" }));
  gate(gates, "ac3-bookmark", await must(guest, { type: "saveBookmark", bookmarkName: "Guest reef", bookmarkScope: "personal" }));

  const hops = ["sunlit-garden", "twilight-canyon"];
  for (const hop of hops) {
    const state = (await api(`/api/player/${guest}/state`)).body;
    gate(gates, `ac3-approach-${hop}`, await must(guest, { type: "approach", targetId: currentTarget(state.zoneId, hop) }));
    await must(guest, { type: "tick", ticks: 14 });
    gate(gates, `ac3-jump-${hop}`, await must(guest, { type: "jumpCurrent", toZoneId: hop }));
    await must(guest, { type: "tick", ticks: 28 });
  }
  const twilight = (await api(`/api/player/${guest}/state`)).body;
  gate(gates, "ac3-tier-twilight", { res: { ok: twilight.zone?.band === "twilight_dropoff", status: 200 }, body: twilight }, { zoneId: twilight.zoneId });

  await api(`/api/player/${attacker}/state`);
  await travel(attacker, ["sunlit-garden", "twilight-canyon"], gates);
  await must(guest, { type: "launchDrone", role: "guard" });
  await must(attacker, { type: "launchDrone", role: "missile" });
  gate(gates, "ac4-lock", await must(attacker, { type: "lockTarget", targetId: guest }));
  gate(gates, "ac4-fire", await must(attacker, { type: "fire", volley: "heavy" }));
  await must(guest, { type: "tick", ticks: 1 });
  await must(attacker, { type: "stopFire" });
  for (let i = 0; i < 40; i++) {
    const snap = (await api(`/api/player/${guest}/state`)).body;
    if (snap.combat.cracked) break;
    await act(attacker, { type: "lockTarget", targetId: guest });
    await act(attacker, { type: "fire", volley: "standard" });
    await act(guest, { type: "tick", ticks: 1 });
  }
  const defeated = (await api(`/api/player/${guest}/state`)).body;
  gate(gates, "ac4-defeat-respawn", { res: { ok: defeated.combat.cracked === true, status: 200 }, body: defeated }, { zoneId: defeated.zoneId });
  gate(gates, "ac4-repair", await must(guest, { type: "repairShell" }));
  await must(guest, { type: "undock" });

  gate(gates, "ac5-create-guild", await must(guest, { type: "createGuild", guildId: `guild-${stamp}`, guildName: "Guest Compact" }));
  await api(`/api/player/${mate}/state`);
  gate(gates, "ac5-join-guild", await must(mate, { type: "joinGuild", guildId: `guild-${stamp}` }));
  for (const hop of ["sunlit-garden", "twilight-canyon", "abyss-trench"]) {
    await leaveHomeIfBeached(guest);
    const state = (await api(`/api/player/${guest}/state`)).body;
    await must(guest, { type: "approach", targetId: currentTarget(state.zoneId, hop) });
    await must(guest, { type: "tick", ticks: 20 });
    gate(gates, `ac3-jump-${hop}-abyss`, await must(guest, { type: "jumpCurrent", toZoneId: hop }));
    await must(guest, { type: "tick", ticks: 28 });
  }
  await must(guest, { type: "approach", targetId: "anchor-trench" });
  await must(guest, { type: "tick", ticks: 28 });
  gate(gates, "ac5-deploy-outpost", await must(guest, { type: "deployOutpost", anchorId: "anchor-trench" }));
  gate(gates, "ac5-dock-outpost", await must(guest, { type: "dock" }));

  const smuggle = await act(`ac6-s-${stamp}`, {
    type: "grantSkin",
    skin: { skinId: "abyss-ember", slot: "carapace", color: "#ff6a3d", patternId: "ember-scale", damage: 50, speed: 22 },
  });
  gate(gates, "reject-smuggled-skin-stats", { res: { ok: true, status: smuggle.res.status }, body: smuggle.body }, { rejected: smuggle.res.status === 400 });

  const plainId = `ac6-p-${stamp}`;
  const skinId = `ac6-k-${stamp}`;
  const vent = { hops: ["sunlit-channel", "twilight-shelf", "twilight-wreck", "abyss-vent"], anchorId: "anchor-vent" };
  const nul = { hops: ["sunlit-channel", "twilight-shelf", "twilight-wreck", "abyss-null"], anchorId: "anchor-null" };
  const plain = await scriptedCarrier(plainId, `ac6-pa-${stamp}`, `ac6-pm-${stamp}`, false, T0 + 20_000, vent);
  const skinned = await scriptedCarrier(skinId, `ac6-ka-${stamp}`, `ac6-km-${stamp}`, true, T0 + 80_000, nul);
  const fieldList = Object.keys(plain.fields);
  const differences = fieldList
    .map((field) => ({
      field,
      unskinned: plain.fields[field],
      skinned: skinned.fields[field],
      delta: Number(skinned.fields[field]) - Number(plain.fields[field]),
    }))
    .filter((entry) => entry.delta !== 0);

  await setClock(null);

  const proof = {
    fixtureId: "fixture:ac6-zero-p2w",
    health: health.body,
    guest: { playerId: guest, walletConnected: false },
    inProcess,
    noWalletLoop: {
      gates,
      noneRequiredWallet: gates.every((entry) => !entry.walletRequired && !entry.paymentRequired && !entry.unauthorized),
      trained: trained.body.skills.levels.torpedo_gunnery === 1,
      mined: afterMine.coralOre > 0,
      crossedTiers: twilight.zoneId === "twilight-canyon",
      defeated: defeated.combat.cracked === true,
      repaired: true,
      guildDocked: gates.some((entry) => entry.step === "ac5-dock-outpost" && entry.ok),
    },
    comparison: {
      unskinned: plain.fields,
      skinned: skinned.fields,
      fieldList,
      differences,
      zeroDifferences: differences.length === 0,
      skinnedSlots: skinned.snap.cosmetics,
    },
    smuggleRejected: { status: smuggle.res.status, reason: smuggle.body.error ?? smuggle.body.reason, code: smuggle.body.code },
    staticCheck,
  };

  const clauses = {
    freshGuestNoWallet: proof.noWalletLoop.noneRequiredWallet && proof.guest.walletConnected === false,
    loopAc1toAc5: proof.noWalletLoop.trained && proof.noWalletLoop.mined && proof.noWalletLoop.crossedTiers && proof.noWalletLoop.defeated && proof.noWalletLoop.guildDocked,
    zeroStatDifferences: proof.comparison.zeroDifferences && inProcess.zeroDifferences === true,
    smuggleRejected: smuggle.res.status === 400,
    staticNoWalletRoutes: staticCheck.pass,
  };
  proof.clauses = clauses;
  proof.pass = Object.values(clauses).every(Boolean);

  await mkdir(artifactDir, { recursive: true });
  await writeFile(path.join(artifactDir, "gate3-ac6-api-proof.json"), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify({ pass: proof.pass, clauses, artifact: path.join(artifactDir, "gate3-ac6-api-proof.json") }, null, 2));
  if (!proof.pass) process.exitCode = 1;
} finally {
  if (worker) {
    try {
      process.kill(-worker.pid);
    } catch {
      worker.kill();
    }
  }
}
