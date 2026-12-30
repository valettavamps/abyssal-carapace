import { carrierSpeed } from "./bays.js";
import { toGameplayStats } from "./gameplay.js";
import { applyWorldAction, createPlayer, defaultOverviewFor, snapshotPlayer, tickPlayer } from "./player.js";
import { emptyWorldSocial, type WorldSocialState } from "./guild.js";
import { anomaliesForZone, defaultOverview } from "./exploration.js";
import { currentGate, findCurrent, securityOrderedByDepth, travelTicks, zoneById, zoneMap } from "./world.js";
import { wardenInterventionCount } from "./security.js";
import type { PlayerState } from "./types.js";

export const AC3_FIXTURE_ID = "fixture:ac3-traversal";

export interface Ac3FixtureResult {
  fixtureId: string;
  securityOrderedByDepth: boolean;
  map: ReturnType<typeof zoneMap>;
  empty: TraversalLog;
  loaded: TraversalLog;
  loadedStrictlySlower: boolean;
  slipstream: { targetId: string; arrived: boolean; distance: number; ticks: number };
  overviewBefore: ReturnType<typeof defaultOverview>;
  overviewAfter: ReturnType<typeof snapshotPlayer>["overview"];
  hiddenAbsentBefore: boolean;
  revealedAfterSweep: boolean;
  personalBookmark: unknown;
  guildBookmark: unknown;
  guildmateSlipstream: { arrived: boolean; targetId: string; ticks: number };
  warden: {
    shallows: { intervened: boolean; delayMs: number | null };
    twilightInterventions: number;
    abyssalInterventions: number;
    log: WorldSocialState["wardenLog"];
  };
  fastTravelHome: { position: { x: number; y: number; z: number }; runwayStart: { x: number; y: number; z: number } };
  beaches: Array<{ id: string; lightColor: string }>;
}

interface TraversalLog {
  zones: string[];
  tiers: string[];
  ticks: number;
  seconds: number;
  speed: number;
  hops: Array<{ from: string; to: string; ticks: number; speed: number }>;
}

