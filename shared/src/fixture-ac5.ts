import { applyWorldAction, createPlayer, snapshotPlayer, tickPlayer } from "./player.js";
import { emptyWorldSocial, type WorldSocialState } from "./guild.js";
import { currentGate, findCurrent, zoneById } from "./world.js";
import { isOutpostVulnerable, vulnerabilityWindow } from "./vulnerability.js";
import { darkWaterAnchorById, outpostOnAnchor } from "./outpost.js";
import type { PlayerState } from "./types.js";

export const AC5_FIXTURE_ID = "fixture:ac5-guild-outpost";
export const AC5_OUTSIDE_WINDOW = Date.UTC(2026, 5, 15, 17, 50, 0);
export const AC5_INSIDE_WINDOW = Date.UTC(2026, 5, 15, 18, 10, 0);

export interface Ac5FixtureResult {
  fixtureId: string;
  guild: { id: string; name: string; memberIds: string[]; chatCount: number };
  rosterShared: boolean;
  deploy: { ok: boolean; zoneId: string; anchorId: string; outpostId: string; hull: number };
  refusedOutsideDarkWater: { rejected: boolean; reason: string };
  refusedNonMemberDeploy: { rejected: boolean; reason: string };
  refusedDuplicateAnchor: { rejected: boolean; reason: string };
  refusedWrongZone: { rejected: boolean; reason: string };
  refusedForgedAnchor: { rejected: boolean; reason: string };
  dockRepair: {
    memberDocked: boolean;
    repaired: boolean;
    rearmed: boolean;
    hullBeforeDamage: number;
    shieldBeforeDamage: number;
    hullAfterDamage: number;
    shieldAfterDamage: number;
    hullAfterRepair: number;
    shieldAfterRepair: number;
    maxHull: number;
    maxShield: number;
    harvestBonus: number;
  };
  refusedNonMemberDock: { rejected: boolean; reason: string };
  outsideWindow: { open: boolean; damage: number; hullBefore: number; hullAfter: number };
  insideWindow: { open: boolean; destroyed: boolean; anchorCleared: boolean; wreckDropped: boolean };
  guildBookmarkUsesMembership: boolean;
  wardenHighsecStillWorks: boolean;
  clockInjectable: boolean;
}

