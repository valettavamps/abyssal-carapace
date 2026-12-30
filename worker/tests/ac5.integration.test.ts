import { SELF } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { AC5_FIXTURE_ID, AC5_INSIDE_WINDOW, AC5_OUTSIDE_WINDOW, type PlayerSnapshot } from "@abyssal/shared";

async function api(path: string, init?: RequestInit) {
  const res = await SELF.fetch(`https://coratide.test${path}`, init);
  const body = (await res.json()) as Record<string, any>;
  return { res, body };
}

const seq: Record<string, number> = {};

async function act(playerId: string, action: Record<string, unknown>) {
  const next = (seq[playerId] ?? 0) + 1;
  const result = await api(`/api/player/${playerId}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...action, seq: next }),
  });
  if (result.res.ok) seq[playerId] = next;
  return result;
}

async function setClock(now: number | null) {
  return api("/api/fixtures/clock", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ now }),
  });
}

async function must(playerId: string, action: Record<string, unknown>) {
  const result = await act(playerId, action);
  if (!result.res.ok) throw new Error(`${playerId} ${String(action.type)} failed: ${result.body.error ?? result.body.reason}`);
  return result;
}

async function travelAbyss(playerId: string) {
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
  return (await api(`/api/player/${playerId}/state`)).body as PlayerSnapshot;
}

describe("AC-5 Worker + Durable Object guild outposts", () => {
  afterEach(async () => {
    await setClock(null);
  });

  it("exposes fixture:ac5-guild-outpost JSON", async () => {
    const fixture = await api("/api/fixtures/ac5-guild-outpost");
    expect(fixture.body.fixtureId).toBe(AC5_FIXTURE_ID);
    expect(fixture.body.deploy.anchorId).toBe("anchor-trench");
    expect(fixture.body.outsideWindow.damage).toBe(0);
    expect(fixture.body.insideWindow.destroyed).toBe(true);
    expect(fixture.body.refusedOutsideDarkWater.rejected).toBe(true);
  });

  it("drives three clients through guild deploy, dock, window immunity, and destruction", async () => {
    await setClock(AC5_OUTSIDE_WINDOW);
    const founder = "guest-ac5-founder";
    const mate = "guest-ac5-mate";
    const rival = "guest-ac5-rival";

    await api(`/api/player/${founder}/state`);
    const created = await act(founder, { type: "createGuild", guildId: "guild-live-ac5", guildName: "Trench Compact" });
    expect(created.res.ok).toBe(true);
    await act(founder, { type: "inviteGuild", inviteeId: mate });
    await api(`/api/player/${mate}/state`);
    const joined = await act(mate, { type: "joinGuild", guildId: "guild-live-ac5" });
    expect(joined.body.guild.memberIds).toEqual(expect.arrayContaining([founder, mate]));

    const homeDeploy = await act(founder, { type: "deployOutpost", anchorId: "anchor-trench" });
    expect(homeDeploy.res.status).toBe(400);

    await travelAbyss(founder);
    await travelAbyss(mate);
    await travelAbyss(rival);

    const rivalDeploy = await act(rival, { type: "deployOutpost", anchorId: "anchor-trench" });
    expect(rivalDeploy.res.status).toBe(400);

    const deployed = await act(founder, { type: "deployOutpost", anchorId: "anchor-trench" });
    expect(deployed.res.ok).toBe(true);
    expect(deployed.body.outposts[0].anchorId).toBe("anchor-trench");
    const outpostId = deployed.body.outposts[0].id as string;

    const beforeDamage = (await api(`/api/player/${mate}/state`)).body as PlayerSnapshot;
    await must(rival, { type: "launchDrone", role: "missile" });
    await must(rival, { type: "lockTarget", targetId: mate });
    await must(rival, { type: "fire", volley: "standard" });
    await must(rival, { type: "stopFire" });
    const afterDamage = (await api(`/api/player/${mate}/state`)).body as PlayerSnapshot;
    expect(afterDamage.combat.shield).toBeLessThan(beforeDamage.combat.shield);
    expect(afterDamage.combat.cracked).toBe(false);

    const docked = await act(mate, { type: "dock" });
    expect(docked.body.docked).toBe(true);
    const repaired = await act(mate, { type: "outpostRepair" });
    expect(repaired.res.ok).toBe(true);
    const afterRepair = (await api(`/api/player/${mate}/state`)).body as PlayerSnapshot;
    expect(afterRepair.combat.hull).toBe(afterRepair.combat.maxHull);
    expect(afterRepair.combat.shield).toBe(afterRepair.combat.maxShield);
    const rearmed = await act(mate, { type: "outpostRearm" });
    expect(rearmed.res.ok).toBe(true);

    const rivalDock = await act(rival, { type: "dock" });
    expect(rivalDock.res.status).toBe(400);

    const hullBefore = (await api("/api/world/state")).body.outposts[0].hull as number;
    await act(rival, { type: "lockTarget", targetId: outpostId });
    await act(rival, { type: "fire", volley: "heavy" });
    await act(rival, { type: "stopFire" });
    const afterOutside = await api("/api/world/state");
    expect(afterOutside.body.vulnerability.open).toBe(false);
    expect(afterOutside.body.outposts[0].hull).toBe(hullBefore);

    await setClock(AC5_INSIDE_WINDOW);
    await act(rival, { type: "lockTarget", targetId: outpostId });
    for (let i = 0; i < 8; i++) {
      const world = await api("/api/world/state");
      if (!world.body.outposts?.length) break;
      await act(rival, { type: "fire", volley: "standard" });
    }
    const cleared = await api("/api/world/state");
    expect(cleared.body.outposts).toHaveLength(0);
    expect(cleared.body.vulnerability.open).toBe(true);

    const forged = await act(rival, { type: "deployOutpost", anchorId: "??forged" });
    expect(forged.res.status).toBe(400);

    await setClock(null);
  });
});
