import { currentLevel } from "./skills.js";
import { toGameplayStats, type GameplayStatView } from "./gameplay.js";
import { nerveDamageMul, pilotEffectsFromView, temperAccuracyMul, temperDamageMul } from "./pilot-effects.js";
import { DRONE_ROLES, type BaySlot, type DroneRole, type PlayerState } from "./types.js";
import { EWAR_JAM_RANGE, GUARD_INTERCEPT_RANGE, midDepthY } from "./depth.js";
import { dronePositionOf } from "./drones.js";
import { HOME_ZONE_ID, TICK_MS, distance, zoneById, type Vec3 } from "./world.js";
import { homeRespawnPoint } from "./home.js";
import { isOutpostVulnerable } from "./vulnerability.js";

export const WEAPON_RANGE = 32;
export const STANDARD_VOLLEY = 54;
export const HEAVY_VOLLEY = 980;
export const HEAVY_COOLDOWN_MS = 8000;
export const SHIELD_GATE_CAP = 40;
export const GUARD_MAX_HP = 160;
export const BASE_HULL = 420;
export const BASE_SHIELD = 280;
export const REPAIR_BILL = 320;
export const NPC_HULL = 180;
export const COMBAT_LOG_CAP = 240;

export type CombatLogKind =
  | "lock"
  | "fire"
  | "guard_absorb"
  | "shield_gate"
  | "hit"
  | "drone_screen_broken"
  | "defeat"
  | "loot"
  | "repair"
  | "hatch"
  | "reject";

export interface LootItem {
  kind: "cargo" | "bay" | "drone";
  id: string;
  qty: number;
  fitting?: string;
  role?: DroneRole;
}

export interface CombatLogEntry {
  at: number;
  tick: number;
  kind: CombatLogKind;
  attackerId: string | null;
  targetId: string | null;
  damage: number;
  absorbed: number;
  applied: number;
  guardHp: number | null;
  shield: number | null;
  hull: number | null;
  oneShotPrevented: boolean;
  note: string;
}

export interface Combatant {
  id: string;
  kind: "player" | "npc" | "outpost";
  zoneId: string;
  position: Vec3;
  hull: number;
  maxHull: number;
  shield: number;
  maxShield: number;
  guardHp: number;
  guardMaxHp: number;
  guardUp: boolean;
  guardDeployed: boolean;
  lockTargetId: string | null;
  firing: boolean;
  heavyReadyAt: number;
  cracked: boolean;
  defeatedAt: number | null;
  lootPreview: LootItem[];
  seenAt: number;
  damageMul: number;
  accuracyMul: number;
  dodge: number;
  lockRange: number;
  nerve: number;
  temper: number;
  droneSpeedMul: number;
  guardPosition: Vec3 | null;
  ewarUp: boolean;
  ewarPosition: Vec3 | null;
}

export interface LootWreck {
  id: string;
  zoneId: string;
  position: Vec3;
  ownerId: string;
  items: LootItem[];
  createdAt: number;
  lootedBy: string | null;
}

export interface CrackedShellRecord {
  id: string;
  crackedAt: number;
  repairCost: number;
  restored: boolean;
  loot: LootItem[];
}

export interface PlayerCombatState {
  hull: number;
  maxHull: number;
  shield: number;
  maxShield: number;
  guardHp: number;
  lockTargetId: string | null;
  firing: boolean;
  heavyReadyAt: number;
  lastSeq: number;
  cracked: boolean;
  awaitingChoice: boolean;
  activeShellId: string;
  crackedShells: CrackedShellRecord[];
  lastDefeatLoot: LootItem[];
}

export function maxHullFor(stats: GameplayStatView): number {
  return BASE_HULL + currentLevel(stats.skills, "hull_armor_reinforcement") * 40;
}

export function maxShieldFor(stats: GameplayStatView): number {
  return BASE_SHIELD + currentLevel(stats.skills, "carapace_shield_operation") * 50;
}

export function maxHullOf(player: PlayerState): number {
  return maxHullFor(toGameplayStats(player));
}

export function maxShieldOf(player: PlayerState): number {
  return maxShieldFor(toGameplayStats(player));
}

