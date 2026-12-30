import { activeDroneCount, droneBayCount, droneWingCap, defaultBays, deriveStats, fitBay } from "./bays.js";
import { toGameplayStats } from "./gameplay.js";
import {
  applyCosmeticSkin,
  clearCosmeticSlot,
  emptyCosmetics,
  isSkinSlot,
  normalizeCosmetics,
  parseCosmeticSkinPayload,
} from "./cosmetics.js";
import {
  MANUAL_PRICE,
  ORE_SELL_PRICE,
  STARTING_CREDITS,
  STARTING_ORE,
  TREE_LABELS,
} from "./constants.js";
import { migrateHatchery } from "./genome.js";
import { breedOffspring, starterHatchery } from "./hatchery.js";
import { pilotEffectsFor } from "./pilot-effects.js";
import { applyMining, emptyMining, miningRate, startMining, stopMining } from "./mining.js";
import { randomSeed } from "./rng.js";
import {
  activeTraining,
  advanceSkillQueue,
  currentLevel,
  emptySkillState,
  enqueueSkill,
  injectManual,
  manualName,
  cancelQueueIndex,
} from "./skills.js";
import type {
  DroneRole,
  GameAction,
  PlayerSnapshot,
  PlayerState,
  SkillTreeId,
  SunkenManual,
} from "./types.js";
import { DEPTH_VERSION, migratePosition } from "./depth.js";
import { launchDronePosition, normalizeDrone, tickDrones } from "./drones.js";
import { defaultDroneGlow, resolveDroneGlow } from "./glow.js";
import { DRONE_ROLES, SKILL_TREES } from "./types.js";
import {
  CURRENTS,
  CURRENT_GATE_RANGE,
  DOCK_RANGE,
  HOME_ZONE_ID,
  TICK_MS,
  clampToZone,
  currentDestination,
  currentGate,
  distance,
  findCurrent,
  landmarkById,
  travelTicks,
  zoneById,
  zoneMap,
} from "./world.js";
import {
  DEFAULT_ORBIT_RANGE,
  DEFAULT_SLIPSTREAM_RANGE,
  applyNavTick,
  elapsedTicks,
  idleNav,
  slipstreamSpeed,
} from "./navigation.js";
import {
  anomalyById,
  defaultOverview,
  overviewWithDiscoveries,
  sweepAnomalies,
  type Bookmark,
} from "./exploration.js";
import { defaultEggSlots } from "./home.js";
import { resolveWarden, scheduleAggression } from "./security.js";
import {
  createGuild,
  emptyWorldSocial,
  guildForPlayer,
  inviteToGuild,
  joinGuild,
  leaveGuild,
  normalizeWorld,
  postGuildChat,
  type WorldSocialState,
} from "./guild.js";
import {
  applyOutpostDamage,
  deployOutpost,
  dockAtOutpost,
  harvestBonusFor,
  nearbyOutpost,
  rearmAtOutpost,
  repairAtOutpost,
  upsertOutpostCombatants,
  vulnerabilityWindow,
} from "./outpost.js";
import {
  applyCombatCommand,
  applyPendingDefeat,
  defaultCombatState,
  hatchBackupShell,
  nearbyCombatants,
  repairCrackedShell,
  restorePlayerCombatant,
  settleDefeats,
  syncPlayerFromCombatant,
  tickCombatWorld,
  upsertPlayerCombatant,
} from "./combat.js";

export function createPlayer(playerId: string, now: number): PlayerState {
  const home = zoneById(HOME_ZONE_ID);
  const drones = {} as PlayerState["drones"];
  for (const role of DRONE_ROLES) {
    drones[role] = {
      role,
      status: "docked",
      assignedPilotId: null,
      glow: defaultDroneGlow(role),
      position: { ...home.spawn },
    };
  }
  return {
    playerId,
    createdAt: now,
    updatedAt: now,
    credits: STARTING_CREDITS,
    coralOre: STARTING_ORE,
    starterClaimed: false,
    hatchery: starterHatchery(),
    skills: emptySkillState(),
    bays: defaultBays(),
    drones,
    mining: emptyMining(now),
    position: { ...home.spawn },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    depthVersion: DEPTH_VERSION,
    zoneId: HOME_ZONE_ID,
    nav: idleNav(),
    lastNavTickAt: now,
    discoveredAnomalyIds: [],
    personalBookmarks: [],
    guildId: null,
    docked: false,
    dockedAt: null,
    eggSlots: defaultEggSlots(),
    aggression: null,
    lastFastTravelHome: null,
    combat: defaultCombatState(),
    cosmetics: emptyCosmetics(),
  };
}

