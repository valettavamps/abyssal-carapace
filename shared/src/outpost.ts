import { DRONE_ROLES, type PlayerState } from "./types.js";
import { DOCK_RANGE, ZONES, distance, zoneById, type Vec3 } from "./world.js";
import { guildForPlayer, type WorldSocialState } from "./guild.js";
import { maxHullOf, maxShieldOf, type CombatWorld, type Combatant, type LootWreck } from "./combat.js";
import { injectClock } from "./vulnerability.js";

export {
  DAY_MS,
  VULN_WINDOW_DURATION_MS,
  VULN_WINDOW_START_MS,
  isOutpostVulnerable,
  resolveWorldNow,
  vulnerabilityWindow,
} from "./vulnerability.js";
export type { VulnerabilityWindow, WorldClock } from "./vulnerability.js";

export const OUTPOST_MAX_HULL = 216;
export const OUTPOST_HARVEST_BONUS = 1.25;
export const OUTPOST_MIN_GUILD_SIZE = 2;
export const OUTPOST_WRECK_ORE = 18;

export interface OutpostStation {
  id: string;
  guildId: string;
  zoneId: string;
  anchorId: string;
  name: string;
  position: Vec3;
  hull: number;
  maxHull: number;
  deployedAt: number;
  deployedBy: string;
}

export function darkWaterAnchors() {
  return ZONES.filter((zone) => zone.band === "abyssal_dark_water" && zone.guildAnchor).map((zone) => ({
    zoneId: zone.id,
    anchorId: zone.guildAnchor!.id,
    name: zone.guildAnchor!.name,
    position: zone.guildAnchor!.position,
  }));
}

export function darkWaterAnchorById(anchorId: string) {
  return darkWaterAnchors().find((anchor) => anchor.anchorId === anchorId);
}

export function isDarkWaterZone(zoneId: string): boolean {
  return zoneById(zoneId).band === "abyssal_dark_water";
}

export function outpostIdForAnchor(anchorId: string): string {
  return `outpost-${anchorId}`;
}

export function injectWorldClock(world: WorldSocialState, desiredNow: number | null, wallNow: number): WorldSocialState {
  return { ...world, clock: injectClock(desiredNow, wallNow) };
}

export function outpostById(world: WorldSocialState, outpostId: string): OutpostStation | undefined {
  return (world.outposts ?? []).find((entry) => entry.id === outpostId);
}

export function outpostOnAnchor(world: WorldSocialState, anchorId: string): OutpostStation | undefined {
  return (world.outposts ?? []).find((entry) => entry.anchorId === anchorId);
}

export function guildOutpost(world: WorldSocialState, guildId: string): OutpostStation | undefined {
  return (world.outposts ?? []).find((entry) => entry.guildId === guildId);
}

export function harvestBonusFor(player: PlayerState, world: WorldSocialState): number {
  const guild = player.guildId
    ? world.guilds.find((entry) => entry.id === player.guildId)
    : guildForPlayer(world, player.playerId);
  if (!guild) return 1;
  const local = (world.outposts ?? []).some((entry) => entry.guildId === guild.id && entry.zoneId === player.zoneId);
  return local ? OUTPOST_HARVEST_BONUS : 1;
}

export function nearbyOutpost(world: WorldSocialState, player: PlayerState): OutpostStation | undefined {
  return (world.outposts ?? []).find(
    (entry) => entry.zoneId === player.zoneId && distance(player.position, entry.position) <= DOCK_RANGE,
  );
}

