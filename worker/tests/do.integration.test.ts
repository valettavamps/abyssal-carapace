import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { trainingDurationMs, type PlayerSnapshot } from "@abyssal/shared";
import type { Env } from "../src/env.js";

async function api(path: string, init?: RequestInit) {
  const res = await SELF.fetch(`https://carapace.test${path}`, init);
  const body = (await res.json()) as PlayerSnapshot & { ok?: boolean; error?: string };
  return { res, body };
}

describe("Worker + Durable Object HTTP loop", () => {
  it("creates guest state, persists across requests, and returns AC-2 JSON", async () => {
    const playerId = "guest-do-1";
    const health = await api("/api/health");
    expect(health.body.ok).toBe(true);

    let { body } = await api(`/api/player/${playerId}/state`);
    expect(body.playerId).toBe(playerId);
    expect(body.hatchery.pilots.length).toBeGreaterThan(0);
    expect(body.bays).toHaveLength(4);

    ({ body } = await api(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "claimStarter" }),
    }));
    expect(body.skills.manuals).toHaveLength(6);

    const weapons = body.skills.manuals.find((m) => m.treeId === "weapons")!;
    const hauling = body.skills.manuals.find((m) => m.treeId === "hauling_cargo")!;
    ({ body } = await api(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "injectManual", manualId: weapons.id }),
    }));
    expect(body.skills.injectedTrees).toContain("weapons");

    ({ body } = await api(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "injectManual", manualId: hauling.id }),
    }));
    ({ body } = await api(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "queueSkill", skillId: "torpedo_gunnery", targetLevel: 1 }),
    }));
    expect(body.training?.skillId).toBe("torpedo_gunnery");
    const startedElapsed = body.training?.elapsedMs ?? 0;

    ({ body } = await api(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "launchDrone", role: "miner" }),
    }));
    ({ body } = await api(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "assignMiner" }),
    }));

    const parentA = body.hatchery.pilots[0]!.id;
    const parentB = body.hatchery.pilots[1]!.id;
    ({ body } = await api(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "breed", parentA, parentB, seed: 11 }),
    }));
    expect(body.hatchery.pilots).toHaveLength(7);
    const offspring = body.hatchery.pilots[6]!;
    expect(offspring.parentIds).toEqual([parentA, parentB]);
    expect(offspring.traits.harvest).toBeGreaterThanOrEqual(1);

    const speedBefore = body.derived.speed;
    const capBefore = body.derived.cargoCapacity;
    ({ body } = await api(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "fitBay", bayIndex: 3, fitting: "cargo_pod" }),
    }));
    expect(body.bays[3]?.fitting).toBe("cargo_pod");
    expect(body.derived.cargoCapacity).toBe(capBefore + 90);
    expect(body.derived.speed).toBeLessThan(speedBefore);

    await new Promise((r) => setTimeout(r, 1200));
    const reloaded = await api(`/api/player/${playerId}/state`);
    expect(reloaded.body.coralOre).toBeGreaterThan(0);
    expect(reloaded.body.hatchery.pilots).toHaveLength(7);
    expect(reloaded.body.hatchery.pilots[6]?.traits).toEqual(offspring.traits);
    expect(reloaded.body.bays[3]?.fitting).toBe("cargo_pod");
    expect(reloaded.body.training?.elapsedMs ?? 0).toBeGreaterThan(startedElapsed);
    expect(reloaded.body.skills.injectedTrees).toContain("weapons");

    const bindings = env as unknown as Env;
    const id = bindings.PLAYER_CARRIER.idFromName(playerId);
    const stub = bindings.PLAYER_CARRIER.get(id);
    const stored = await stub.fetch(`https://do/state?playerId=${playerId}`);
    const storedBody = (await stored.json()) as PlayerSnapshot;
    expect(storedBody.playerId).toBe(playerId);
    expect(trainingDurationMs("torpedo_gunnery", 1)).toBe(8000);
  });
});