export function defaultCombatState(player?: PlayerState): PlayerCombatState {
  const maxHull = player ? maxHullOf(player) : BASE_HULL;
  const maxShield = player ? maxShieldOf(player) : BASE_SHIELD;
  return {
    hull: maxHull,
    maxHull,
    shield: maxShield,
    maxShield,
    guardHp: 0,
    lockTargetId: null,
    firing: false,
    heavyReadyAt: 0,
    lastSeq: 0,
    cracked: false,
    awaitingChoice: false,
    activeShellId: "starter-shell",
    crackedShells: [],
    lastDefeatLoot: [],
  };
}

export function droneScreenUp(combatant: Combatant): boolean {
  return combatant.guardUp && combatant.guardHp > 0;
}

export function snapshotLoot(player: PlayerState): LootItem[] {
  const items: LootItem[] = [];
  if (player.coralOre > 0) {
    items.push({ kind: "cargo", id: "coral-ore", qty: round3(player.coralOre) });
  }
  for (const bay of player.bays) {
    if (bay.fitting !== "empty") {
      items.push({ kind: "bay", id: `bay-${bay.index}`, qty: 1, fitting: bay.fitting });
    }
  }
  for (const role of DRONE_ROLES) {
    items.push({ kind: "drone", id: `${player.playerId}:${role}`, qty: 1, role });
  }
  return items;
}

export function lootEquals(a: LootItem[], b: LootItem[]): boolean {
  return JSON.stringify(normalizeLoot(a)) === JSON.stringify(normalizeLoot(b));
}

export function normalizeLoot(items: LootItem[]): LootItem[] {
  return [...items]
    .map((item) => ({
      kind: item.kind,
      id: item.id,
      qty: round3(item.qty),
      ...(item.fitting ? { fitting: item.fitting } : {}),
      ...(item.role ? { role: item.role } : {}),
    }))
    .sort((left, right) => `${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`));
}

export function pvpAllowed(zoneId: string): boolean {
  const security = zoneById(zoneId).security;
  return security === "low" || security === "null";
}

export function npcIdForZone(zoneId: string): string {
  return `npc-${zoneId}-hunter`;
}

export function ensureNpc(world: CombatWorld, zoneId: string): CombatWorld {
  if (!pvpAllowed(zoneId)) return world;
  const id = npcIdForZone(zoneId);
  if (world.combatants[id] && world.combatants[id]!.hull > 0) return world;
  const zone = zoneById(zoneId);
  const hunt = { x: -12, y: midDepthY(zone, -12, 12), z: 12 };
  return {
    ...world,
    combatants: {
      ...world.combatants,
      [id]: {
        id,
        kind: "npc",
        zoneId,
        position: hunt.x === zone.spawn.x ? { ...zone.spawn } : hunt,
        hull: NPC_HULL,
        maxHull: NPC_HULL,
        shield: 40,
        maxShield: 40,
        guardHp: 0,
        guardMaxHp: 0,
        guardUp: false,
        guardDeployed: false,
        lockTargetId: null,
        firing: false,
        heavyReadyAt: 0,
        cracked: false,
        defeatedAt: null,
        lootPreview: [],
        seenAt: 0,
        damageMul: 1,
        accuracyMul: 1,
        dodge: 0,
        lockRange: WEAPON_RANGE,
        nerve: 5,
        temper: 5,
        droneSpeedMul: 1,
        guardPosition: null,
        ewarUp: false,
        ewarPosition: null,
      },
    },
  };
}

export interface CombatWorld {
  combatants: Record<string, Combatant>;
  combatLog: CombatLogEntry[];
  wrecks: LootWreck[];
  lastCombatTickAt: number;
  combatTick: number;
}

export function emptyCombatWorld(now = 0): CombatWorld {
  return { combatants: {}, combatLog: [], wrecks: [], lastCombatTickAt: now, combatTick: 0 };
}

