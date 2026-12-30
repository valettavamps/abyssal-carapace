import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { AC4_FIXTURE_ID, lootEquals, snapshotLoot, type PlayerSnapshot } from "@abyssal/shared";

async function api(path: string, init?: RequestInit) {
  const res = await SELF.fetch(`https://coratide.test${path}`, init);
  const body = (await res.json()) as Record<string, any>;
  return { res, body };
}

const seq: Record<string, number> = {};

async function act(playerId: string, action: Record<string, unknown>) {
  seq[playerId] = (seq[playerId] ?? 0) + 1;
  const result = await api(`/api/player/${playerId}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...action, seq: seq[playerId] }),
  });
  if (!result.res.ok && action.type !== "commandDrone" && action.type !== "lockTarget") {
    throw new Error(`${playerId} ${String(action.type)} failed: ${result.body.error ?? result.body.reason}`);
  }
  return result;
}

async function travelTwilight(playerId: string) {
  const start = (await api(`/api/player/${playerId}/state`)).body as PlayerSnapshot;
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
  const { body } = await api(`/api/player/${playerId}/state`);
  return body as PlayerSnapshot;
}

describe("AC-4 Worker + Durable Object two-client combat", () => {
  it("exposes fixture:ac4-combat JSON", async () => {
    const fixture = await api("/api/fixtures/ac4-combat");
    expect(fixture.body.fixtureId).toBe(AC4_FIXTURE_ID);
    expect(fixture.body.oneShotBlocked).toBe(true);
    expect(fixture.body.lootExact).toBe(true);
    expect(fixture.body.repair.paid).toBe(true);
    expect(fixture.body.hatch.undocked).toBe(true);
  });

  it("drives two clients through guard absorb, shield gate, full loot, repair, hatch, and tamper rejects", async () => {
    const attacker = "guest-ac4-atk";
    const defender = "guest-ac4-def";
    await travelTwilight(attacker);
    let def = await travelTwilight(defender);
    expect(def.zoneId).toBe("twilight-shelf");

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
    def = (await api(`/api/player/${defender}/state`)).body as PlayerSnapshot;
    const preLoot = snapshotLoot(def);

    const locked = await act(attacker, { type: "lockTarget", targetId: defender });
    expect(locked.res.ok).toBe(true);
    const heavy = await act(attacker, { type: "fire", volley: "heavy" });
    expect(heavy.res.ok).toBe(true);
    def = (await api(`/api/player/${defender}/state`)).body as PlayerSnapshot;
    expect(def.combatLog.some((entry) => entry.kind === "guard_absorb")).toBe(true);
    expect(def.combatLog.some((entry) => entry.kind === "shield_gate" && entry.oneShotPrevented)).toBe(true);
    expect(def.combat.hull).toBeGreaterThan(0);
    expect(def.combat.cracked).toBe(false);

    await act(attacker, { type: "stopFire" });
    for (let i = 0; i < 40 && !def.combat.cracked; i++) {
      await act(attacker, { type: "fire", volley: "standard" });
      def = (await api(`/api/player/${defender}/state`)).body as PlayerSnapshot;
    }
    expect(def.combat.cracked).toBe(true);
    expect(def.zoneId).toBe("home-reef");
    expect(def.combat.awaitingChoice).toBe(true);
    const wreck = def.combatLog.length ? (await api("/api/world/state")).body.wrecks.find((entry: { ownerId: string }) => entry.ownerId === defender) : null;
    expect(wreck).toBeTruthy();
    expect(lootEquals(preLoot, wreck.items)).toBe(true);

    const credits = def.credits;
    const repaired = await act(defender, { type: "repairShell" });
    expect(repaired.body.combat.cracked).toBe(false);
    expect(repaired.body.credits).toBe(credits - 320);
    expect(repaired.body.combat.hull).toBeGreaterThan(1);

    const back = await travelTwilight(defender);
    expect(back.zoneId).toBe("twilight-shelf");
    expect(back.combat.cracked).toBe(false);
    await act(defender, { type: "launchDrone", role: "guard" });
    await act(attacker, { type: "lockTarget", targetId: defender });
    def = (await api(`/api/player/${defender}/state`)).body as PlayerSnapshot;
    for (let i = 0; i < 50 && !def.combat.cracked; i++) {
      await act(attacker, { type: "fire", volley: "standard" });
      def = (await api(`/api/player/${defender}/state`)).body as PlayerSnapshot;
    }
    expect(def.combat.cracked).toBe(true);
    const hatched = await act(defender, { type: "hatchBackup" });
    expect(hatched.body.docked).toBe(false);
    expect(hatched.body.combat.cracked).toBe(false);
    expect(hatched.body.eggSlots.some((egg: { buried: boolean }) => !egg.buried)).toBe(true);
    expect(hatched.body.bays.every((bay: { fitting: string }) => bay.fitting === "drone")).toBe(true);

    const speed = await api(`/api/player/${attacker}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "setPosition", position: { x: 40, y: 3, z: -40 }, seq: (seq[attacker] ?? 0) + 1 }),
    });
    expect(speed.res.status).toBe(400);
    expect(String(speed.body.reason ?? speed.body.error)).toMatch(/Speed hack/i);

    const replay = await api(`/api/player/${attacker}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "tick", seq: seq[attacker] }),
    });
    expect(replay.res.status).toBe(400);
    expect(replay.body.code === "replayed_seq" || /seq/i.test(String(replay.body.error))).toBe(true);

    const unowned = await act(attacker, { type: "commandDrone", droneId: `${defender}:guard` });
    expect(unowned.res.status).toBe(400);
    expect(String(unowned.body.error)).toMatch(/Unowned drone/i);

    const forged = await act(attacker, { type: "lockTarget", targetId: "??forged" });
    expect(forged.res.status).toBe(400);
  });
});
