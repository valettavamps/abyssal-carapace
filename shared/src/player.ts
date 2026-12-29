import { activeDroneCount, droneBayCount, droneWingCap, defaultBays, deriveStats, fitBay } from "./bays.js";
import {
  MANUAL_PRICE,
  ORE_SELL_PRICE,
  STARTING_CREDITS,
  STARTING_ORE,
  TREE_LABELS,
} from "./constants.js";
import { breedOffspring, starterHatchery } from "./hatchery.js";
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
import { defaultDroneGlow, resolveDroneGlow } from "./glow.js";
import { DRONE_ROLES, SKILL_TREES } from "./types.js";

export function createPlayer(playerId: string, now: number): PlayerState {
  const drones = {} as PlayerState["drones"];
  for (const role of DRONE_ROLES) {
    drones[role] = { role, status: "docked", assignedPilotId: null, glow: defaultDroneGlow(role) };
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
    position: { x: 0, y: 2.4, z: 8 },
  };
}

export function tickPlayer(state: PlayerState, now: number): PlayerState {
  let next = applyMining(state, now);
  const drones = { ...next.drones };
  for (const role of DRONE_ROLES) {
    drones[role] = { ...drones[role], glow: resolveDroneGlow(drones[role].glow) };
  }
  next = { ...next, drones, skills: advanceSkillQueue(next.skills, now), updatedAt: now };
  return next;
}

export function snapshotPlayer(state: PlayerState, now: number): PlayerSnapshot {
  const ticked = tickPlayer(state, now);
  return {
    ...ticked,
    serverNow: now,
    derived: deriveStats(ticked, miningRate(ticked)),
    training: activeTraining(ticked.skills, now),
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
  let next = tickPlayer(state, now);

  switch (action.type) {
    case "claimStarter": {
      if (next.starterClaimed) throw new Error("Starter salvage already claimed");
      next = { ...next, starterClaimed: true, credits: next.credits + 200 };
      for (const treeId of SKILL_TREES) {
        next = grantManual(next, treeId, "starter");
      }
      return next;
    }
    case "buyManual": {
      const treeId = action.treeId;
      if (!treeId || !SKILL_TREES.includes(treeId)) throw new Error("Unknown skill tree");
      if (next.credits < MANUAL_PRICE) throw new Error("Not enough credits");
      next = { ...next, credits: next.credits - MANUAL_PRICE };
      return grantManual(next, treeId, "purchase");
    }
    case "injectManual": {
      if (!action.manualId) throw new Error("manualId required");
      return { ...next, skills: injectManual(next.skills, action.manualId) };
    }
    case "queueSkill": {
      if (!action.skillId || !action.targetLevel) throw new Error("skillId and targetLevel required");
      return { ...next, skills: enqueueSkill(next.skills, action.skillId, action.targetLevel, now) };
    }
    case "cancelQueue": {
      if (action.queueIndex == null) throw new Error("queueIndex required");
      return { ...next, skills: cancelQueueIndex(next.skills, action.queueIndex, now) };
    }
    case "breed": {
      if (!action.parentA || !action.parentB) throw new Error("Two parents required");
      const seed = action.seed ?? randomSeed();
      const bred = breedOffspring(next.hatchery, action.parentA, action.parentB, seed);
      return { ...next, hatchery: bred.hatchery };
    }
    case "fitBay": {
      if (action.bayIndex == null || !action.fitting) throw new Error("bayIndex and fitting required");
      return fitBay(next, action.bayIndex, action.fitting);
    }
    case "launchDrone": {
      const role = action.role;
      if (!role) throw new Error("role required");
      if (droneBayCount(next.bays) < 1) throw new Error("Fit at least one Drone Launch Bay");
      const drone = next.drones[role];
      if (drone.status !== "docked") throw new Error("Drone already launched");
      const cap = droneWingCap(currentLevel(next.skills, "drone_operation"));
      if (activeDroneCount(next) >= cap) throw new Error(`Active drone wing is full (${cap})`);
      return {
        ...next,
        drones: { ...next.drones, [role]: { ...drone, status: role === "miner" ? "patrol" : "orbit" } },
      };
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
      return recalled;
    }
    case "assignMiner": {
      return startMining(next, now);
    }
    case "stopMining": {
      return stopMining(next, now);
    }
    case "sellOre": {
      const amount = Math.max(0, Math.min(next.coralOre, action.amount ?? next.coralOre));
      if (amount <= 0) throw new Error("No coral ore to sell");
      return {
        ...next,
        coralOre: Math.round((next.coralOre - amount) * 1000) / 1000,
        credits: next.credits + Math.floor(amount * ORE_SELL_PRICE),
      };
    }
    case "setPosition": {
      if (!action.position) throw new Error("position required");
      return { ...next, position: { ...action.position } };
    }
    default:
      throw new Error(`Unknown action ${(action as GameAction).type}`);
  }
}

export function treeManualOwned(state: PlayerState, treeId: SkillTreeId): boolean {
  return state.skills.manuals.some((m) => m.treeId === treeId && !m.injected);
}

export { TREE_LABELS };
export type { DroneRole };