export function upsertPlayerCombatant(world: CombatWorld, player: PlayerState, now = 0): CombatWorld {
  const combat = player.combat ?? defaultCombatState(player);
  const guardLaunched = player.drones.guard.status !== "docked" && !combat.cracked && !combat.awaitingChoice;
  const ewarLaunched = player.drones.ewar.status !== "docked" && !combat.cracked && !combat.awaitingChoice;
  const existing = world.combatants[player.playerId];
  if (existing?.cracked && !combat.cracked && player.zoneId !== HOME_ZONE_ID) {
    return {
      ...world,
      combatants: { ...world.combatants, [player.playerId]: { ...existing, seenAt: now || existing.seenAt } },
    };
  }
  const restored = Boolean(existing && !existing.cracked && !combat.cracked && existing.hull <= 1 && combat.hull > 1);
  const effects = pilotEffectsFromView(toGameplayStats(player));
  const guardMax = Math.round(GUARD_MAX_HP * effects.guardHpMul);
  const next: Combatant = {
    id: player.playerId,
    kind: "player",
    zoneId: player.zoneId,
    position: { ...player.position },
    hull: !existing || restored ? combat.hull : existing.hull,
    maxHull: combat.maxHull,
    shield: !existing || restored ? combat.shield : existing.shield,
    maxShield: combat.maxShield,
    guardHp: !guardLaunched
      ? 0
      : restored || !existing || !existing.guardDeployed
        ? guardMax
        : existing.guardHp,
    guardMaxHp: guardMax,
    guardUp: guardLaunched && (restored || !existing || !existing.guardDeployed ? true : existing.guardHp > 0),
    guardDeployed: guardLaunched,
    lockTargetId: combat.lockTargetId,
    firing: combat.firing,
    heavyReadyAt: combat.heavyReadyAt,
    cracked: combat.cracked,
    defeatedAt: combat.cracked ? (existing?.defeatedAt ?? null) : null,
    lootPreview: combat.cracked ? (existing?.lootPreview ?? []) : snapshotLoot(player),
    seenAt: now || existing?.seenAt || 0,
    damageMul: effects.damageMul * temperDamageMul(effects.temper),
    accuracyMul: effects.accuracyMul * temperAccuracyMul(effects.temper),
    dodge: effects.dodge,
    lockRange: WEAPON_RANGE * effects.lockRangeMul,
    nerve: effects.nerve,
    temper: effects.temper,
    droneSpeedMul: effects.droneSpeedMul,
    guardPosition: guardLaunched ? dronePositionOf(player, "guard") : null,
    ewarUp: ewarLaunched,
    ewarPosition: ewarLaunched ? dronePositionOf(player, "ewar") : null,
  };
  return { ...world, combatants: { ...world.combatants, [player.playerId]: next } };
}

export function restorePlayerCombatant(world: CombatWorld, player: PlayerState, now = 0): CombatWorld {
  const combat = player.combat ?? defaultCombatState(player);
  const synced = upsertPlayerCombatant(world, player, now);
  const current = synced.combatants[player.playerId];
  if (!current) return synced;
  return {
    ...synced,
    combatants: {
      ...synced.combatants,
      [player.playerId]: {
        ...current,
        hull: combat.hull,
        maxHull: combat.maxHull,
        shield: combat.shield,
        maxShield: combat.maxShield,
        cracked: combat.cracked,
      },
    },
  };
}