export function deployOutpost(
  world: WorldSocialState,
  player: PlayerState,
  anchorId: string | undefined,
  now: number,
): { world: WorldSocialState; outpost: OutpostStation } {
  const guild = player.guildId
    ? world.guilds.find((entry) => entry.id === player.guildId)
    : guildForPlayer(world, player.playerId);
  if (!guild || !guild.memberIds.includes(player.playerId)) {
    throw new Error("Only guild members can deploy an outpost");
  }
  if (guild.memberIds.length < OUTPOST_MIN_GUILD_SIZE) {
    throw new Error("A guild needs at least 2 members to deploy an outpost");
  }
  const zone = zoneById(player.zoneId);
  if (zone.band !== "abyssal_dark_water" || !zone.guildAnchor) {
    throw new Error("Outposts deploy only on Abyssal Dark Water anchors");
  }
  const requested = anchorId ?? zone.guildAnchor.id;
  const anchor = darkWaterAnchorById(requested);
  if (!anchor) throw new Error("Outposts deploy only on Abyssal Dark Water anchors");
  if (anchor.zoneId !== player.zoneId) throw new Error("Anchor is not in this zone");
  if (distance(player.position, anchor.position) > DOCK_RANGE) {
    throw new Error("Move closer to the Dark Water anchor to deploy");
  }
  if (outpostOnAnchor(world, anchor.anchorId)) throw new Error("That Dark Water anchor already holds an outpost");
  if (guildOutpost(world, guild.id)) throw new Error("This guild already holds an outpost");
  const outpost: OutpostStation = {
    id: outpostIdForAnchor(anchor.anchorId),
    guildId: guild.id,
    zoneId: anchor.zoneId,
    anchorId: anchor.anchorId,
    name: `${guild.name} Outpost`,
    position: { ...anchor.position },
    hull: OUTPOST_MAX_HULL,
    maxHull: OUTPOST_MAX_HULL,
    deployedAt: now,
    deployedBy: player.playerId,
  };
  return { world: { ...world, outposts: [...(world.outposts ?? []), outpost] }, outpost };
}

export function dockAtOutpost(world: WorldSocialState, player: PlayerState): { player: PlayerState; outpost: OutpostStation } {
  const outpost = nearbyOutpost(world, player);
  if (!outpost) throw new Error("No station to dock in this zone");
  const guild = guildForPlayer(world, player.playerId);
  if (!guild || guild.id !== outpost.guildId || !guild.memberIds.includes(player.playerId)) {
    throw new Error("Only guild members can dock at this outpost");
  }
  return {
    outpost,
    player: { ...player, docked: true, dockedAt: outpost.id, nav: { ...player.nav, mode: "idle", targetId: null, target: null } },
  };
}

export function requireDockedOutpost(world: WorldSocialState, player: PlayerState): OutpostStation {
  if (!player.docked || !player.dockedAt) throw new Error("Dock at the guild outpost first");
  const outpost = outpostById(world, player.dockedAt);
  if (!outpost) throw new Error("Dock at the guild outpost first");
  const guild = guildForPlayer(world, player.playerId);
  if (!guild || guild.id !== outpost.guildId) throw new Error("Only guild members can use this outpost");
  return outpost;
}

export function repairAtOutpost(world: WorldSocialState, player: PlayerState, now: number): PlayerState {
  requireDockedOutpost(world, player);
  if (player.combat.cracked || player.combat.awaitingChoice) {
    throw new Error("Cracked shells still need the Home Reef nesting beach");
  }
  const maxHull = maxHullOf(player);
  const maxShield = maxShieldOf(player);
  return {
    ...player,
    combat: {
      ...player.combat,
      hull: maxHull,
      maxHull,
      shield: maxShield,
      maxShield,
    },
    updatedAt: now,
  };
}

export function rearmAtOutpost(world: WorldSocialState, player: PlayerState, now: number): PlayerState {
  requireDockedOutpost(world, player);
  const drones = { ...player.drones };
  for (const role of DRONE_ROLES) {
    drones[role] = { ...drones[role], status: "docked" };
  }
  const maxShield = maxShieldOf(player);
  return {
    ...player,
    drones,
    mining: { ...player.mining, active: false },
    combat: {
      ...player.combat,
      shield: maxShield,
      maxShield,
      firing: false,
      lockTargetId: null,
      guardHp: 0,
    },
    updatedAt: now,
  };
}

