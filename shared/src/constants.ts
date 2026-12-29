import type { DroneRole, SkillTreeId, Species, TraitKey } from "./types.js";

export const HATCHERY_CAPACITY = 12;
export const BAY_COUNT = 4;
export const TRAIT_MIN = 1;
export const TRAIT_MAX = 10;
export const MUTATION_CHANCE = 0.1;

export const STARTING_CREDITS = 2400;
export const STARTING_ORE = 0;
export const MANUAL_PRICE = 120;
export const ORE_SELL_PRICE = 3;

export const BASE_CARGO_CAPACITY = 80;
export const CARGO_PER_HAULING_LEVEL = 18;
export const CARGO_PER_POD_FITTING_LEVEL = 12;
export const CARGO_POD_CAPACITY = 90;

export const BASE_SPEED = 14;
export const SPEED_PENALTY_PER_POD = 1.15;
export const LOAD_SPEED_FACTOR = 0.45;
export const MIN_SPEED = 3.2;

export const BASE_MINING_RATE = 3.4;
export const BASE_DRONE_WING_CAP = 5;
export const DRONE_WING_CAP_PER_LEVEL = 3;

/** Accelerated Gate 1 real-time Level I–V durations (milliseconds). Rank multiplies these. */
export const LEVEL_BASE_MS: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 8_000,
  2: 18_000,
  3: 36_000,
  4: 72_000,
  5: 120_000,
};

export const TREE_LABELS: Record<SkillTreeId, string> = {
  weapons: "Weapons",
  carapace_shield_armor: "Carapace Shield & Armor",
  drone_handling_guard: "Drone Handling & Guard Screens",
  scanning_ewar: "Scanning & EWAR",
  husbandry: "Snail/Crab/Nautilus Husbandry",
  hauling_cargo: "Hauling / Cargo Bays",
};

export const SPECIES_LABELS: Record<Species, string> = {
  snail: "Snail",
  hermit_crab: "Hermit Crab",
  nautilus: "Nautilus",
  scallop_clam: "Scallop / Clam",
};

export const TRAIT_LABELS: Record<TraitKey, string> = {
  harvest: "Harvest",
  carapace: "Carapace",
  pulse: "Pulse",
};

export const DRONE_LABELS: Record<DroneRole, string> = {
  miner: "Coral-Reef Miner",
  missile: "Missile / Torpedo Boat",
  ewar: "EWAR Jammer",
  scanner: "Recon Scanner",
  guard: "Guard / Tank",
};

export const DRONE_SPECIES: Record<DroneRole, Species> = {
  miner: "snail",
  missile: "hermit_crab",
  ewar: "nautilus",
  scanner: "scallop_clam",
  guard: "scallop_clam",
};

export const MODEL_FILES = [
  "sea_turtle_carrier.glb",
  "drone_shell_miner.glb",
  "drone_shell_missile.glb",
  "drone_shell_ewar.glb",
  "drone_shell_scanner.glb",
  "drone_shell_guard.glb",
  "module_cargo_pod.glb",
] as const;

export const CORAL_NODE_ID = "sunlit-reef-alpha";
