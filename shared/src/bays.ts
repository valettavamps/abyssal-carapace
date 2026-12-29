import {
  BASE_CARGO_CAPACITY,
  BASE_DRONE_WING_CAP,
  BASE_SPEED,
  BAY_COUNT,
  CARGO_PER_HAULING_LEVEL,
  CARGO_PER_POD_FITTING_LEVEL,
  CARGO_POD_CAPACITY,
  DRONE_WING_CAP_PER_LEVEL,
  LOAD_SPEED_FACTOR,
  MIN_SPEED,
  SPEED_PENALTY_PER_POD,
} from "./constants.js";
import { currentLevel, isTreeInjected } from "./skills.js";
import { toGameplayStats, type GameplayStatView } from "./gameplay.js";
import { pilotEffectsFromView } from "./pilot-effects.js";
import type { BayFitting, BaySlot, DerivedStats, PlayerState } from "./types.js";

export function defaultBays(): BaySlot[] {
  return Array.from({ length: BAY_COUNT }, (_, index) => ({
    index,
    fitting: "drone" as const,
  }));
}

export function droneBayCount(bays: BaySlot[]): number {
  return bays.filter((b) => b.fitting === "drone").length;
}

export function droneWingCap(droneHandlingLevel: number): number {
  const level = Math.max(0, Math.min(5, Math.floor(droneHandlingLevel)));
  return BASE_DRONE_WING_CAP + DRONE_WING_CAP_PER_LEVEL * level;
}

export function activeDroneCount(state: PlayerState): number {
  return Object.values(state.drones).filter((drone) => drone.status !== "docked").length;
}

export function cargoPodCount(bays: BaySlot[]): number {
  return bays.filter((b) => b.fitting === "cargo_pod").length;
}

export function cargoCapacity(stats: GameplayStatView): number {
  const hauling = currentLevel(stats.skills, "cargo_hold_expansion");
  const podsSkill = currentLevel(stats.skills, "external_pod_fitting");
  return (
    BASE_CARGO_CAPACITY +
    hauling * CARGO_PER_HAULING_LEVEL +
    podsSkill * CARGO_PER_POD_FITTING_LEVEL +
    cargoPodCount([...stats.bays]) * CARGO_POD_CAPACITY +
    pilotEffectsFromView(stats).cargoBonus
  );
}

export function carrierSpeed(stats: GameplayStatView): number {
  const capacity = cargoCapacity(stats);
  const used = Math.min(stats.coralOre, capacity);
  const loadRatio = capacity <= 0 ? 0 : used / capacity;
  const pods = cargoPodCount([...stats.bays]);
  const raw = (BASE_SPEED - pods * SPEED_PENALTY_PER_POD) * (1 - LOAD_SPEED_FACTOR * loadRatio);
  return Math.max(MIN_SPEED, Math.round(raw * 100) / 100);
}

export function deriveStats(stats: GameplayStatView, miningRate: number): DerivedStats {
  const capacity = cargoCapacity(stats);
  const used = Math.min(stats.coralOre, capacity);
  const active = Object.values(stats.droneStatuses).filter((status) => status !== "docked").length;
  return {
    cargoCapacity: capacity,
    cargoUsed: used,
    cargoFree: Math.max(0, capacity - used),
    loadRatio: capacity <= 0 ? 0 : used / capacity,
    speed: carrierSpeed(stats),
    droneBayCount: droneBayCount([...stats.bays]),
    cargoPodCount: cargoPodCount([...stats.bays]),
    droneWingCap: droneWingCap(currentLevel(stats.skills, "drone_operation")),
    activeDroneCount: active,
    miningRate,
  };
}

export function cargoCapacityOf(player: PlayerState): number {
  return cargoCapacity(toGameplayStats(player));
}

export function carrierSpeedOf(player: PlayerState): number {
  return carrierSpeed(toGameplayStats(player));
}

export function canFitBay(state: PlayerState, bayIndex: number, fitting: BayFitting): string | null {
  if (bayIndex < 0 || bayIndex >= BAY_COUNT) return "Invalid bay slot";
  if (fitting === "cargo_pod") {
    if (!isTreeInjected(state.skills, "hauling_cargo")) {
      return "Inject the Hauling / Cargo Bays Sunken Manual before fitting an External Cargo Pod";
    }
  }
  if (fitting === "drone" || fitting === "empty") {
    const launching = Object.values(state.drones).some((d) => d.status !== "docked");
    const nextBays = state.bays.map((b) => (b.index === bayIndex ? { ...b, fitting } : b));
    if (launching && droneBayCount(nextBays) === 0) {
      return "Recall drones before removing the last Drone Launch Bay";
    }
  }
  return null;
}

export function fitBay(state: PlayerState, bayIndex: number, fitting: BayFitting): PlayerState {
  const reason = canFitBay(state, bayIndex, fitting);
  if (reason) throw new Error(reason);
  const bays = state.bays.map((b) => (b.index === bayIndex ? { ...b, fitting } : b));
  const capacity = cargoCapacity(toGameplayStats({ ...state, bays }));
  const coralOre = Math.min(state.coralOre, capacity);
  return { ...state, bays, coralOre };
}
