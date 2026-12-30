import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { AC3_FIXTURE_ID, type PlayerSnapshot } from "@abyssal/shared";

async function api(path: string, init?: RequestInit) {
  const res = await SELF.fetch(`https://coratide.test${path}`, init);
  const body = (await res.json()) as Record<string, any>;
  return { res, body };
}

async function act(playerId: string, action: unknown) {
  return api(`/api/player/${playerId}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(action),
  });
}

describe("AC-3 Worker + Durable Object exploration loop", () => {
  it("exposes the named traversal fixture and world map", async () => {
    const health = await api("/api/health");
    expect(health.body.ok).toBe(true);
    expect(health.body.title).toBe("Coratide");

    const fixture = await api("/api/fixtures/ac3-traversal");
    expect(fixture.body.fixtureId).toBe(AC3_FIXTURE_ID);
    expect(fixture.body.loadedStrictlySlower).toBe(true);
    expect(fixture.body.hiddenAbsentBefore).toBe(true);
    expect(fixture.body.revealedAfterSweep).toBe(true);
    expect(fixture.body.guildmateSlipstream.arrived).toBe(true);
    expect(fixture.body.warden.shallows.intervened).toBe(true);
    expect(fixture.body.warden.twilightInterventions).toBe(0);
    expect(fixture.body.warden.abyssalInterventions).toBe(0);

    const map = await api("/api/world/map");
    expect(map.body.map.zones).toHaveLength(9);
    const beaches = map.body.map.zones.flatMap((zone: { beach: { id: string; runwayColor: string } | null }) =>
      zone.beach ? [zone.beach] : [],
    );
    expect(beaches.map((beach: { id: string }) => beach.id)).toEqual(["nesting-beach", "garden-strand", "channel-spit"]);
    expect(new Set(beaches.map((beach: { runwayColor: string }) => beach.runwayColor)).size).toBe(3);
  });

  it("hides anomalies, reveals them after sweep, bookmarks, and slipstreams", async () => {
    const scout = "guest-ac3-scout";
    const mate = "guest-ac3-mate";
    let { body } = await api(`/api/player/${scout}/overview`);
    expect(body.overview.some((entry: { id: string }) => entry.id.includes("anomaly"))).toBe(false);

    ({ body } = await api(`/api/player/${scout}/state`));
    const landmark = (body as PlayerSnapshot).overview.find((entry) => entry.kind === "coral_reef")!;
    ({ body } = await act(scout, { type: "slipstream", targetId: landmark.id, range: 8 }));
    for (let i = 0; i < 40 && (body as PlayerSnapshot).nav.mode !== "idle"; i++) {
      ({ body } = await act(scout, { type: "tick", ticks: 2 }));
    }
    expect((body as PlayerSnapshot).nav.mode).toBe("idle");

    await act(scout, { type: "launchDrone", role: "scanner" });
    ({ body } = await act(scout, { type: "sweep" }));
    expect((body as PlayerSnapshot).overview.some((entry) => entry.source === "anomaly")).toBe(true);
    ({ body } = await api(`/api/player/${scout}/overview`));
    expect(body.overview.some((entry: { source: string }) => entry.source === "anomaly")).toBe(true);
    const wreck = (body as PlayerSnapshot).overview.find((entry) => entry.kind === "sunken_wreck")!;

    await act(scout, { type: "saveBookmark", bookmarkScope: "personal", anomalyId: wreck.id, bookmarkName: "Personal wreck" });
    await act(scout, { type: "createGuild", guildId: "guild-ac3", guildName: "Reef Compact" });
    ({ body } = await act(scout, { type: "saveBookmark", bookmarkScope: "guild", anomalyId: wreck.id, bookmarkName: "Guild wreck" }));
    expect((body as PlayerSnapshot).guildBookmarks.length).toBeGreaterThan(0);
    const guildBm = (body as PlayerSnapshot).guildBookmarks[0]!;

    await api(`/api/player/${mate}/state`);
    await act(mate, { type: "joinGuild", guildId: "guild-ac3" });
    ({ body } = await act(mate, { type: "slipstream", targetId: guildBm.id, range: 6 }));
    for (let i = 0; i < 40 && (body as PlayerSnapshot).nav.mode !== "idle"; i++) {
      ({ body } = await act(mate, { type: "tick", ticks: 2 }));
    }
    const mateSnap = body as PlayerSnapshot;
    expect(
      Math.hypot(
        mateSnap.position.x - guildBm.position.x,
        mateSnap.position.y - guildBm.position.y,
        mateSnap.position.z - guildBm.position.z,
      ),
    ).toBeLessThan(12);
  });

  it("logs a Shallows Warden response and zero Twilight/Abyssal interventions", async () => {
    const shallows = "guest-ac3-warden-high";
    await api(`/api/player/${shallows}/state`);
    await act(shallows, { type: "aggress" });
    await act(shallows, { type: "tick", ticks: 4 });

    const twilight = "guest-ac3-warden-low";
    await api(`/api/player/${twilight}/state`);
    await act(twilight, { type: "approach", targetId: "current-home-reef-sunlit-channel-home-reef" });
    await act(twilight, { type: "tick", ticks: 8 });
    await act(twilight, { type: "jumpCurrent", toZoneId: "sunlit-channel" });
    await act(twilight, { type: "tick", ticks: 20 });
    let { body } = await api(`/api/player/${twilight}/state`);
    if ((body as PlayerSnapshot).zoneId === "sunlit-channel") {
      await act(twilight, { type: "approach", targetId: "current-sunlit-channel-twilight-shelf-sunlit-channel" });
      await act(twilight, { type: "tick", ticks: 10 });
      await act(twilight, { type: "jumpCurrent", toZoneId: "twilight-shelf" });
      await act(twilight, { type: "tick", ticks: 24 });
    }
    await act(twilight, { type: "aggress" });
    await act(twilight, { type: "tick", ticks: 6 });

    const world = await api("/api/world/state");
    const log = world.body.wardenLog as Array<{ aggressorId: string; security: string; intervened: boolean; delayMs: number | null }>;
    const high = log.find((event) => event.aggressorId === shallows);
    expect(high?.intervened).toBe(true);
    expect(high?.delayMs ?? 9999).toBeLessThan(5000);
    expect(log.filter((event) => event.security !== "high" && event.intervened)).toHaveLength(0);
  });
});