export function normalizePlayer(state: PlayerState, now: number): PlayerState {
  const base = createPlayer(state.playerId, state.createdAt || now);
  const zoneId = state.zoneId ?? HOME_ZONE_ID;
  const zone = zoneById(zoneId);
  const position = migratePosition(zone, state.position, base.position);
  const drones = { ...base.drones, ...state.drones };
  for (const role of DRONE_ROLES) {
    drones[role] = normalizeDrone(drones[role] ?? base.drones[role], position, zoneId);
  }
  return {
    ...base,
    ...state,
    position,
    velocity: state.velocity ?? { x: 0, y: 0, z: 0 },
    yaw: Number.isFinite(state.yaw) ? state.yaw : 0,
    pitch: Number.isFinite(state.pitch) ? state.pitch : 0,
    depthVersion: DEPTH_VERSION,
    zoneId,
    drones,
    nav: state.nav ?? idleNav(),
    lastNavTickAt: state.lastNavTickAt ?? now,
    discoveredAnomalyIds: state.discoveredAnomalyIds ?? [],
    personalBookmarks: (state.personalBookmarks ?? []).map((bookmark) => ({
      ...bookmark,
      position: migratePosition(zoneById(bookmark.zoneId || zoneId), bookmark.position, position),
    })),
    guildId: state.guildId ?? null,
    docked: state.docked ?? false,
    dockedAt: state.dockedAt ?? null,
    eggSlots: state.eggSlots ?? defaultEggSlots(),
    aggression: state.aggression ?? null,
    lastFastTravelHome: state.lastFastTravelHome
      ? migratePosition(zoneById(HOME_ZONE_ID), state.lastFastTravelHome, base.position)
      : null,
    combat: state.combat ?? defaultCombatState(state),
    cosmetics: normalizeCosmetics(state.cosmetics),
    hatchery: migrateHatchery(state.hatchery ?? base.hatchery),
  };
}

export function tickPlayer(state: PlayerState, now: number, world: WorldSocialState = emptyWorldSocial()): {
  player: PlayerState;
  world: WorldSocialState;
} {
  let next = normalizePlayer(state, now);
  const previousUpdatedAt = next.updatedAt;
  let socialPreview = normalizeWorld(world);
  next = applyMining(next, now, harvestBonusFor(next, socialPreview));
  const drones = { ...next.drones };
  for (const role of DRONE_ROLES) {
    drones[role] = { ...drones[role], glow: resolveDroneGlow(drones[role].glow) };
  }
  next = tickDrones({ ...next, drones, skills: advanceSkillQueue(next.skills, now), updatedAt: now }, now);

  const ticks = Math.min(180, elapsedTicks(next.lastNavTickAt, now));
  let social = normalizeWorld(world);
  for (let i = 0; i < ticks; i++) {
    const stepped = applyOneTick(next, social, next.lastNavTickAt + TICK_MS);
    next = stepped.player;
    social = stepped.world;
  }
  if (ticks === 180) next = { ...next, lastNavTickAt: now };
  social = mergeCombat(social, upsertPlayerCombatant(social, next, now));
  social = { ...social, ...upsertOutpostCombatants({ ...social, outposts: social.outposts }, now) };
  social = mergeCombat(social, tickCombatWorld(social, now));
  social = mergeCombat(social, settleDefeats(social, now));
  social = applyOutpostDamage(social, now);
  next = applyPendingDefeat(next, social, now);
  next = syncPlayerFromCombatant(next, social);
  next = applyPilotRepair(next, now, previousUpdatedAt);
  social = mergeCombat(social, upsertPlayerCombatant(social, next, now));
  social = { ...social, ...upsertOutpostCombatants({ ...social, outposts: social.outposts }, now) };
  if (next.docked && next.dockedAt?.startsWith("outpost-") && !social.outposts.some((entry) => entry.id === next.dockedAt)) {
    next = { ...next, docked: false, dockedAt: null };
  }
  return { player: next, world: social };
}

