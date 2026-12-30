import { describe, expect, it } from "vitest";
import {
  AC3_FIXTURE_ID,
  ZONES,
  applyWorldAction,
  assertAc3Fixture,
  createPlayer,
  defaultOverviewFor,
  emptyWorldSocial,
  runAc3Fixture,
  snapshotPlayer,
  tickPlayer,
  currentGate,
  findCurrent,
} from "../src/index.js";

describe("AC-3 ocean world fixture", () => {
  it("runs fixture:ac3-traversal across all proof rules", () => {
    const result = runAc3Fixture(2_000_000);
    expect(result.fixtureId).toBe(AC3_FIXTURE_ID);
    expect(ZONES).toHaveLength(9);
    expect(result.securityOrderedByDepth).toBe(true);
    expect(new Set(result.empty.tiers)).toEqual(new Set(["high", "low", "null"]));
    expect(result.loaded.ticks).toBeGreaterThan(result.empty.ticks);
    expect(result.loaded.speed).toBeLessThan(result.empty.speed);
    expect(result.loadedStrictlySlower).toBe(true);
    expect(result.slipstream.arrived).toBe(true);
    expect(result.hiddenAbsentBefore).toBe(true);
    expect(result.revealedAfterSweep).toBe(true);
    expect(result.personalBookmark).toBeTruthy();
    expect(result.guildBookmark).toBeTruthy();
    expect(result.guildmateSlipstream.arrived).toBe(true);
    expect(result.warden.shallows.intervened).toBe(true);
    expect(result.warden.shallows.delayMs ?? 9999).toBeLessThan(5000);
    expect(result.warden.twilightInterventions).toBe(0);
    expect(result.warden.abyssalInterventions).toBe(0);
    expect(result.fastTravelHome.position).toEqual(result.fastTravelHome.runwayStart);
    expect(new Set(result.beaches.map((beach) => beach.lightColor)).size).toBe(result.beaches.length);
    assertAc3Fixture(result);
  });

  it("keeps a current jump alive if a stale setPosition arrives", () => {
    let world = emptyWorldSocial();
    let player = createPlayer("jumper", 1000);
    const homeGate = currentGate(findCurrent("home-reef", "sunlit-channel")!, "home-reef");
    player = { ...player, position: { ...homeGate } };
    const jumped = applyWorldAction(player, world, { type: "jumpCurrent", toZoneId: "sunlit-channel" }, 1000);
    player = jumped.player;
    world = jumped.world;
    expect(player.nav.mode).toBe("jumping");
    const stale = applyWorldAction(player, world, { type: "setPosition", position: { ...homeGate } }, 1100);
    expect(stale.player.nav.mode).toBe("jumping");
    const arrived = tickPlayer(stale.player, stale.player.nav.jumpArriveAt ?? 20_000, world);
    expect(arrived.player.zoneId).toBe("sunlit-channel");
    let rapid = createPlayer("rapid-jump", 2000);
    rapid = { ...rapid, position: { ...homeGate } };
    rapid = applyWorldAction(rapid, emptyWorldSocial(), { type: "jumpCurrent", toZoneId: "sunlit-channel" }, 2000).player;
    for (let i = 0; i < 8 && rapid.zoneId === "home-reef"; i++) {
      rapid = applyWorldAction(rapid, emptyWorldSocial(), { type: "tick", ticks: 2 }, 2000 + i * 16).player;
    }
    expect(rapid.zoneId).toBe("sunlit-channel");
  });

  it("keeps hidden anomalies out of the default overview until a recon sweep", () => {
    let world = emptyWorldSocial();
    let player = createPlayer("scout-1", 10);
    const before = defaultOverviewFor(player);
    expect(before.some((entry) => entry.id.includes("anomaly"))).toBe(false);
    expect(() => applyWorldAction(player, world, { type: "sweep" }, 20)).toThrow(/Recon Scanner/);
    player = applyWorldAction(player, world, { type: "launchDrone", role: "scanner" }, 30).player;
    const swept = applyWorldAction(player, world, { type: "sweep" }, 40);
    player = swept.player;
    world = swept.world;
    const after = snapshotPlayer(player, 40, world);
    expect(after.overview.some((entry) => entry.source === "anomaly")).toBe(true);
  });

  it("lets a guildmate slipstream to a shared bookmark", () => {
    let world = emptyWorldSocial();
    let scout = createPlayer("scout-g", 100);
    scout = applyWorldAction(scout, world, { type: "launchDrone", role: "scanner" }, 100).player;
    let next = applyWorldAction(scout, world, { type: "sweep" }, 110);
    scout = next.player;
    world = next.world;
    next = applyWorldAction(scout, world, { type: "createGuild", guildId: "g1", guildName: "Tide" }, 120);
    scout = next.player;
    world = next.world;
    const anomalyId = scout.discoveredAnomalyIds[0]!;
    next = applyWorldAction(
      scout,
      world,
      { type: "saveBookmark", bookmarkScope: "guild", anomalyId, bookmarkName: "Shared reef" },
      130,
    );
    world = next.world;
    let mate = createPlayer("mate-g", 100);
    next = applyWorldAction(mate, world, { type: "joinGuild", guildId: "g1" }, 140);
    mate = next.player;
    world = next.world;
    const bookmark = world.guildBookmarks[0]!;
    next = applyWorldAction(mate, world, { type: "slipstream", targetId: bookmark.id, range: 6 }, 150);
    mate = next.player;
    world = next.world;
    for (let t = 1; t <= 80 && mate.nav.mode !== "idle"; t++) {
      const stepped = tickPlayer(mate, 150 + t * 1000, world);
      mate = stepped.player;
      world = stepped.world;
    }
    expect(
      Math.hypot(
        mate.position.x - bookmark.position.x,
        mate.position.y - bookmark.position.y,
        mate.position.z - bookmark.position.z,
      ),
    ).toBeLessThan(10);
  });

  it("treats a founder recreating the same guild as already joined", () => {
    let world = emptyWorldSocial();
    let scout = createPlayer("scout-idem", 100);
    let next = applyWorldAction(scout, world, { type: "createGuild", guildId: "g-idem", guildName: "Tide" }, 120);
    scout = next.player;
    world = next.world;
    next = applyWorldAction(scout, world, { type: "createGuild", guildId: "g-idem", guildName: "Tide" }, 130);
    expect(next.player.guildId).toBe("g-idem");
    expect(next.world.guilds).toHaveLength(1);
  });
});
