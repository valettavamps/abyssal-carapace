import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { AC6_FIXTURE_ID, type PlayerSnapshot } from "@abyssal/shared";

async function api(path: string, init?: RequestInit) {
  const res = await SELF.fetch(`https://coratide.test${path}`, init);
  const body = (await res.json()) as Record<string, any>;
  return { res, body };
}

describe("AC-6 Worker + Durable Object zero-P2W", () => {
  it("exposes fixture:ac6-zero-p2w and keeps guest routes wallet-free", async () => {
    const health = await api("/api/health");
    expect(health.body.ok).toBe(true);
    expect(health.body.walletRequired).toBe(false);

    const fixture = await api("/api/fixtures/ac6-zero-p2w");
    expect(fixture.body.fixtureId).toBe(AC6_FIXTURE_ID);
    expect(fixture.body.zeroDifferences).toBe(true);
    expect(fixture.body.smuggleRejected.rejected).toBe(true);

    const guest = "guest-ac6-fresh";
    const state = await api(`/api/player/${guest}/state`);
    expect(state.res.ok).toBe(true);
    expect(state.body.playerId).toBe(guest);
    expect(state.body.cosmetics.carapace).toBeNull();
  });

  it("grants local cosmetics, rejects smuggled stats, and keeps derived stats identical", async () => {
    const plain = "guest-ac6-plain";
    const skinned = "guest-ac6-skin";
    const beforePlain = (await api(`/api/player/${plain}/state`)).body as PlayerSnapshot;
    const beforeSkin = (await api(`/api/player/${skinned}/state`)).body as PlayerSnapshot;
    expect(beforePlain.derived.speed).toBe(beforeSkin.derived.speed);

    const granted = await api("/api/fixtures/grant-skin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        playerId: skinned,
        skins: [
          { skinId: "abyss-ember", slot: "carapace", color: "#ff6a3d", patternId: "ember-scale" },
          { skinId: "reef-jade", slot: "drone_bay", color: "#3f8f78", patternId: "jade-plate" },
          { skinId: "violet-pulse", slot: "drone", color: "#b56bff", patternId: "pulse-ring" },
          { skinId: "amber-hold", slot: "cargo_pod", color: "#f0a43a", patternId: "amber-band" },
          { skinId: "trench-lantern", slot: "station", color: "#7af6ff", patternId: "lantern-grid" },
        ],
      }),
    });
    expect(granted.res.ok).toBe(true);
    expect(granted.body.cosmetics.carapace.skinId).toBe("abyss-ember");
    expect(granted.body.derived.speed).toBe(beforePlain.derived.speed);
    expect(granted.body.derived.cargoCapacity).toBe(beforePlain.derived.cargoCapacity);
    expect(granted.body.derived.miningRate).toBe(beforePlain.derived.miningRate);
    expect(granted.body.combat.maxShield).toBe(beforePlain.combat.maxShield);

    const smuggle = await api(`/api/player/${plain}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "grantSkin",
        skin: { skinId: "abyss-ember", slot: "carapace", color: "#ff6a3d", patternId: "ember-scale", miningRate: 99 },
      }),
    });
    expect(smuggle.res.status).toBe(400);
    expect(smuggle.body.code).toBe("smuggled_skin_stats");
  });
});