export function applyCombatCommand(
  world: CombatWorld,
  player: PlayerState,
  action: { type: string; targetId?: string; volley?: "standard" | "heavy"; wreckId?: string; droneId?: string; role?: DroneRole },
  now: number,
): { world: CombatWorld; player: PlayerState } {
  let nextWorld = upsertPlayerCombatant(ensureNpc(world, player.zoneId), player, now);
  let nextPlayer = player;
  const combat = { ...(nextPlayer.combat ?? defaultCombatState(nextPlayer)) };

  if (action.type === "lockTarget") {
    if (combat.awaitingChoice || combat.cracked) throw new Error("Cracked shell cannot lock targets");
    const targetId = action.targetId;
    if (!targetId) throw new Error("targetId required");
    const target = nextWorld.combatants[targetId];
    if (!target || target.hull <= 0) throw new Error("Unknown or forged target id");
    if (target.zoneId !== nextPlayer.zoneId) throw new Error("Target is not in this zone");
    if (target.kind === "player" && !pvpAllowed(nextPlayer.zoneId)) {
      throw new Error("PvP is locked in Highsec");
    }
    if (target.kind === "outpost" && !pvpAllowed(nextPlayer.zoneId)) {
      throw new Error("Outposts can only be attacked in Lowsec or Nullsec");
    }
    if (distance(nextPlayer.position, target.position) > WEAPON_RANGE * pilotEffectsFromView(toGameplayStats(nextPlayer)).lockRangeMul) {
      throw new Error("Target is out of range");
    }
    combat.lockTargetId = targetId;
    nextWorld = pushLog(nextWorld, now, {
      kind: "lock",
      attackerId: nextPlayer.playerId,
      targetId,
      note: `${nextPlayer.playerId} locked ${targetId}`,
    });
  } else if (action.type === "unlockTarget") {
    combat.lockTargetId = null;
    combat.firing = false;
  } else if (action.type === "fire") {
    if (combat.awaitingChoice || combat.cracked) throw new Error("Cracked shell cannot fire");
    if (!combat.lockTargetId) throw new Error("Lock a target before firing");
    const target = nextWorld.combatants[combat.lockTargetId];
    if (!target) throw new Error("Unknown or forged target id");
    if (target.hull <= 0 || target.cracked) {
      combat.firing = false;
      combat.lockTargetId = null;
      nextPlayer = { ...nextPlayer, combat };
      return { world: nextWorld, player: nextPlayer };
    }
    if (target.zoneId !== nextPlayer.zoneId || distance(nextPlayer.position, target.position) > WEAPON_RANGE * pilotEffectsFromView(toGameplayStats(nextPlayer)).lockRangeMul) {
      throw new Error("Target is out of range");
    }
    if (target.kind === "player" && !pvpAllowed(nextPlayer.zoneId)) {
      throw new Error("PvP is locked in Highsec");
    }
    if (target.kind === "outpost" && !pvpAllowed(nextPlayer.zoneId)) {
      throw new Error("Outposts can only be attacked in Lowsec or Nullsec");
    }
    const volley = action.volley ?? "standard";
    if (volley === "heavy" && now < combat.heavyReadyAt) throw new Error("Heavy volley is cooling down");
    combat.firing = true;
    nextPlayer = { ...nextPlayer, combat };
    nextWorld = upsertPlayerCombatant(nextWorld, nextPlayer, now);
    nextWorld = settleDefeats(resolveVolley(nextWorld, nextPlayer.playerId, volley, now), now);
    const refreshed = nextWorld.combatants[nextPlayer.playerId];
    if (refreshed) {
      combat.firing = refreshed.firing;
      combat.heavyReadyAt = refreshed.heavyReadyAt;
      combat.hull = refreshed.hull;
      combat.shield = refreshed.shield;
    }
  } else if (action.type === "stopFire") {
    combat.firing = false;
  } else if (action.type === "lootWreck") {
    const wreckId = action.wreckId ?? action.targetId;
    if (!wreckId) throw new Error("wreckId required");
    const wreck = nextWorld.wrecks.find((entry) => entry.id === wreckId);
    if (!wreck) throw new Error("Unknown or forged wreck id");
    if (wreck.lootedBy) throw new Error("Wreck already looted");
    if (wreck.zoneId !== nextPlayer.zoneId) throw new Error("Wreck is not in this zone");
    if (distance(nextPlayer.position, wreck.position) > WEAPON_RANGE * pilotEffectsFromView(toGameplayStats(nextPlayer)).lockRangeMul) throw new Error("Wreck is out of range");
    const cargo = wreck.items.find((item) => item.kind === "cargo" && item.id === "coral-ore");
    nextPlayer = {
      ...nextPlayer,
      coralOre: round3(nextPlayer.coralOre + (cargo?.qty ?? 0)),
    };
    nextWorld = {
      ...nextWorld,
      wrecks: nextWorld.wrecks.map((entry) => (entry.id === wreckId ? { ...entry, lootedBy: nextPlayer.playerId } : entry)),
    };
    nextWorld = pushLog(nextWorld, now, {
      kind: "loot",
      attackerId: nextPlayer.playerId,
      targetId: wreck.ownerId,
      note: `${nextPlayer.playerId} looted ${wreckId}`,
    });
  } else if (action.type === "commandDrone") {
    const droneId = action.droneId ?? (action.role ? `${nextPlayer.playerId}:${action.role}` : "");
    if (!droneId.startsWith(`${nextPlayer.playerId}:`)) throw new Error("Unowned drone");
    const role = droneId.slice(nextPlayer.playerId.length + 1) as DroneRole;
    if (!DRONE_ROLES.includes(role) || !nextPlayer.drones[role]) throw new Error("Unowned drone");
  }

  nextPlayer = { ...nextPlayer, combat };
  nextWorld = upsertPlayerCombatant(nextWorld, nextPlayer, now);
  return { world: nextWorld, player: syncPlayerFromCombatant(nextPlayer, nextWorld) };
}