function applyPilotRepair(player: PlayerState, now: number, previousUpdatedAt: number): PlayerState {
  const combat = player.combat;
  if (!combat || combat.cracked || combat.awaitingChoice) return player;
  if (combat.hull >= combat.maxHull && combat.shield >= combat.maxShield) return player;
  const elapsedSec = Math.max(0, (now - (previousUpdatedAt || now)) / 1000);
  if (elapsedSec <= 0) return player;
  const rate = pilotEffectsFor(player).repairHpPerSec;
  const hull = Math.min(combat.maxHull, Math.round((combat.hull + rate * elapsedSec) * 1000) / 1000);
  const shield = Math.min(combat.maxShield, Math.round((combat.shield + rate * elapsedSec * 0.5) * 1000) / 1000);
  return { ...player, combat: { ...combat, hull, shield } };
}

function mergeCombat(world: WorldSocialState, combat: WorldSocialState | import("./combat.js").CombatWorld): WorldSocialState {
  return {
    ...world,
    combatants: combat.combatants,
    combatLog: combat.combatLog,
    wrecks: combat.wrecks,
    lastCombatTickAt: combat.lastCombatTickAt,
    combatTick: combat.combatTick,
  };
}

function applyOneTick(state: PlayerState, world: WorldSocialState, now: number): { player: PlayerState; world: WorldSocialState } {
  let next = { ...state, lastNavTickAt: now };
  let social = world;
  if (next.nav.mode === "jumping" && next.nav.jumpArriveAt != null && now >= next.nav.jumpArriveAt) {
    const destZone = next.nav.jumpToZoneId ?? next.zoneId;
    const gate = next.nav.jumpGate ?? next.position;
    next = {
      ...next,
      zoneId: destZone,
      position: { ...gate },
      nav: idleNav(),
      docked: false,
      dockedAt: null,
    };
  } else if (next.nav.mode !== "idle" && next.nav.mode !== "jumping") {
    const speed = deriveStats(toGameplayStats(next), miningRate(toGameplayStats(next))).speed;
    const moved = applyNavTick(next.position, next.nav, speed);
    const zone = zoneById(next.zoneId);
    const position = clampToZone(zone, moved.position, next.position);
    next = {
      ...next,
      position,
      velocity: {
        x: position.x - next.position.x,
        y: position.y - next.position.y,
        z: position.z - next.position.z,
      },
      yaw: Math.atan2(position.x - next.position.x, position.z - next.position.z),
      pitch: Math.atan2(position.y - next.position.y, Math.hypot(position.x - next.position.x, position.z - next.position.z) || 1e-6),
      nav: moved.nav,
    };
  }
  next = tickDrones(next, now);
  const warden = resolveWarden(next.aggression, now, next.playerId);
  next = { ...next, aggression: warden.aggression };
  if (warden.event) social = { ...social, wardenLog: [...social.wardenLog, warden.event] };
  return { player: next, world: social };
}