export function runAc5Fixture(now0 = AC5_OUTSIDE_WINDOW): Ac5FixtureResult {
  let now = now0;
  let world = emptyWorldSocial();
  let founder = createPlayer("ac5-founder", now);
  let mate = createPlayer("ac5-mate", now);
  let rival = createPlayer("ac5-rival", now);

  ({ player: founder, world } = act(founder, world, { type: "createGuild", guildId: "guild-ac5", guildName: "Trench Compact" }, now));
  ({ player: founder, world } = act(founder, world, { type: "inviteGuild", inviteeId: mate.playerId }, now));
  ({ player: mate, world } = act(mate, world, { type: "joinGuild", guildId: "guild-ac5" }, now));
  ({ player: founder, world } = act(founder, world, { type: "guildChat", message: "Anchor is live" }, now));
  ({ player: mate, world } = act(mate, world, { type: "guildChat", message: "Dock when ready" }, now));

  const guild = world.guilds.find((entry) => entry.id === "guild-ac5")!;
  const rosterShared = guild.memberIds.includes(founder.playerId) && guild.memberIds.includes(mate.playerId);

  ({ player: founder, world, now } = travelTo(founder, world, now, "abyss-trench"));
  ({ player: mate, world, now } = travelTo(mate, world, now, "abyss-trench"));
  ({ player: rival, world, now } = travelTo(rival, world, now, "abyss-trench"));

  const refusedOutsideDarkWater = captureThrow(() => {
    const home = createPlayer("ac5-home", now);
    let social = emptyWorldSocial();
    let a = applyWorldAction(home, social, { type: "createGuild", guildId: "guild-home", guildName: "Home" }, now);
    social = a.world;
    let b = createPlayer("ac5-home-mate", now);
    b = applyWorldAction(b, social, { type: "joinGuild", guildId: "guild-home" }, now).player;
    social = applyWorldAction(b, social, { type: "joinGuild", guildId: "guild-home" }, now).world;
    applyWorldAction(a.player, social, { type: "deployOutpost", anchorId: "anchor-trench" }, now);
  });

  const refusedNonMemberDeploy = captureThrow(() => {
    applyWorldAction(rival, world, { type: "deployOutpost", anchorId: "anchor-trench" }, now);
  });

  founder = placeAtAnchor(founder, "anchor-trench");
  mate = placeAtAnchor(mate, "anchor-trench");
  rival = placeAtAnchor(rival, "anchor-trench");

  ({ player: founder, world } = act(founder, world, { type: "deployOutpost", anchorId: "anchor-trench" }, now));
  const deployed = world.outposts[0]!;

  const refusedDuplicateAnchor = captureThrow(() => {
    applyWorldAction(mate, world, { type: "deployOutpost", anchorId: "anchor-trench" }, now);
  });

  let ventWorld = world;
  let ventMate = { ...mate, zoneId: "abyss-vent", position: { ...zoneById("abyss-vent").guildAnchor!.position } };
  const refusedWrongZone = captureThrow(() => {
    applyWorldAction(ventMate, ventWorld, { type: "deployOutpost", anchorId: "anchor-trench" }, now);
  });

  const refusedForgedAnchor = captureThrow(() => {
    applyWorldAction(founder, world, { type: "deployOutpost", anchorId: "??forged" }, now);
  });

  ({ player: founder, world } = act(founder, world, { type: "launchDrone", role: "missile" }, now));
  ({ player: founder, world } = tickPlayer(founder, now, world));
  const hullBeforeDamage = founder.combat.hull;
  const shieldBeforeDamage = founder.combat.shield;
  ({ player: rival, world } = act(rival, world, { type: "launchDrone", role: "missile" }, now));
  ({ player: rival, world } = act(rival, world, { type: "lockTarget", targetId: founder.playerId }, now));
  ({ player: rival, world } = act(rival, world, { type: "fire", volley: "standard" }, now));
  ({ player: rival, world } = act(rival, world, { type: "stopFire" }, now));
  ({ player: founder, world } = tickPlayer(founder, now, world));
  const hullAfterDamage = founder.combat.hull;
  const shieldAfterDamage = founder.combat.shield;
  ({ player: founder, world } = act(founder, world, { type: "dock" }, now));
  const memberDocked = founder.docked && founder.dockedAt === deployed.id;
  ({ player: founder, world } = act(founder, world, { type: "outpostRepair" }, now));
  ({ player: founder, world } = tickPlayer(founder, now, world));
  const hullAfterRepair = founder.combat.hull;
  const shieldAfterRepair = founder.combat.shield;
  ({ player: founder, world } = act(founder, world, { type: "outpostRearm" }, now));
  const rearmed = founder.drones.missile.status === "docked" && founder.combat.shield === founder.combat.maxShield;
  const harvestBonus = snapshotPlayer(founder, now, world).harvestBonus;

  const refusedNonMemberDock = captureThrow(() => {
    applyWorldAction(rival, world, { type: "dock" }, now);
  });

  const hullBeforeOutside = world.outposts[0]!.hull;
  ({ player: rival, world } = act(rival, world, { type: "lockTarget", targetId: deployed.id }, now));
  ({ player: rival, world } = act(rival, world, { type: "fire", volley: "heavy" }, now));
  const hullAfterOutside = world.outposts[0]?.hull ?? 0;
  const outsideDamage = hullBeforeOutside - hullAfterOutside;

  ({ player: rival, world } = act(rival, world, { type: "stopFire" }, now));
  now = AC5_INSIDE_WINDOW;
  ({ player: rival, world } = act(rival, world, { type: "lockTarget", targetId: deployed.id }, now));
  for (let i = 0; i < 8 && world.outposts.length > 0; i++) {
    ({ player: rival, world } = act(rival, world, { type: "fire", volley: "standard" }, now));
    now += 1000;
    const stepped = tickPlayer(rival, now, world);
    rival = stepped.player;
    world = stepped.world;
  }

  const destroyed = world.outposts.length === 0;
  const anchorCleared = !outpostOnAnchor(world, "anchor-trench");
  const wreckDropped = world.wrecks.some((wreck) => wreck.ownerId === deployed.id);

  let bookmarkWorld = emptyWorldSocial();
  let scout = createPlayer("ac5-bm-scout", now0);
  let buddy = createPlayer("ac5-bm-buddy", now0);
  ({ player: scout, world: bookmarkWorld } = act(scout, bookmarkWorld, { type: "createGuild", guildId: "guild-bm", guildName: "Marks" }, now0));
  ({ player: buddy, world: bookmarkWorld } = act(buddy, bookmarkWorld, { type: "joinGuild", guildId: "guild-bm" }, now0));
  ({ player: scout, world: bookmarkWorld } = act(
    scout,
    bookmarkWorld,
    { type: "saveBookmark", bookmarkScope: "guild", bookmarkName: "Shared trench", position: scout.position },
    now0,
  ));
  const buddySnap = snapshotPlayer(buddy, now0, bookmarkWorld);
  ({ player: buddy, world: bookmarkWorld } = act(buddy, bookmarkWorld, { type: "leaveGuild" }, now0));
  const afterLeave = snapshotPlayer(buddy, now0, bookmarkWorld);
  const guildBookmarkUsesMembership = buddySnap.guildBookmarks.length === 1 && afterLeave.guildBookmarks.length === 0;

  let highsec = createPlayer("ac5-highsec", now0);
  let highWorld = emptyWorldSocial();
  highsec = applyWorldAction(highsec, highWorld, { type: "aggress" }, now0).player;
  highWorld = applyWorldAction(highsec, highWorld, { type: "tick", ticks: 4 }, now0).world;

  return {
    fixtureId: AC5_FIXTURE_ID,
    guild: { id: guild.id, name: guild.name, memberIds: guild.memberIds, chatCount: guild.chat.length },
    rosterShared,
    deploy: {
      ok: Boolean(deployed),
      zoneId: deployed.zoneId,
      anchorId: deployed.anchorId,
      outpostId: deployed.id,
      hull: deployed.maxHull,
    },
    refusedOutsideDarkWater,
    refusedNonMemberDeploy,
    refusedDuplicateAnchor,
    refusedWrongZone,
    refusedForgedAnchor,
    dockRepair: {
      memberDocked,
      repaired:
        (hullAfterDamage < hullBeforeDamage || shieldAfterDamage < shieldBeforeDamage) &&
        hullAfterRepair === founder.combat.maxHull &&
        shieldAfterRepair === founder.combat.maxShield,
      rearmed,
      hullBeforeDamage,
      shieldBeforeDamage,
      hullAfterDamage,
      shieldAfterDamage,
      hullAfterRepair,
      shieldAfterRepair,
      maxHull: founder.combat.maxHull,
      maxShield: founder.combat.maxShield,
      harvestBonus,
    },
    refusedNonMemberDock,
    outsideWindow: {
      open: vulnerabilityWindow(now0).open,
      damage: outsideDamage,
      hullBefore: hullBeforeOutside,
      hullAfter: hullAfterOutside,
    },
    insideWindow: {
      open: isOutpostVulnerable(AC5_INSIDE_WINDOW),
      destroyed,
      anchorCleared,
      wreckDropped,
    },
    guildBookmarkUsesMembership,
    wardenHighsecStillWorks: highWorld.wardenLog.some((event) => event.aggressorId === "ac5-highsec" && event.intervened),
    clockInjectable: !vulnerabilityWindow(AC5_OUTSIDE_WINDOW).open && vulnerabilityWindow(AC5_INSIDE_WINDOW).open,
  };
}