export function tickCombatWorld(world: CombatWorld, now: number): CombatWorld {
  let next = world;
  const elapsed = Math.min(180, Math.max(0, Math.floor((now - (world.lastCombatTickAt || now)) / TICK_MS)));
  if (!world.lastCombatTickAt) {
    return { ...world, lastCombatTickAt: now };
  }
  for (let i = 0; i < elapsed; i++) {
    next = applyCombatTick(next, (world.lastCombatTickAt || now) + (i + 1) * TICK_MS);
  }
  if (elapsed === 180) next = { ...next, lastCombatTickAt: now };
  return next;
}

function applyCombatTick(world: CombatWorld, now: number): CombatWorld {
  let next: CombatWorld = { ...world, combatTick: world.combatTick + 1, lastCombatTickAt: now };
  const firing = Object.values(next.combatants).filter((entry) => entry.firing && entry.lockTargetId && entry.hull > 0 && !entry.cracked);
  for (const attacker of firing) {
    next = resolveVolley(next, attacker.id, "standard", now);
  }
  return settleDefeats(next, now);
}

function resolveVolley(world: CombatWorld, attackerId: string, volley: "standard" | "heavy", now: number): CombatWorld {
  const attacker = world.combatants[attackerId];
  if (!attacker || !attacker.lockTargetId) return world;
  const target = world.combatants[attacker.lockTargetId];
  if (!target || target.hull <= 0) {
    return {
      ...world,
      combatants: { ...world.combatants, [attackerId]: { ...attacker, firing: false, lockTargetId: null } },
    };
  }
  const lockRange = attacker.lockRange ?? WEAPON_RANGE;
  if (attacker.zoneId !== target.zoneId || distance(attacker.position, target.position) > lockRange) return world;

  const nerveMul = nerveDamageMul(attacker.nerve ?? 5, attacker.hull, attacker.maxHull);
  const rawBase = volley === "heavy" ? HEAVY_VOLLEY : STANDARD_VOLLEY + (attacker.kind === "player" ? 8 : 0);
  const ewarJammed =
    Boolean(attacker.ewarUp && attacker.ewarPosition) &&
    distance(attacker.ewarPosition ?? attacker.position, target.position) <= EWAR_JAM_RANGE;
  const jamMul = ewarJammed ? 0.72 : 1;
  const raw = Math.round(rawBase * (attacker.damageMul ?? 1) * (attacker.accuracyMul ?? 1) * jamMul * nerveMul * (1 - (target.dodge ?? 0)) * 1000) / 1000;
  let next = pushLog(world, now, {
    kind: "fire",
    attackerId,
    targetId: target.id,
    damage: raw,
    note: `${attackerId} fired a ${volley} volley at ${target.id} for ${raw}`,
  });

  if (target.kind === "outpost") {
    const vulnerable = isOutpostVulnerable(now);
    const applied = vulnerable ? raw : 0;
    const defender = {
      ...target,
      hull: vulnerable ? round3(Math.max(0, target.hull - applied)) : target.hull,
    };
    next = pushLog(next, now, {
      kind: "hit",
      attackerId,
      targetId: defender.id,
      damage: raw,
      applied,
      hull: defender.hull,
      shield: defender.shield,
      note: vulnerable
        ? `${defender.id} outpost hull ${defender.hull}`
        : `${defender.id} is outside the vulnerability window; 0 damage`,
    });
    return {
      ...next,
      combatants: {
        ...next.combatants,
        [attackerId]: {
          ...attacker,
          heavyReadyAt: volley === "heavy" ? now + HEAVY_COOLDOWN_MS : attacker.heavyReadyAt,
        },
        [defender.id]: defender,
      },
    };
  }

  let remaining = raw;
  let defender = { ...target };
  const guardInRange =
    Boolean(defender.guardPosition) &&
    distance(defender.guardPosition ?? defender.position, defender.position) <= GUARD_INTERCEPT_RANGE;
  const screenWasUp = defender.kind === "player" && droneScreenUp(defender) && guardInRange;
  if (screenWasUp) {
    const absorbed = Math.min(defender.guardHp, remaining);
    defender.guardHp = round3(defender.guardHp - absorbed);
    remaining = round3(remaining - absorbed);
    next = pushLog(next, now, {
      kind: "guard_absorb",
      attackerId,
      targetId: defender.id,
      damage: raw,
      absorbed,
      applied: 0,
      guardHp: defender.guardHp,
      note: `Guard / Tank drone absorbed ${absorbed} carrier-targeted damage`,
    });
    if (defender.guardHp <= 0) {
      defender.guardUp = false;
      next = pushLog(next, now, {
        kind: "drone_screen_broken",
        attackerId,
        targetId: defender.id,
        note: `Drone screen broken on ${defender.id}`,
      });
    }
  }

  const wouldBe = remaining;
  const lethal = defender.hull + defender.shield <= wouldBe;
  if (screenWasUp && remaining > SHIELD_GATE_CAP) {
    remaining = SHIELD_GATE_CAP;
    next = pushLog(next, now, {
      kind: "shield_gate",
      attackerId,
      targetId: defender.id,
      damage: wouldBe,
      applied: remaining,
      hull: defender.hull,
      shield: defender.shield,
      oneShotPrevented: lethal,
      note: `Carapace Shield damage-gate capped ${wouldBe} to ${remaining}${lethal ? " and blocked a one-shot" : ""}`,
    });
  }

  let applied = remaining;
  if (defender.shield > 0) {
    const shieldHit = Math.min(defender.shield, applied);
    defender.shield = round3(defender.shield - shieldHit);
    applied = round3(applied - shieldHit);
  }
  if (applied > 0) defender.hull = round3(Math.max(0, defender.hull - applied));

  next = pushLog(next, now, {
    kind: "hit",
    attackerId,
    targetId: defender.id,
    damage: raw,
    applied: remaining,
    hull: defender.hull,
    shield: defender.shield,
    guardHp: defender.guardHp,
    note: `${defender.id} hull ${defender.hull} shield ${defender.shield}`,
  });

  const attackerNext = {
    ...attacker,
    heavyReadyAt: volley === "heavy" ? now + HEAVY_COOLDOWN_MS : attacker.heavyReadyAt,
  };
  next = {
    ...next,
    combatants: {
      ...next.combatants,
      [attackerId]: attackerNext,
      [defender.id]: defender,
    },
  };
  return next;
}