export function snapshotPlayer(
  state: PlayerState,
  now: number,
  world: WorldSocialState = emptyWorldSocial(),
): PlayerSnapshot {
  const ticked = tickPlayer(state, now, world);
  const player = ticked.player;
  const social = ticked.world;
  const zone = zoneById(player.zoneId);
  const guild = player.guildId ? social.guilds.find((entry) => entry.id === player.guildId) : guildForPlayer(social, player.playerId);
  const guildBookmarks = guild
    ? social.guildBookmarks.filter((bookmark) => bookmark.guildId === guild.id)
    : [];
  const bookmarks = [...player.personalBookmarks, ...guildBookmarks];
  const harvestBonus = harvestBonusFor(player, social);
  return {
    ...player,
    guildId: guild?.id ?? player.guildId,
    serverNow: now,
    derived: deriveStats(toGameplayStats(player), miningRate(toGameplayStats(player), harvestBonus)),
    training: activeTraining(player.skills, now),
    zone: {
      id: zone.id,
      name: zone.name,
      band: zone.band,
      security: zone.security,
      shoreDistance: zone.shoreDistance,
      depth: zone.depth,
      beach: zone.beach
        ? {
            id: zone.beach.id,
            name: zone.beach.name,
            lightColor: zone.beach.lightColor,
            runwayColor: zone.beach.runwayColor,
          }
        : null,
    },
    guildBookmarks,
    combatLog: social.combatLog ?? [],
    nearby: nearbyCombatants(social, player, now),
    wrecks: (social.wrecks ?? []).filter((wreck) => wreck.zoneId === player.zoneId && !wreck.lootedBy),
    guild: guild ?? null,
    outposts: social.outposts ?? [],
    vulnerability: vulnerabilityWindow(now),
    harvestBonus,
    pilotEffects: pilotEffectsFor(player),
    overview: [
      ...overviewWithDiscoveries(player.zoneId, player.discoveredAnomalyIds, bookmarks),
      ...(social.outposts ?? [])
        .filter((outpost) => outpost.zoneId === player.zoneId)
        .map((outpost) => ({
          id: outpost.id,
          kind: "guild_outpost",
          name: outpost.name,
          position: outpost.position,
          source: "landmark" as const,
        })),
      ...nearbyCombatants(social, player, now)
        .filter((entry) => entry.kind !== "outpost")
        .map((entry) => ({
        id: entry.id,
        kind: entry.kind === "npc" ? "hunter" : "carrier",
        name: entry.kind === "npc" ? "Twilight Hunter" : `Carrier ${entry.id}`,
        position: entry.position,
        source: "landmark" as const,
      })),
      ...(social.wrecks ?? [])
        .filter((wreck) => wreck.zoneId === player.zoneId && !wreck.lootedBy)
        .map((wreck) => ({
          id: wreck.id,
          kind: "loot_wreck",
          name: "Cracked-shell loot wreck",
          position: wreck.position,
          source: "landmark" as const,
        })),
    ],
  };
}

function nextManualId(state: PlayerState): string {
  return `manual-${state.skills.manuals.length + 1}-${state.updatedAt}`;
}

function grantManual(state: PlayerState, treeId: SkillTreeId, source: SunkenManual["source"]): PlayerState {
  const manual: SunkenManual = {
    id: nextManualId(state),
    treeId,
    name: manualName(treeId),
    source,
    injected: false,
  };
  return {
    ...state,
    skills: { ...state.skills, manuals: [...state.skills.manuals, manual] },
  };
}

export function applyAction(state: PlayerState, action: GameAction, now: number): PlayerState {
  return applyWorldAction(state, emptyWorldSocial(), action, now).player;
}