export function upsertOutpostCombatants(world: CombatWorld & { outposts?: OutpostStation[] }, now: number): CombatWorld {
  const liveIds = new Set((world.outposts ?? []).map((entry) => entry.id));
  const combatants = { ...world.combatants };
  for (const [id, combatant] of Object.entries(combatants)) {
    if (combatant.kind === "outpost" && !liveIds.has(id)) delete combatants[id];
  }
  for (const outpost of world.outposts ?? []) {
    const existing = combatants[outpost.id];
    combatants[outpost.id] = outpostCombatant(outpost, existing, now);
  }
  return { ...world, combatants };
}

export function applyOutpostDamage(
  world: WorldSocialState,
  now: number,
): WorldSocialState {
  let next = world;
  for (const combatant of Object.values(next.combatants ?? {})) {
    if (combatant.kind !== "outpost") continue;
    const outpost = outpostById(next, combatant.id);
    if (!outpost) continue;
    if (combatant.hull === outpost.hull) continue;
    const hull = Math.max(0, combatant.hull);
    next = {
      ...next,
      outposts: next.outposts.map((entry) => (entry.id === outpost.id ? { ...entry, hull } : entry)),
    };
  }
  return settleDestroyedOutposts(next, now);
}

export function settleDestroyedOutposts(world: WorldSocialState, now: number): WorldSocialState {
  let next = world;
  for (const outpost of [...(next.outposts ?? [])]) {
    if (outpost.hull > 0) continue;
    const wreck: LootWreck = {
      id: `wreck-${outpost.id}-${now}`,
      zoneId: outpost.zoneId,
      position: { ...outpost.position },
      ownerId: outpost.id,
      items: [{ kind: "cargo", id: "coral-ore", qty: OUTPOST_WRECK_ORE }],
      createdAt: now,
      lootedBy: null,
    };
    const combatants = { ...next.combatants };
    delete combatants[outpost.id];
    next = {
      ...next,
      outposts: next.outposts.filter((entry) => entry.id !== outpost.id),
      wrecks: [...(next.wrecks ?? []), wreck],
      combatants,
      combatLog: [
        ...(next.combatLog ?? []),
        {
          at: now,
          tick: next.combatTick,
          kind: "defeat" as const,
          attackerId: null,
          targetId: outpost.id,
          damage: outpost.maxHull,
          absorbed: 0,
          applied: outpost.maxHull,
          guardHp: null,
          shield: 0,
          hull: 0,
          oneShotPrevented: false,
          note: `${outpost.name} destroyed; Dark Water anchor ${outpost.anchorId} cleared`,
        },
      ],
    };
  }
  return next;
}

export function syncOutpostHullFromCombat(world: WorldSocialState): WorldSocialState {
  return {
    ...world,
    outposts: (world.outposts ?? []).map((outpost) => {
      const combatant = world.combatants?.[outpost.id];
      if (!combatant || combatant.kind !== "outpost") return outpost;
      return { ...outpost, hull: Math.max(0, combatant.hull) };
    }),
  };
}

function outpostCombatant(outpost: OutpostStation, existing: Combatant | undefined, now: number): Combatant {
  return {
    id: outpost.id,
    kind: "outpost",
    zoneId: outpost.zoneId,
    position: { ...outpost.position },
    hull: existing?.kind === "outpost" ? existing.hull : outpost.hull,
    maxHull: outpost.maxHull,
    shield: 0,
    maxShield: 0,
    guardHp: 0,
    guardMaxHp: 0,
    guardUp: false,
    guardDeployed: false,
    lockTargetId: null,
    firing: false,
    heavyReadyAt: 0,
    cracked: false,
    defeatedAt: existing?.hull != null && existing.hull <= 0 ? existing.defeatedAt : null,
    lootPreview: [{ kind: "cargo", id: "coral-ore", qty: OUTPOST_WRECK_ORE }],
    seenAt: now || existing?.seenAt || 0,
    damageMul: 1,
    accuracyMul: 1,
    dodge: 0,
    lockRange: 32,
    nerve: 5,
    temper: 5,
    droneSpeedMul: 1,
    guardPosition: null,
    ewarUp: false,
    ewarPosition: null,
  };
}