export function assertAc5Fixture(result: Ac5FixtureResult): void {
  if (result.fixtureId !== AC5_FIXTURE_ID) throw new Error("fixture id mismatch");
  if (!result.rosterShared || result.guild.memberIds.length < 2) throw new Error("guild roster missing members");
  if (!result.deploy.ok || result.deploy.anchorId !== "anchor-trench") throw new Error("outpost did not deploy on Dark Water anchor");
  if (!result.refusedOutsideDarkWater.rejected) throw new Error("deploy outside Dark Water was not refused");
  if (!result.dockRepair.memberDocked || !result.dockRepair.repaired || !result.dockRepair.rearmed) {
    throw new Error("guild dock repair/re-arm failed");
  }
  if (
    result.dockRepair.hullAfterDamage >= result.dockRepair.hullBeforeDamage &&
    result.dockRepair.shieldAfterDamage >= result.dockRepair.shieldBeforeDamage
  ) {
    throw new Error("docked member was not damaged before repair");
  }
  if (
    result.dockRepair.hullAfterRepair !== result.dockRepair.maxHull ||
    result.dockRepair.shieldAfterRepair !== result.dockRepair.maxShield
  ) {
    throw new Error("outpost repair did not restore hull and shield");
  }
  if (!result.refusedNonMemberDock.rejected) throw new Error("non-member dock was not refused");
  if (result.outsideWindow.damage !== 0) throw new Error("attacks outside the window must deal 0 damage");
  if (!result.insideWindow.destroyed || !result.insideWindow.anchorCleared) {
    throw new Error("window attack did not destroy the station and clear the anchor");
  }
  if (!result.guildBookmarkUsesMembership) throw new Error("guild bookmarks ignored membership");
  if (!result.wardenHighsecStillWorks) throw new Error("highsec warden regression");
}