export function runAc3Fixture(now0 = 1_000_000): Ac3FixtureResult {
  let world = emptyWorldSocial();
  let empty = createPlayer("fixture-empty", now0);
  let loaded = makeLoadedHauler(createPlayer("fixture-loaded", now0), now0);
  const emptySpeed = carrierSpeed(toGameplayStats(empty));
  const loadedSpeed = carrierSpeed(toGameplayStats(loaded));
  const hops = ["sunlit-channel", "twilight-shelf", "twilight-canyon", "abyss-trench"];
  const emptyRun = traverse(empty, world, now0, hops);
  empty = emptyRun.player;
  world = emptyRun.world;
  const loadedRun = traverse(loaded, world, now0, hops);
  loaded = loadedRun.player;
  world = loadedRun.world;

  let scout = createPlayer("fixture-scout", now0);
  const overviewBefore = defaultOverviewFor(scout);
  const hidden = anomaliesForZone("home-reef");
  const hiddenAbsentBefore = hidden.every((anomaly) => !overviewBefore.some((entry) => entry.id === anomaly.id));

  const landmark = snapshotPlayer(scout, now0, world).overview.find((entry) => entry.kind === "coral_reef")!;
  let slip = applyWorldAction(scout, world, { type: "slipstream", targetId: landmark.id, range: 8 }, now0);
  scout = slip.player;
  world = slip.world;
  let slipTicks = 0;
  while (scout.nav.mode !== "idle" && slipTicks < 80) {
    slipTicks += 1;
    const stepped = tickPlayer(scout, now0 + slipTicks * 1000, world);
    scout = stepped.player;
    world = stepped.world;
  }
  const slipDist = Math.hypot(
    scout.position.x - landmark.position.x,
    scout.position.y - landmark.position.y,
    scout.position.z - landmark.position.z,
  );

  let launched = applyWorldAction(scout, world, { type: "launchDrone", role: "scanner" }, now0 + slipTicks * 1000);
  scout = launched.player;
  world = launched.world;
  const swept = applyWorldAction(scout, world, { type: "sweep" }, now0 + slipTicks * 1000);
  scout = swept.player;
  world = swept.world;
  const overviewAfter = snapshotPlayer(scout, now0 + slipTicks * 1000, world).overview;
  const revealedAfterSweep = hidden.every((anomaly) => overviewAfter.some((entry) => entry.id === anomaly.id));
  const wreck = hidden.find((anomaly) => anomaly.kind === "sunken_wreck")!;

  const personal = applyWorldAction(
    scout,
    world,
    { type: "saveBookmark", bookmarkScope: "personal", anomalyId: wreck.id, bookmarkName: "Wreck mark" },
    now0 + slipTicks * 1000,
  );
  scout = personal.player;
  world = personal.world;
  const created = applyWorldAction(
    scout,
    world,
    { type: "createGuild", guildId: "guild-reef", guildName: "Reef Compact" },
    now0 + slipTicks * 1000,
  );
  scout = created.player;
  world = created.world;
  const shared = applyWorldAction(
    scout,
    world,
    { type: "saveBookmark", bookmarkScope: "guild", anomalyId: wreck.id, bookmarkName: "Guild wreck" },
    now0 + slipTicks * 1000,
  );
  scout = shared.player;
  world = shared.world;

  let mate = createPlayer("fixture-mate", now0);
  const joined = applyWorldAction(mate, world, { type: "joinGuild", guildId: "guild-reef" }, now0);
  mate = joined.player;
  world = joined.world;
  const guildBm = world.guildBookmarks[0]!;
  const mateSlip = applyWorldAction(mate, world, { type: "slipstream", targetId: guildBm.id, range: 6 }, now0);
  mate = mateSlip.player;
  world = mateSlip.world;
  let mateTicks = 0;
  while (mate.nav.mode !== "idle" && mateTicks < 80) {
    mateTicks += 1;
    const stepped = tickPlayer(mate, now0 + mateTicks * 1000, world);
    mate = stepped.player;
    world = stepped.world;
  }
  const mateArrived =
    Math.hypot(
      mate.position.x - guildBm.position.x,
      mate.position.y - guildBm.position.y,
      mate.position.z - guildBm.position.z,
    ) <= 10;

  let shallows = createPlayer("fixture-shallows", now0);
  let agg = applyWorldAction(shallows, world, { type: "aggress" }, now0);
  shallows = agg.player;
  world = agg.world;
  const afterWarden = tickPlayer(shallows, now0 + 3000, world);
  shallows = afterWarden.player;
  world = afterWarden.world;
  const shallowsEvent = world.wardenLog.find((event) => event.aggressorId === "fixture-shallows")!;

  let twilight = createPlayer("fixture-twilight", now0);
  twilight = forceZone(twilight, "twilight-shelf");
  agg = applyWorldAction(twilight, world, { type: "aggress" }, now0);
  twilight = agg.player;
  world = agg.world;
  world = tickPlayer(twilight, now0 + 5000, world).world;

  let abyss = createPlayer("fixture-abyss", now0);
  abyss = forceZone(abyss, "abyss-trench");
  agg = applyWorldAction(abyss, world, { type: "aggress" }, now0);
  abyss = agg.player;
  world = agg.world;
  world = tickPlayer(abyss, now0 + 5000, world).world;

  let home = createPlayer("fixture-home", now0);
  home = { ...home, zoneId: "twilight-shelf", position: { ...zoneById("twilight-shelf").spawn } };
  const traveled = applyWorldAction(home, world, { type: "fastTravelHome" }, now0);
  home = traveled.player;
  const runwayStart = zoneById("home-reef").beach!.runwayStart;

  return {
    fixtureId: AC3_FIXTURE_ID,
    securityOrderedByDepth: securityOrderedByDepth(),
    map: zoneMap(),
    empty: emptyRun.log(emptySpeed),
    loaded: loadedRun.log(loadedSpeed),
    loadedStrictlySlower: loadedRun.ticks > emptyRun.ticks && loadedSpeed < emptySpeed,
    slipstream: {
      targetId: landmark.id,
      arrived: slipDist <= 10,
      distance: Math.round(slipDist * 100) / 100,
      ticks: slipTicks,
    },
    overviewBefore,
    overviewAfter,
    hiddenAbsentBefore,
    revealedAfterSweep,
    personalBookmark: scout.personalBookmarks[0] ?? null,
    guildBookmark: world.guildBookmarks[0] ?? null,
    guildmateSlipstream: { arrived: mateArrived, targetId: guildBm.id, ticks: mateTicks },
    warden: {
      shallows: { intervened: shallowsEvent.intervened, delayMs: shallowsEvent.delayMs },
      twilightInterventions: world.wardenLog.filter((event) => event.security === "low" && event.intervened).length,
      abyssalInterventions: world.wardenLog.filter((event) => event.security === "null" && event.intervened).length,
      log: world.wardenLog,
    },
    fastTravelHome: { position: home.position, runwayStart },
    beaches: zoneMap().zones.flatMap((zone) => (zone.beach ? [{ id: zone.beach.id, lightColor: zone.beach.lightColor }] : [])),
  };
}