export function collectDefeats(world: CombatWorld): Combatant[] {
  return Object.values(world.combatants).filter((entry) => entry.kind === "player" && entry.hull <= 0 && !entry.cracked);
}

export function settleDefeats(world: CombatWorld, now: number): CombatWorld {
  let next = world;
  for (const combatant of Object.values(next.combatants)) {
    if (combatant.hull > 0) continue;
    if (combatant.kind === "outpost") continue;
    if (combatant.kind === "npc") {
      if (next.wrecks.some((wreck) => wreck.ownerId === combatant.id && !wreck.lootedBy)) continue;
      const wreck: LootWreck = {
        id: `wreck-${combatant.id}-${now}`,
        zoneId: combatant.zoneId,
        position: { ...combatant.position },
        ownerId: combatant.id,
        items: [{ kind: "cargo", id: "coral-ore", qty: 6 }],
        createdAt: now,
        lootedBy: null,
      };
      next = { ...next, wrecks: [...next.wrecks, wreck] };
      continue;
    }
    if (combatant.cracked) continue;
    const loot = combatant.lootPreview?.length ? combatant.lootPreview : [];
    const wreck: LootWreck = {
      id: `wreck-${combatant.id}-${now}`,
      zoneId: combatant.zoneId,
      position: { ...combatant.position },
      ownerId: combatant.id,
      items: loot,
      createdAt: now,
      lootedBy: null,
    };
    const respawn = homeRespawnPoint();
    next = pushLog(
      {
        ...next,
        wrecks: [...next.wrecks, wreck],
        combatants: {
          ...next.combatants,
          [combatant.id]: {
            ...combatant,
            hull: 1,
            shield: 0,
            guardHp: 0,
            guardUp: false,
            guardDeployed: false,
            cracked: true,
            firing: false,
            lockTargetId: null,
            defeatedAt: now,
            zoneId: HOME_ZONE_ID,
            position: { ...respawn.position },
          },
        },
      },
      now,
      {
        kind: "defeat",
        attackerId: null,
        targetId: combatant.id,
        note: `${combatant.id} cracked shell; full loot dropped to ${wreck.id}`,
      },
    );
  }
  return next;
}

