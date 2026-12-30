import { execSync, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.CORATIDE_URL ?? "http://127.0.0.1:8787";
const artifactDir = "/opt/cursor/artifacts";
const OUTSIDE = Date.UTC(2026, 5, 15, 17, 50, 0);
const INSIDE = Date.UTC(2026, 5, 15, 18, 10, 0);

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

async function travelAbyss(playerId) {
  await api(`/api/player/${playerId}/state`);
  await must(playerId, { type: "approach", targetId: "current-home-reef-sunlit-garden-home-reef" });
  await must(playerId, { type: "tick", ticks: 10 });
  await must(playerId, { type: "jumpCurrent", toZoneId: "sunlit-garden" });
  await must(playerId, { type: "tick", ticks: 20 });
  await must(playerId, { type: "approach", targetId: "current-sunlit-garden-twilight-canyon-sunlit-garden" });
  await must(playerId, { type: "tick", ticks: 12 });
  await must(playerId, { type: "jumpCurrent", toZoneId: "twilight-canyon" });
  await must(playerId, { type: "tick", ticks: 24 });
  await must(playerId, { type: "approach", targetId: "current-twilight-canyon-abyss-trench-twilight-canyon" });
  await must(playerId, { type: "tick", ticks: 12 });
  await must(playerId, { type: "jumpCurrent", toZoneId: "abyss-trench" });
  await must(playerId, { type: "tick", ticks: 28 });
  await must(playerId, { type: "approach", targetId: "anchor-trench" });
  await must(playerId, { type: "tick", ticks: 28 });
  return (await api(`/api/player/${playerId}/state`)).body;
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
  const founder = `ac5-f-${stamp}`;
  const mate = `ac5-m-${stamp}`;
  const rival = `ac5-r-${stamp}`;
  const inProcess = (await api("/api/fixtures/ac5-guild-outpost")).body;
  await setClock(OUTSIDE);

  await api(`/api/player/${founder}/state`);
  const created = (await act(founder, { type: "createGuild", guildId: `guild-${stamp}`, guildName: "Trench Compact" })).body;
  await act(founder, { type: "inviteGuild", inviteeId: mate });
  await api(`/api/player/${mate}/state`);
  const joined = (await act(mate, { type: "joinGuild", guildId: `guild-${stamp}` })).body;
  await act(founder, { type: "guildChat", message: "Deploy on the trench anchor" });
  const roster = (await api(`/api/player/${mate}/state`)).body;

  const refusedOutside = await act(founder, { type: "deployOutpost", anchorId: "anchor-trench" });

  await travelAbyss(founder);
  await travelAbyss(mate);
  const rivalSnap = await travelAbyss(rival);

  const rivalDeploy = await act(rival, { type: "deployOutpost", anchorId: "anchor-trench" });
  const deployed = await act(founder, { type: "deployOutpost", anchorId: "anchor-trench" });
  const station = deployed.body.outposts?.[0] ?? null;
  const duplicate = await act(mate, { type: "deployOutpost", anchorId: "anchor-trench" });
  const forged = await act(rival, { type: "deployOutpost", anchorId: "??forged" });

  const beforeDamage = (await api(`/api/player/${mate}/state`)).body;
  await must(rival, { type: "launchDrone", role: "missile" });
  await must(rival, { type: "lockTarget", targetId: mate });
  await must(rival, { type: "fire", volley: "standard" });
  await must(rival, { type: "stopFire" });
  const afterDamage = (await api(`/api/player/${mate}/state`)).body;
  const docked = await act(mate, { type: "dock" });
  const repaired = await act(mate, { type: "outpostRepair" });
  const afterRepair = (await api(`/api/player/${mate}/state`)).body;
  const rearmed = await act(mate, { type: "outpostRearm" });
  const rivalDock = await act(rival, { type: "dock" });

  const beforeOutside = (await api("/api/world/state")).body;
  await act(rival, { type: "lockTarget", targetId: station.id });
  await act(rival, { type: "fire", volley: "heavy" });
  await act(rival, { type: "stopFire" });
  const afterOutside = (await api("/api/world/state")).body;
  const outsideDamage = (beforeOutside.outposts[0]?.hull ?? 0) - (afterOutside.outposts[0]?.hull ?? 0);

  await setClock(INSIDE);
  await must(rival, { type: "approach", targetId: station.id });
  await must(rival, { type: "tick", ticks: 8 });
  await must(rival, { type: "lockTarget", targetId: station.id });
  await must(rival, { type: "fire", volley: "heavy" });
  for (let i = 0; i < 8; i++) {
    const world = (await api("/api/world/state")).body;
    if (!world.outposts?.length) break;
    await must(rival, { type: "fire", volley: "standard" });
  }
  const destroyed = (await api("/api/world/state")).body;
  await setClock(null);

  const sha = execSync("git rev-parse HEAD", { cwd: root }).toString().trim();
  const proof = {
    fixtureId: "fixture:ac5-guild-outpost",
    sha,
    players: { founder, mate, rival },
    inProcess,
    threeClient: {
      guild: {
        created: created.guildId,
        roster: roster.guild?.memberIds ?? [],
        chat: roster.guild?.chat ?? [],
        joined: joined.guildId,
      },
      refusedOutsideDarkWater: {
        rejected: refusedOutside.res.status === 400,
        reason: refusedOutside.body.error ?? refusedOutside.body.reason,
      },
      deploy: station,
      refusedRivalDeploy: { rejected: rivalDeploy.res.status === 400, reason: rivalDeploy.body.error },
      refusedDuplicate: { rejected: duplicate.res.status === 400, reason: duplicate.body.error },
      refusedForged: { rejected: forged.res.status === 400, reason: forged.body.error ?? forged.body.reason },
      dockRepair: {
        memberDocked: docked.body.docked === true,
        repaired:
          repaired.res.ok &&
          afterRepair.combat?.hull === afterRepair.combat?.maxHull &&
          afterRepair.combat?.shield === afterRepair.combat?.maxShield,
        rearmed: rearmed.res.ok,
        hullBeforeDamage: beforeDamage.combat?.hull ?? null,
        shieldBeforeDamage: beforeDamage.combat?.shield ?? null,
        hullAfterDamage: afterDamage.combat?.hull ?? null,
        shieldAfterDamage: afterDamage.combat?.shield ?? null,
        hullAfterRepair: afterRepair.combat?.hull ?? null,
        shieldAfterRepair: afterRepair.combat?.shield ?? null,
        maxHull: afterRepair.combat?.maxHull ?? null,
        maxShield: afterRepair.combat?.maxShield ?? null,
        hull: afterRepair.combat?.hull ?? repaired.body.combat?.hull,
      },
      refusedNonMemberDock: { rejected: rivalDock.res.status === 400, reason: rivalDock.body.error },
      outsideWindow: {
        open: afterOutside.vulnerability?.open ?? null,
        damage: outsideDamage,
        hull: afterOutside.outposts?.[0]?.hull ?? null,
      },
      insideWindow: {
        destroyed: (destroyed.outposts ?? []).length === 0,
        anchorCleared: !(destroyed.outposts ?? []).some((entry) => entry.anchorId === "anchor-trench"),
        wreckDropped: (destroyed.wrecks ?? []).some((wreck) => String(wreck.ownerId).startsWith("outpost-")),
      },
      rivalZone: rivalSnap.zoneId,
    },
  };

  const clauses = {
    guildRoster: proof.threeClient.guild.roster.length >= 2,
    deployDarkWater: proof.threeClient.deploy?.anchorId === "anchor-trench" && proof.threeClient.deploy?.zoneId === "abyss-trench",
    refusedOutsideDarkWater: proof.threeClient.refusedOutsideDarkWater.rejected,
    dockRepair:
      proof.threeClient.dockRepair.memberDocked &&
      proof.threeClient.dockRepair.repaired &&
      proof.threeClient.dockRepair.rearmed &&
      (proof.threeClient.dockRepair.hullAfterDamage < proof.threeClient.dockRepair.hullBeforeDamage ||
        proof.threeClient.dockRepair.shieldAfterDamage < proof.threeClient.dockRepair.shieldBeforeDamage) &&
      proof.threeClient.dockRepair.hullAfterRepair === proof.threeClient.dockRepair.maxHull &&
      proof.threeClient.dockRepair.shieldAfterRepair === proof.threeClient.dockRepair.maxShield,
    refusedNonMemberDock: proof.threeClient.refusedNonMemberDock.rejected,
    zeroDamageOutsideWindow: proof.threeClient.outsideWindow.damage === 0,
    destroyInsideWindow: proof.threeClient.insideWindow.destroyed && proof.threeClient.insideWindow.anchorCleared,
  };
  proof.clauses = clauses;
  proof.pass =
    Object.values(clauses).every(Boolean) &&
    inProcess.deploy?.anchorId === "anchor-trench" &&
    inProcess.outsideWindow?.damage === 0 &&
    inProcess.insideWindow?.destroyed === true;

  await mkdir(artifactDir, { recursive: true });
  await writeFile(path.join(artifactDir, "gate2-ac5-api-proof.json"), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify({ pass: proof.pass, clauses, artifact: path.join(artifactDir, "gate2-ac5-api-proof.json") }, null, 2));
  if (!proof.pass) process.exitCode = 1;
} finally {
  if (worker) worker.kill();
}