export function applyWorldAction(
  state: PlayerState,
  world: WorldSocialState,
  action: GameAction,
  now: number,
): { player: PlayerState; world: WorldSocialState } {
  const ticked = tickPlayer(state, now, world);
  let next = ticked.player;
  let social = ticked.world;
  if (action.seq != null) {
    next = { ...next, combat: { ...next.combat, lastSeq: action.seq } };
  }

  switch (action.type) {
    case "claimStarter": {
      if (next.starterClaimed) throw new Error("Starter salvage already claimed");
      next = { ...next, starterClaimed: true, credits: next.credits + 200 };
      for (const treeId of SKILL_TREES) {
        next = grantManual(next, treeId, "starter");
      }
      return { player: next, world: social };
    }
    case "buyManual": {
      const treeId = action.treeId;
      if (!treeId || !SKILL_TREES.includes(treeId)) throw new Error("Unknown skill tree");
      if (next.credits < MANUAL_PRICE) throw new Error("Not enough credits");
      next = { ...next, credits: next.credits - MANUAL_PRICE };
      return { player: grantManual(next, treeId, "purchase"), world: social };
    }
    case "injectManual": {
      if (!action.manualId) throw new Error("manualId required");
      return { player: { ...next, skills: injectManual(next.skills, action.manualId) }, world: social };
    }
    case "queueSkill": {
      if (!action.skillId || !action.targetLevel) throw new Error("skillId and targetLevel required");
      return { player: { ...next, skills: enqueueSkill(next.skills, action.skillId, action.targetLevel, now) }, world: social };
    }
    case "cancelQueue": {
      if (action.queueIndex == null) throw new Error("queueIndex required");
      return { player: { ...next, skills: cancelQueueIndex(next.skills, action.queueIndex, now) }, world: social };
    }
    case "breed": {
      if (!action.parentA || !action.parentB) throw new Error("Two parents required");
      const seed = action.seed ?? randomSeed();
      const bred = breedOffspring(next.hatchery, action.parentA, action.parentB, seed);
      return { player: { ...next, hatchery: bred.hatchery }, world: social };
    }
    case "fitBay": {
      if (action.bayIndex == null || !action.fitting) throw new Error("bayIndex and fitting required");
      return { player: fitBay(next, action.bayIndex, action.fitting), world: social };
    }
    case "launchDrone": {
      const role = action.role;
      if (!role) throw new Error("role required");
      if (droneBayCount(next.bays) < 1) throw new Error("Fit at least one Drone Launch Bay");
      const drone = next.drones[role];
      if (drone.status !== "docked") throw new Error("Drone already launched");
      const cap = droneWingCap(currentLevel(next.skills, "drone_operation"));
      if (activeDroneCount(next) >= cap) throw new Error(`Active drone wing is full (${cap})`);
      next = {
        ...next,
        drones: {
          ...next.drones,
          [role]: {
            ...drone,
            status: role === "miner" ? "patrol" : "orbit",
            position: launchDronePosition(next.position, role),
          },
        },
      };
      social = mergeCombat(social, upsertPlayerCombatant(social, next, now));
      return { player: next, world: social };
    }
    case "recallDrone": {
      const role = action.role;
      if (!role) throw new Error("role required");
      const drone = next.drones[role];
      if (drone.status === "docked") throw new Error("Drone already docked");
      let recalled = {
        ...next,
        drones: { ...next.drones, [role]: { ...drone, status: "docked" as const } },
      };
      if (role === "miner") recalled = stopMining(recalled, now);
      recalled.drones[role] = { ...recalled.drones[role], status: "docked" };
      social = mergeCombat(social, upsertPlayerCombatant(social, recalled, now));
      return { player: recalled, world: social };
    }
    case "assignMiner": {
      return { player: startMining(next, now), world: social };
    }
    case "stopMining": {
      return { player: stopMining(next, now), world: social };
    }
    case "sellOre": {
      const amount = Math.max(0, Math.min(next.coralOre, action.amount ?? next.coralOre));
      if (amount <= 0) throw new Error("No coral ore to sell");
      return {
        player: {
          ...next,
          coralOre: Math.round((next.coralOre - amount) * 1000) / 1000,
          credits: next.credits + Math.floor(amount * ORE_SELL_PRICE),
        },
        world: social,
      };
    }
    case "setPosition": {
      if (!action.position) throw new Error("position required");
      if (next.nav.mode === "jumping") {
        return { player: next, world: social };
      }
      const zone = zoneById(next.zoneId);
      const position = clampToZone(zone, action.position, next.position);
      return {
        player: {
          ...next,
          position,
          velocity: {
            x: position.x - next.position.x,
            y: position.y - next.position.y,
            z: position.z - next.position.z,
          },
          yaw: Math.atan2(position.x - next.position.x, position.z - next.position.z),
          pitch: Math.atan2(
            position.y - next.position.y,
            Math.hypot(position.x - next.position.x, position.z - next.position.z) || 1e-6,
          ),
          nav: next.nav.mode === "idle" ? idleNav() : next.nav,
        },
        world: social,
      };
    }
    case "approach":
    case "orbit":
    case "slipstream": {
      const target = resolveTarget(next, social, action.targetId ?? action.landmarkId ?? action.anomalyId);
      const range =
        action.range ??
        (action.type === "orbit" ? DEFAULT_ORBIT_RANGE : action.type === "slipstream" ? DEFAULT_SLIPSTREAM_RANGE : 0);
      return {
        player: {
          ...next,
          docked: false,
          dockedAt: null,
          lastNavTickAt: now,
          nav: {
            mode: action.type === "slipstream" ? "slipstream" : action.type,
            targetId: target.id,
            target: target.position,
            range,
            orbitSign: 1,
            jumpToZoneId: null,
            jumpArriveAt: null,
            jumpGate: null,
          },
        },
        world: social,
      };
    }
    case "stopNav": {
      return { player: { ...next, nav: idleNav() }, world: social };
    }
    case "jumpCurrent": {
      const destId = action.toZoneId;
      const currentDef = action.currentId
        ? findCurrentById(next.zoneId, action.currentId)
        : destId
          ? findCurrent(next.zoneId, destId)
          : undefined;
      if (!currentDef) throw new Error("No ocean current to that zone");
      const gate = currentGate(currentDef, next.zoneId);
      if (distance(next.position, gate) > CURRENT_GATE_RANGE) {
        throw new Error("Move to the current jump spot first");
      }
      const dest = currentDestination(currentDef, next.zoneId);
      const speed = deriveStats(toGameplayStats(next), miningRate(toGameplayStats(next))).speed;
      const ticks = travelTicks(currentDef.length, speed);
      return {
        player: {
          ...next,
          lastNavTickAt: now,
          nav: {
            mode: "jumping",
            targetId: currentDef.id,
            target: dest.gate,
            range: 0,
            orbitSign: 1,
            jumpToZoneId: dest.zoneId,
            jumpArriveAt: now + ticks * TICK_MS,
            jumpGate: dest.gate,
          },
        },
        world: social,
      };
    }
    case "sweep": {
      const launched = next.drones.scanner.status !== "docked";
      const revealed = sweepAnomalies(next.zoneId, launched, pilotEffectsFor(next).scanRange, next.position);
      const discovered = Array.from(new Set([...next.discoveredAnomalyIds, ...revealed]));
      let granted = { ...next, discoveredAnomalyIds: discovered };
      for (const anomalyId of revealed) {
        const anomaly = anomalyById(anomalyId);
        if (anomaly?.dropsManual && !next.discoveredAnomalyIds.includes(anomalyId)) {
          granted = grantManual(granted, "scanning_ewar", "salvage");
        }
      }
      return { player: granted, world: social };
    }
    case "saveBookmark": {
      const scope = action.bookmarkScope ?? "personal";
      const target = resolveBookmarkTarget(next, action);
      const bookmark: Bookmark = {
        id: `bm-${next.playerId}-${now}-${next.personalBookmarks.length + social.guildBookmarks.length + 1}`,
        name: action.bookmarkName ?? target.name,
        zoneId: next.zoneId,
        position: target.position,
        anomalyId: target.anomalyId,
        ownerId: next.playerId,
        guildId: null,
        scope,
        createdAt: now,
      };
      if (scope === "guild") {
        const guild = next.guildId
          ? social.guilds.find((entry) => entry.id === next.guildId)
          : guildForPlayer(social, next.playerId);
        if (!guild) throw new Error("Join a guild before sharing a guild bookmark");
        bookmark.guildId = guild.id;
        return {
          player: { ...next, guildId: guild.id },
          world: { ...social, guildBookmarks: [...social.guildBookmarks, bookmark] },
        };
      }
      return {
        player: { ...next, personalBookmarks: [...next.personalBookmarks, bookmark] },
        world: social,
      };
    }
    case "createGuild": {
      const guildId = action.guildId ?? `guild-${next.playerId}`;
      social = createGuild(social, guildId, action.guildName ?? "Reef Compact", next.playerId, now);
      return { player: { ...next, guildId }, world: social };
    }
    case "joinGuild": {
      if (!action.guildId) throw new Error("guildId required");
      social = joinGuild(social, action.guildId, next.playerId);
      return { player: { ...next, guildId: action.guildId }, world: social };
    }
    case "inviteGuild": {
      const guild = guildForPlayer(social, next.playerId);
      if (!guild) throw new Error("Join a guild before inviting");
      if (!action.inviteeId && !action.targetId) throw new Error("inviteeId required");
      social = inviteToGuild(social, guild.id, next.playerId, action.inviteeId ?? action.targetId ?? "");
      return { player: next, world: social };
    }
    case "leaveGuild": {
      social = leaveGuild(social, next.playerId);
      if (next.dockedAt?.startsWith("outpost-")) {
        next = { ...next, docked: false, dockedAt: null };
      }
      return { player: { ...next, guildId: null }, world: social };
    }
    case "guildChat": {
      social = postGuildChat(social, next.playerId, action.message ?? action.bookmarkName ?? "", now);
      return { player: next, world: social };
    }
    case "deployOutpost": {
      const deployed = deployOutpost(social, next, action.anchorId ?? action.landmarkId ?? action.targetId, now);
      social = deployed.world;
      social = { ...social, ...upsertOutpostCombatants({ ...social, outposts: social.outposts }, now) };
      return { player: { ...next, guildId: deployed.outpost.guildId }, world: social };
    }
    case "outpostRepair": {
      next = repairAtOutpost(social, next, now);
      social = mergeCombat(social, restorePlayerCombatant(social, next, now));
      return { player: next, world: social };
    }
    case "outpostRearm": {
      next = rearmAtOutpost(social, next, now);
      social = mergeCombat(social, restorePlayerCombatant(social, next, now));
      return { player: next, world: social };
    }
    case "aggress": {
      return { player: { ...next, aggression: scheduleAggression(next.zoneId, now) }, world: social };
    }
    case "fastTravelHome": {
      const home = zoneById(HOME_ZONE_ID);
      const start = home.beach?.runwayStart ?? home.spawn;
      return {
        player: {
          ...next,
          zoneId: HOME_ZONE_ID,
          position: { ...start },
          nav: idleNav(),
          docked: false,
          dockedAt: null,
          lastFastTravelHome: { ...start },
        },
        world: social,
      };
    }
    case "dock": {
      const zone = zoneById(next.zoneId);
      const dockPos = zone.beach?.dock ?? zone.buoyStation?.position;
      const dockId = zone.beach ? `${zone.beach.id}-dock` : zone.buoyStation?.id;
      if (dockPos && dockId && distance(next.position, dockPos) <= DOCK_RANGE) {
        return { player: { ...next, docked: true, dockedAt: dockId, nav: idleNav() }, world: social };
      }
      if (nearbyOutpost(social, next) || (social.outposts ?? []).some((entry) => entry.zoneId === next.zoneId)) {
        const docked = dockAtOutpost(social, next);
        return { player: { ...docked.player, nav: idleNav() }, world: social };
      }
      if (!dockPos || !dockId) throw new Error("No station to dock in this zone");
      throw new Error("Move closer to the station to dock");
    }
    case "undock": {
      return { player: { ...next, docked: false, dockedAt: null }, world: social };
    }
    case "tick": {
      const ticks = Math.max(1, action.ticks ?? 1);
      const later = tickPlayer(next, next.lastNavTickAt + ticks * TICK_MS, social);
      return { player: later.player, world: later.world };
    }
    case "lockTarget":
    case "unlockTarget":
    case "fire":
    case "stopFire":
    case "lootWreck":
    case "commandDrone": {
      social = mergeCombat(social, upsertPlayerCombatant(social, next, now));
      social = { ...social, ...upsertOutpostCombatants({ ...social, outposts: social.outposts }, now) };
      const fought = applyCombatCommand(social, next, action, now);
      next = fought.player;
      social = mergeCombat(social, fought.world);
      social = mergeCombat(social, settleDefeats(social, now));
      social = applyOutpostDamage(social, now);
      next = applyPendingDefeat(next, social, now);
      next = syncPlayerFromCombatant(next, social);
      social = { ...social, ...upsertOutpostCombatants({ ...social, outposts: social.outposts }, now) };
      return { player: next, world: social };
    }
    case "repairShell": {
      next = repairCrackedShell(next, now);
      social = mergeCombat(social, upsertPlayerCombatant(social, next, now));
      social = {
        ...social,
        combatLog: [
          ...social.combatLog,
          {
            at: now,
            tick: social.combatTick,
            kind: "repair" as const,
            attackerId: next.playerId,
            targetId: next.playerId,
            damage: 0,
            absorbed: 0,
            applied: 0,
            guardHp: null,
            shield: next.combat.shield,
            hull: next.combat.hull,
            oneShotPrevented: false,
            note: `${next.playerId} paid the repair bill and restored the cracked shell`,
          },
        ],
      };
      return { player: next, world: social };
    }
    case "grantSkin": {
      const payload = action.skin ?? {
        skinId: action.skinId,
        slot: action.slot,
        color: action.color,
        patternId: action.patternId,
      };
      const skin = parseCosmeticSkinPayload(payload);
      return { player: { ...next, cosmetics: applyCosmeticSkin(next.cosmetics, skin) }, world: social };
    }
    case "unequipSkin": {
      if (!isSkinSlot(action.slot)) throw new Error("slot required");
      return { player: { ...next, cosmetics: clearCosmeticSlot(next.cosmetics, action.slot) }, world: social };
    }
    case "hatchBackup": {
      next = hatchBackupShell(next, now);
      social = mergeCombat(social, upsertPlayerCombatant(social, next, now));
      social = {
        ...social,
        combatLog: [
          ...social.combatLog,
          {
            at: now,
            tick: social.combatTick,
            kind: "hatch" as const,
            attackerId: next.playerId,
            targetId: next.playerId,
            damage: 0,
            absorbed: 0,
            applied: 0,
            guardHp: null,
            shield: next.combat.shield,
            hull: next.combat.hull,
            oneShotPrevented: false,
            note: `${next.playerId} hatched a buried-egg backup shell and undocked`,
          },
        ],
      };
      return { player: next, world: social };
    }
    default:
      throw new Error(`Unknown action ${(action as GameAction).type}`);
  }
}

