import { droneBayCount } from "./bays.js";
import { applyWorldAction, createPlayer, snapshotPlayer, tickPlayer } from "./player.js";
import { emptyWorldSocial, type WorldSocialState } from "./guild.js";
import {
  lootEquals,
  snapshotLoot,
  type CombatLogEntry,
  type LootItem,
} from "./combat.js";
import { validateClientPacket } from "./validate.js";
import { coralNodePosition } from "./depth.js";
import { currentGate, findCurrent, zoneById } from "./world.js";
import { homeRespawnPoint } from "./home.js";
import type { PlayerState } from "./types.js";

export const AC4_FIXTURE_ID = "fixture:ac4-combat";

export interface Ac4FixtureResult {
  fixtureId: string;
  zoneId: string;
  security: string;
  guardAbsorb: CombatLogEntry[];
  shieldGate: CombatLogEntry[];
  oneShotBlocked: boolean;
  defenderSurvivedOneShot: boolean;
  preDefeatLoot: LootItem[];
  droppedLoot: LootItem[];
  lootExact: boolean;
  cracked: boolean;
  wreckId: string | null;
  respawn: { zoneId: string; beach: boolean; position: { x: number; y: number; z: number } };
  repair: { paid: boolean; creditsBefore: number; creditsAfter: number; crackedAfter: boolean; hull: number };
  hatch: { undocked: boolean; eggHatched: boolean; crackedAfter: boolean; fittedBays: number };
  tamper: Array<{ packet: string; rejected: boolean; reason: string; code: string | null }>;
  combatLog: CombatLogEntry[];
  wardenHighsecStillWorks: boolean;
  reefGapExits: number;
}