function makeLoadedHauler(player: PlayerState, now: number): PlayerState {
  let next = applyWorldAction(player, emptyWorldSocial(), { type: "claimStarter" }, now).player;
  const hauling = next.skills.manuals.find((manual) => manual.treeId === "hauling_cargo")!;
  next = applyWorldAction(next, emptyWorldSocial(), { type: "injectManual", manualId: hauling.id }, now).player;
  next = applyWorldAction(next, emptyWorldSocial(), { type: "fitBay", bayIndex: 2, fitting: "cargo_pod" }, now).player;
  next = applyWorldAction(next, emptyWorldSocial(), { type: "fitBay", bayIndex: 3, fitting: "cargo_pod" }, now).player;
  return { ...next, coralOre: next.coralOre + 80 };
}

function forceZone(player: PlayerState, zoneId: string): PlayerState {
  return { ...player, zoneId, position: { ...zoneById(zoneId).spawn } };
}

function traverse(
  start: PlayerState,
  world0: WorldSocialState,
  now0: number,
  hops: string[],
): { player: PlayerState; world: WorldSocialState; ticks: number; log: (speed: number) => TraversalLog } {
  let player = start;
  let world = world0;
  let now = now0;
  let ticks = 0;
  const hopLogs: TraversalLog["hops"] = [];
  const zones = [player.zoneId];
  const tiers = [zoneById(player.zoneId).security];

  for (const dest of hops) {
    const currentDef = findCurrent(player.zoneId, dest);
    if (!currentDef) throw new Error(`No current from ${player.zoneId} to ${dest}`);
    const gate = currentGate(currentDef, player.zoneId);
    player = { ...player, position: { ...gate } };
    const speed = carrierSpeed(toGameplayStats(player));
    const jumped = applyWorldAction(player, world, { type: "jumpCurrent", toZoneId: dest }, now);
    player = jumped.player;
    world = jumped.world;
    const hopTicks = travelTicks(currentDef.length, speed);
    now += hopTicks * 1000;
    ticks += hopTicks;
    const arrived = tickPlayer(player, now, world);
    player = arrived.player;
    world = arrived.world;
    hopLogs.push({ from: zones[zones.length - 1]!, to: player.zoneId, ticks: hopTicks, speed });
    zones.push(player.zoneId);
    tiers.push(zoneById(player.zoneId).security);
  }

  return {
    player,
    world,
    ticks,
    log: (speed: number) => ({
      zones,
      tiers,
      ticks,
      seconds: ticks,
      speed,
      hops: hopLogs,
    }),
  };
}

export function assertAc3Fixture(result: Ac3FixtureResult): void {
  if (result.fixtureId !== AC3_FIXTURE_ID) throw new Error("fixture id mismatch");
  if (!result.securityOrderedByDepth) throw new Error("security is not ordered by depth");
  const visited = new Set(result.empty.tiers);
  if (!visited.has("high") || !visited.has("low") || !visited.has("null")) {
    throw new Error("traversal missed a security tier");
  }
  if (!result.loadedStrictlySlower) throw new Error("loaded hauler was not slower");
  if (!result.slipstream.arrived) throw new Error("slipstream missed landmark");
  if (!result.hiddenAbsentBefore) throw new Error("hidden anomaly leaked into default overview");
  if (!result.revealedAfterSweep) throw new Error("recon sweep did not reveal anomalies");
  if (!result.personalBookmark || !result.guildBookmark) throw new Error("bookmarks missing");
  if (!result.guildmateSlipstream.arrived) throw new Error("guildmate slipstream failed");
  if (!result.warden.shallows.intervened || (result.warden.shallows.delayMs ?? 9999) >= 5000) {
    throw new Error("shallows warden did not intervene within 5s");
  }
  if (result.warden.twilightInterventions !== 0 || result.warden.abyssalInterventions !== 0) {
    throw new Error("warden intervened outside shallows");
  }
  if (wardenInterventionCount(result.warden.log, "low") !== 0) throw new Error("twilight warden log dirty");
}