function act(player: PlayerState, world: WorldSocialState, action: Parameters<typeof applyWorldAction>[2], now: number) {
  const next = applyWorldAction(player, world, action, now);
  return { player: next.player, world: next.world };
}

function travelTo(player: PlayerState, world: WorldSocialState, now: number, dest: string) {
  let nextPlayer = player;
  let nextWorld = world;
  let clock = now;
  const hops =
    dest === "abyss-trench"
      ? ["sunlit-garden", "twilight-canyon", "abyss-trench"]
      : dest === "twilight-shelf"
        ? ["sunlit-channel", "twilight-shelf"]
        : [];
  for (const hop of hops) {
    const current = findCurrent(nextPlayer.zoneId, hop);
    if (!current) throw new Error(`No current from ${nextPlayer.zoneId} to ${hop}`);
    const gate = currentGate(current, nextPlayer.zoneId);
    nextPlayer = { ...nextPlayer, position: { ...gate } };
    const jumped = applyWorldAction(nextPlayer, nextWorld, { type: "jumpCurrent", toZoneId: hop }, clock);
    nextPlayer = jumped.player;
    nextWorld = jumped.world;
    clock = nextPlayer.nav.jumpArriveAt ?? clock + 20_000;
    const arrived = tickPlayer(nextPlayer, clock, nextWorld);
    nextPlayer = arrived.player;
    nextWorld = arrived.world;
  }
  const synced = tickPlayer(nextPlayer, clock, nextWorld);
  return { player: synced.player, world: synced.world, now: clock };
}

function placeAtAnchor(player: PlayerState, anchorId: string): PlayerState {
  const anchor = darkWaterAnchorById(anchorId);
  if (!anchor) throw new Error(`Unknown anchor ${anchorId}`);
  return { ...player, zoneId: anchor.zoneId, position: { ...anchor.position } };
}

function captureThrow(fn: () => void): { rejected: boolean; reason: string } {
  try {
    fn();
    return { rejected: false, reason: "accepted" };
  } catch (err) {
    return { rejected: true, reason: err instanceof Error ? err.message : String(err) };
  }
}