export function applyPendingDefeat(player: PlayerState, world: CombatWorld, now: number): PlayerState {
  const combatant = world.combatants[player.playerId];
  const combat = player.combat ?? defaultCombatState(player);
  if (combat.cracked || !combatant?.cracked || !combatant.defeatedAt) return player;
  const wreck = [...world.wrecks].reverse().find((entry) => entry.ownerId === player.playerId);
  const loot = wreck?.items ?? combatant.lootPreview ?? snapshotLoot(player);
  return applyDefeatToPlayer(player, loot, combatant.defeatedAt || now);
}

export function markDefeated(world: CombatWorld, player: PlayerState, now: number): { world: CombatWorld; player: PlayerState; wreck: LootWreck } {
  const settled = settleDefeats(upsertPlayerCombatant(world, player, now), now);
  const wreck = [...settled.wrecks].reverse().find((entry) => entry.ownerId === player.playerId)!;
  return { world: settled, player: applyPendingDefeat(player, settled, now), wreck };
}

function applyDefeatToPlayer(player: PlayerState, loot: LootItem[], now: number): PlayerState {
  const combat = player.combat ?? defaultCombatState(player);
  const cracked: CrackedShellRecord = {
    id: combat.activeShellId,
    crackedAt: now,
    repairCost: REPAIR_BILL,
    restored: false,
    loot,
  };
  const respawn = homeRespawnPoint();
  const drones = { ...player.drones };
  for (const role of DRONE_ROLES) {
    drones[role] = { ...drones[role], status: "docked" };
  }
  return {
    ...player,
    coralOre: 0,
    bays: player.bays.map((bay) => ({ ...bay, fitting: "empty" as const })),
    drones,
    zoneId: HOME_ZONE_ID,
    position: { ...respawn.position },
    nav: { mode: "idle", targetId: null, target: null, range: 0, orbitSign: 1, jumpToZoneId: null, jumpArriveAt: null, jumpGate: null },
    docked: true,
    dockedAt: `${respawn.beachId}-dock`,
    mining: { ...player.mining, active: false },
    combat: {
      ...combat,
      hull: 1,
      shield: 0,
      guardHp: 0,
      lockTargetId: null,
      firing: false,
      cracked: true,
      awaitingChoice: true,
      crackedShells: [...combat.crackedShells.filter((shell) => shell.id !== cracked.id), cracked],
      lastDefeatLoot: loot,
    },
    updatedAt: now,
  };
}

export function repairCrackedShell(player: PlayerState, now: number): PlayerState {
  const combat = player.combat ?? defaultCombatState(player);
  if (!combat.cracked && !combat.awaitingChoice) throw new Error("No cracked shell to repair");
  if (player.zoneId !== HOME_ZONE_ID) throw new Error("Repair the cracked shell on the Home Reef nesting beach");
  if (player.credits < REPAIR_BILL) throw new Error("Not enough credits for the repair bill");
  const maxHull = maxHullOf(player);
  const maxShield = maxShieldOf(player);
  return {
    ...player,
    credits: player.credits - REPAIR_BILL,
    bays: defaultFittedBays(),
    drones: restoreDockedDrones(player),
    docked: true,
    dockedAt: player.dockedAt ?? "nesting-beach-dock",
    combat: {
      ...combat,
      hull: maxHull,
      maxHull,
      shield: maxShield,
      maxShield,
      cracked: false,
      awaitingChoice: false,
      crackedShells: combat.crackedShells.map((shell) =>
        shell.id === combat.activeShellId ? { ...shell, restored: true } : shell,
      ),
    },
    updatedAt: now,
  };
}