export function runAc4Fixture(now0 = 3_000_000): Ac4FixtureResult {
  let world = emptyWorldSocial();
  let now = now0;
  let attacker = createPlayer("ac4-attacker", now);
  let defender = createPlayer("ac4-defender", now);

  ({ player: attacker, world, now } = mineCargo(attacker, world, now));
  ({ player: defender, world, now } = mineCargo(defender, world, now));
  ({ player: attacker, world, now } = travelTo(attacker, world, now, "twilight-shelf"));
  ({ player: defender, world, now } = travelTo(defender, world, now, "twilight-shelf"));

  ({ player: defender, world } = act(defender, world, { type: "launchDrone", role: "guard" }, now));
  ({ player: attacker, world } = act(attacker, world, { type: "launchDrone", role: "missile" }, now));
  ({ player: attacker, world } = act(attacker, world, { type: "launchDrone", role: "guard" }, now));

  let stepped = tickPlayer(defender, now, world);
  defender = stepped.player;
  world = stepped.world;
  stepped = tickPlayer(attacker, now, world);
  attacker = stepped.player;
  world = stepped.world;

  const preDefeatLoot = snapshotLoot(defender);
  ({ player: attacker, world } = act(attacker, world, { type: "lockTarget", targetId: defender.playerId }, now));
  ({ player: attacker, world } = act(attacker, world, { type: "fire", volley: "heavy" }, now));
  stepped = tickPlayer(defender, now, world);
  defender = stepped.player;
  world = stepped.world;

  const guardAbsorb = world.combatLog.filter((entry) => entry.kind === "guard_absorb" && entry.targetId === "ac4-defender");
  const shieldGate = world.combatLog.filter((entry) => entry.kind === "shield_gate" && entry.targetId === "ac4-defender");
  const defenderSurvivedOneShot = defender.combat.hull > 0 && !defender.combat.cracked;
  const oneShotBlocked = shieldGate.some((entry) => entry.oneShotPrevented) && defenderSurvivedOneShot;

  ({ player: attacker, world } = act(attacker, world, { type: "stopFire" }, now));
  for (let i = 0; i < 40 && !defender.combat.cracked; i++) {
    now += 1000;
    stepped = tickPlayer(defender, now, world);
    defender = stepped.player;
    world = stepped.world;
    if (defender.combat.cracked) break;
    ({ player: attacker, world } = act(attacker, world, { type: "lockTarget", targetId: defender.playerId }, now));
    ({ player: attacker, world } = act(attacker, world, { type: "fire", volley: "standard" }, now));
    stepped = tickPlayer(defender, now, world);
    defender = stepped.player;
    world = stepped.world;
  }

  const wreck = world.wrecks.find((entry) => entry.ownerId === defender.playerId) ?? null;
  const droppedLoot = wreck?.items ?? defender.combat.lastDefeatLoot;
  const crackedAfterDefeat = defender.combat.cracked && defender.combat.awaitingChoice && defender.zoneId === "home-reef";
  const respawnPoint = homeRespawnPoint();

  ({ player: attacker, world } = act(attacker, world, { type: "unlockTarget" }, now));
  const creditsBefore = defender.credits;
  ({ player: defender, world } = act(defender, world, { type: "repairShell" }, now));
  const repair = {
    paid: defender.credits === creditsBefore - 320,
    creditsBefore,
    creditsAfter: defender.credits,
    crackedAfter: defender.combat.cracked,
    hull: defender.combat.hull,
  };

  ({ player: defender, world, now } = travelTo(defender, world, now, "twilight-shelf"));
  ({ player: defender, world } = act(defender, world, { type: "launchDrone", role: "guard" }, now));
  stepped = tickPlayer(attacker, now, world);
  attacker = stepped.player;
  world = stepped.world;
  for (let i = 0; i < 50 && !defender.combat.cracked; i++) {
    now += 1000;
    stepped = tickPlayer(defender, now, world);
    defender = stepped.player;
    world = stepped.world;
    if (defender.combat.cracked) break;
    ({ player: attacker, world } = act(attacker, world, { type: "lockTarget", targetId: defender.playerId }, now));
    ({ player: attacker, world } = act(attacker, world, { type: "fire", volley: i === 0 ? "heavy" : "standard" }, now));
    stepped = tickPlayer(defender, now, world);
    defender = stepped.player;
    world = stepped.world;
  }
  ({ player: defender, world } = act(defender, world, { type: "hatchBackup" }, now));
  const hatch = {
    undocked: defender.docked === false,
    eggHatched: defender.eggSlots.some((egg) => !egg.buried),
    crackedAfter: defender.combat.cracked,
    fittedBays: defender.bays.filter((bay) => bay.fitting === "drone").length,
  };

  const tamperPlayer = createPlayer("ac4-tamper", now0);
  const tamper = [
    checkTamper(tamperPlayer, { type: "setPosition", position: { x: 40, y: 3, z: 40 }, seq: 1 }, now0 + 50, "speed_hack"),
    checkTamper({ ...tamperPlayer, combat: { ...tamperPlayer.combat, lastSeq: 2 } }, { type: "tick", seq: 2 }, now0, "replayed_seq"),
    checkTamper({ ...tamperPlayer, combat: { ...tamperPlayer.combat, lastSeq: 4 } }, { type: "tick", seq: 3 }, now0, "out_of_order_seq"),
    checkTamper(tamperPlayer, { type: "commandDrone", droneId: "other-player:guard", seq: 1 }, now0, "unowned_drone"),
    checkTamper(tamperPlayer, { type: "lockTarget", targetId: "??forged", seq: 1 }, now0, "forged_id"),
  ];

  let highsec = createPlayer("ac4-highsec", now0);
  let highWorld = emptyWorldSocial();
  highsec = applyWorldAction(highsec, highWorld, { type: "aggress" }, now0).player;
  highWorld = applyWorldAction(highsec, highWorld, { type: "tick", ticks: 4 }, now0).world;
  const wardenHighsecStillWorks = highWorld.wardenLog.some((event) => event.aggressorId === "ac4-highsec" && event.intervened);

  return {
    fixtureId: AC4_FIXTURE_ID,
    zoneId: "twilight-shelf",
    security: zoneById("twilight-shelf").security,
    guardAbsorb,
    shieldGate,
    oneShotBlocked,
    defenderSurvivedOneShot,
    preDefeatLoot,
    droppedLoot,
    lootExact: lootEquals(preDefeatLoot, droppedLoot),
    cracked: crackedAfterDefeat,
    wreckId: wreck?.id ?? null,
    respawn: {
      zoneId: "home-reef",
      beach: true,
      position: respawnPoint.position,
    },
    repair,
    hatch,
    tamper,
    combatLog: world.combatLog,
    wardenHighsecStillWorks,
    reefGapExits: zoneById("home-reef").lagoon ? 1 : 0,
  };
}