function findCurrentById(zoneId: string, currentId: string) {
  return CURRENTS.find((entry) => entry.id === currentId && (entry.fromZoneId === zoneId || entry.toZoneId === zoneId));
}

function resolveTarget(player: PlayerState, world: WorldSocialState, targetId?: string) {
  if (!targetId) throw new Error("targetId required");
  const landmark = landmarkById(targetId);
  if (landmark && landmark.zoneId === player.zoneId) return { id: landmark.id, position: landmark.position, name: landmark.name };
  if (player.discoveredAnomalyIds.includes(targetId)) {
    const anomaly = anomalyById(targetId);
    if (anomaly && anomaly.zoneId === player.zoneId) {
      return { id: anomaly.id, position: anomaly.position, name: anomaly.name };
    }
  }
  const personal = player.personalBookmarks.find((bookmark) => bookmark.id === targetId);
  if (personal && personal.zoneId === player.zoneId) {
    return { id: personal.id, position: personal.position, name: personal.name };
  }
  const guild = world.guildBookmarks.find((bookmark) => bookmark.id === targetId);
  if (guild && guild.zoneId === player.zoneId) {
    const member = player.guildId === guild.guildId || guildForPlayer(world, player.playerId)?.id === guild.guildId;
    if (!member) throw new Error("Guild bookmark is not shared with this carrier");
    return { id: guild.id, position: guild.position, name: guild.name };
  }
  const combatant = world.combatants?.[targetId];
  if (combatant && combatant.zoneId === player.zoneId) {
    return { id: combatant.id, position: combatant.position, name: combatant.id };
  }
  const wreck = world.wrecks?.find((entry) => entry.id === targetId);
  if (wreck && wreck.zoneId === player.zoneId) {
    return { id: wreck.id, position: wreck.position, name: wreck.id };
  }
  const outpost = world.outposts?.find((entry) => entry.id === targetId || entry.anchorId === targetId);
  if (outpost && outpost.zoneId === player.zoneId) {
    return { id: outpost.id, position: outpost.position, name: outpost.name };
  }
  throw new Error("Unknown or hidden target");
}