export function hatchBackupShell(player: PlayerState, now: number): PlayerState {
  const combat = player.combat ?? defaultCombatState(player);
  if (!combat.awaitingChoice && !combat.cracked) throw new Error("Hatch a backup shell after a cracked-shell defeat");
  if (player.zoneId !== HOME_ZONE_ID) throw new Error("Backup eggs are buried on the Home Reef nesting beach");
  const egg = player.eggSlots.find((slot) => slot.buried);
  if (!egg) throw new Error("No buried backup-shell egg left");
  const maxHull = maxHullOf(player);
  const maxShield = maxShieldOf(player);
  return {
    ...player,
    eggSlots: player.eggSlots.map((slot) => (slot.index === egg.index ? { ...slot, buried: false } : slot)),
    bays: defaultFittedBays(),
    drones: restoreDockedDrones(player),
    docked: false,
    dockedAt: null,
    position: { ...zoneById(HOME_ZONE_ID).beach!.runwayStart },
    combat: {
      ...combat,
      hull: maxHull,
      maxHull,
      shield: maxShield,
      maxShield,
      cracked: false,
      awaitingChoice: false,
      activeShellId: egg.shellId ?? `backup-shell-${egg.index + 1}`,
    },
    updatedAt: now,
  };
}

export function syncPlayerFromCombatant(player: PlayerState, world: CombatWorld): PlayerState {
  const combatant = world.combatants[player.playerId];
  if (!combatant) return player;
  const combat = player.combat ?? defaultCombatState(player);
  return {
    ...player,
    combat: {
      ...combat,
      hull: combatant.hull,
      shield: combatant.shield,
      guardHp: combatant.guardHp,
      lockTargetId: combatant.lockTargetId,
      firing: combatant.firing,
      heavyReadyAt: combatant.heavyReadyAt,
      cracked: combatant.cracked || combat.cracked,
    },
  };
}

export function nearbyCombatants(world: CombatWorld, player: PlayerState, now = 0): Combatant[] {
  return Object.values(world.combatants)
    .filter((entry) => {
      if (entry.zoneId !== player.zoneId || entry.id === player.playerId || entry.hull <= 0) return false;
      if (entry.kind === "npc" || entry.kind === "outpost") return true;
      if (!now || !entry.seenAt) return true;
      return now - entry.seenAt <= 120_000;
    })
    .sort((a, b) => distance(a.position, player.position) - distance(b.position, player.position));
}

function defaultFittedBays(): BaySlot[] {
  return [0, 1, 2, 3].map((index) => ({ index, fitting: "drone" as const }));
}

function restoreDockedDrones(player: PlayerState): PlayerState["drones"] {
  const drones = { ...player.drones };
  for (const role of DRONE_ROLES) {
    drones[role] = { ...drones[role], status: "docked" };
  }
  return drones;
}

function pushLog(
  world: CombatWorld,
  now: number,
  partial: Partial<CombatLogEntry> & { kind: CombatLogKind; note: string },
): CombatWorld {
  const entry: CombatLogEntry = {
    at: now,
    tick: world.combatTick,
    kind: partial.kind,
    attackerId: partial.attackerId ?? null,
    targetId: partial.targetId ?? null,
    damage: partial.damage ?? 0,
    absorbed: partial.absorbed ?? 0,
    applied: partial.applied ?? 0,
    guardHp: partial.guardHp ?? null,
    shield: partial.shield ?? null,
    hull: partial.hull ?? null,
    oneShotPrevented: partial.oneShotPrevented ?? false,
    note: partial.note,
  };
  return { ...world, combatLog: [...world.combatLog, entry].slice(-COMBAT_LOG_CAP) };
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
