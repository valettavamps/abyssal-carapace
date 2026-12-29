import { BASE_MINING_RATE, CORAL_NODE_ID } from "./constants.js";
import { cargoCapacity } from "./bays.js";
import { currentLevel } from "./skills.js";
import type { MiningState, PlayerState } from "./types.js";

export function emptyMining(now: number): MiningState {
  return {
    active: false,
    nodeId: CORAL_NODE_ID,
    lastTickAt: now,
    harvestedTotal: 0,
  };
}

export function miningRate(state: PlayerState, harvestBonus = 1): number {
  const husbandry = currentLevel(state.skills, "hatchery_management");
  const drones = currentLevel(state.skills, "drone_operation");
  return Math.round(BASE_MINING_RATE * (1 + husbandry * 0.08 + drones * 0.05) * harvestBonus * 100) / 100;
}

export function applyMining(state: PlayerState, now: number, harvestBonus = 1): PlayerState {
  const mining = { ...state.mining };
  if (!mining.active) {
    mining.lastTickAt = now;
    return { ...state, mining };
  }
  const elapsedSec = Math.max(0, (now - mining.lastTickAt) / 1000);
  if (elapsedSec <= 0) return state;
  const capacity = cargoCapacity(state);
  const room = Math.max(0, capacity - state.coralOre);
  const gained = Math.min(room, miningRate(state, harvestBonus) * elapsedSec);
  const coralOre = Math.round((state.coralOre + gained) * 1000) / 1000;
  mining.harvestedTotal = Math.round((mining.harvestedTotal + gained) * 1000) / 1000;
  mining.lastTickAt = now;
  if (coralOre >= capacity) mining.active = false;
  return { ...state, coralOre, mining };
}

export function startMining(state: PlayerState, now: number): PlayerState {
  const miner = state.drones.miner;
  if (miner.status === "docked") throw new Error("Launch the Coral-Reef Miner before harvesting");
  if (cargoCapacity(state) - state.coralOre <= 0) throw new Error("Cargo hold is full");
  return {
    ...state,
    mining: { ...state.mining, active: true, lastTickAt: now, nodeId: CORAL_NODE_ID },
    drones: {
      ...state.drones,
      miner: { ...miner, status: "mining" },
    },
  };
}

export function stopMining(state: PlayerState, now: number): PlayerState {
  const mined = applyMining(state, now);
  const miner = mined.drones.miner;
  return {
    ...mined,
    mining: { ...mined.mining, active: false, lastTickAt: now },
    drones: {
      ...mined.drones,
      miner: { ...miner, status: miner.status === "docked" ? "docked" : "patrol" },
    },
  };
}