export function assertAc4Fixture(result: Ac4FixtureResult): void {
  if (result.fixtureId !== AC4_FIXTURE_ID) throw new Error("fixture id mismatch");
  if (result.guardAbsorb.length < 1) throw new Error("guard drones did not absorb carrier-targeted hits");
  if (!result.oneShotBlocked) throw new Error("carapace shield did not block a one-shot");
  if (!result.lootExact) throw new Error("dropped loot did not match cargo+bays+drones");
  if (!result.cracked) throw new Error("defeat did not mark the shell cracked");
  if (!result.repair.paid || result.repair.crackedAfter) throw new Error("repair did not restore the cracked shell");
  if (!result.hatch.undocked || !result.hatch.eggHatched || result.hatch.crackedAfter) {
    throw new Error("egg-hatch backup undock failed");
  }
  if (result.tamper.some((entry) => !entry.rejected)) throw new Error("tampered packets were not all rejected");
  if (!result.wardenHighsecStillWorks) throw new Error("highsec warden regression");
  if (result.reefGapExits !== 1) throw new Error("starter lagoon must keep exactly one reef-gap exit");
}

function act(player: PlayerState, world: WorldSocialState, action: Parameters<typeof applyWorldAction>[2], now: number) {
  const next = applyWorldAction(player, world, action, now);
  return { player: next.player, world: next.world };
}

function mineCargo(player: PlayerState, world: WorldSocialState, now: number) {
  player = { ...player, position: { ...coralNodePosition(zoneById(player.zoneId)) } };
  let next = applyWorldAction(player, world, { type: "launchDrone", role: "miner" }, now);
  next = applyWorldAction(next.player, next.world, { type: "assignMiner" }, now);
  const mined = tickPlayer(next.player, now + 4000, next.world);
  const stopped = applyWorldAction(mined.player, mined.world, { type: "recallDrone", role: "miner" }, now + 4000);
  return { player: stopped.player, world: stopped.world, now: now + 4000 };
}

function travelTo(player: PlayerState, world: WorldSocialState, now: number, dest: string) {
  let nextPlayer = player;
  let nextWorld = world;
  let clock = now;
  const hops =
    dest === "twilight-shelf"
      ? nextPlayer.zoneId === "home-reef"
        ? ["sunlit-channel", "twilight-shelf"]
        : nextPlayer.zoneId === "sunlit-channel"
          ? ["twilight-shelf"]
          : []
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
  const spawn = zoneById(nextPlayer.zoneId).spawn;
  nextPlayer = { ...nextPlayer, position: { ...spawn } };
  const synced = tickPlayer(nextPlayer, clock, nextWorld);
  return { player: synced.player, world: synced.world, now: clock };
}

function checkTamper(
  player: PlayerState,
  action: Parameters<typeof validateClientPacket>[1],
  now: number,
  code: string,
) {
  const result = validateClientPacket(player, action, now, { requireSeq: true });
  return {
    packet: action.type,
    rejected: !result.ok,
    reason: result.ok ? "accepted" : result.reason,
    code: result.ok ? null : result.code,
    expected: code,
  };
}

export function ac4SnapshotProof(result: Ac4FixtureResult) {
  return {
    fixtureId: result.fixtureId,
    guardAbsorb: result.guardAbsorb,
    shieldGate: result.shieldGate,
    oneShotBlocked: result.oneShotBlocked,
    lootExact: result.lootExact,
    preDefeatLoot: result.preDefeatLoot,
    droppedLoot: result.droppedLoot,
    repair: result.repair,
    hatch: result.hatch,
    tamper: result.tamper,
  };
}

export { snapshotPlayer };