function resolveBookmarkTarget(player: PlayerState, action: GameAction): { name: string; position: { x: number; y: number; z: number }; anomalyId: string | null } {
  const anomalyId = action.anomalyId ?? action.targetId;
  if (anomalyId && player.discoveredAnomalyIds.includes(anomalyId)) {
    const anomaly = anomalyById(anomalyId);
    if (!anomaly || anomaly.zoneId !== player.zoneId) throw new Error("Anomaly is not in this zone");
    return { name: anomaly.name, position: anomaly.position, anomalyId: anomaly.id };
  }
  if (action.targetId) {
    const landmark = landmarkById(action.targetId);
    if (landmark && landmark.zoneId === player.zoneId) {
      return { name: landmark.name, position: landmark.position, anomalyId: null };
    }
  }
  if (action.position) {
    return { name: action.bookmarkName ?? "Open water", position: action.position, anomalyId: null };
  }
  return { name: "Open water", position: player.position, anomalyId: null };
}

export function defaultOverviewFor(player: PlayerState) {
  return defaultOverview(player.zoneId, player.personalBookmarks);
}

export function treeManualOwned(state: PlayerState, treeId: SkillTreeId): boolean {
  return state.skills.manuals.some((m) => m.treeId === treeId && !m.injected);
}

export { TREE_LABELS, zoneMap, slipstreamSpeed };
export type { DroneRole };
