import type { Species, TraitKey } from "./types.js";

/** All Addendum D balance numbers live here so AC-6c and later tuning have one source. */

export const TRAIT_MIN = 1;
export const TRAIT_MAX = 10;
export const GENE_COPIES_PER_TRAIT = 2;
export const BREEDING_DEPTH_VERSION = 1;

export const TRAIT_KEYS_D = [
  "harvest",
  "haul",
  "tinker",
  "carapace",
  "pulse",
  "reflex",
  "focus",
  "sonar",
  "nerve",
  "temper",
] as const;

export const LEGACY_TRAIT_KEYS = ["harvest", "carapace", "pulse"] as const;
export const NEW_TRAIT_KEYS = ["haul", "tinker", "reflex", "focus", "sonar", "nerve", "temper"] as const;

export const TRAIT_LABELS_D: Record<TraitKey, string> = {
  harvest: "Harvest",
  haul: "Haul",
  tinker: "Tinker",
  carapace: "Carapace",
  pulse: "Pulse",
  reflex: "Reflex",
  focus: "Focus",
  sonar: "Sonar",
  nerve: "Nerve",
  temper: "Temper",
};

export const TRAIT_BLURBS: Record<TraitKey, string> = {
  harvest: "Mining yield",
  haul: "Cargo capacity",
  tinker: "Repair speed",
  carapace: "Drone toughness / HP",
  pulse: "Drone damage",
  reflex: "Drone speed and dodge",
  focus: "Lock range and accuracy",
  sonar: "Recon scan range",
  nerve: "Low-HP fighting penalty",
  temper: "Calm vs aggressive style",
};

/** Pivot used by per-point hooks. Trait 5 leaves Gate 1–2 combat and economy unchanged. */
export const TRAIT_EFFECT_PIVOT = 5;

export const TRAIT_EFFECTS = {
  harvestMiningPerPoint: 0.03,
  haulCargoPerPoint: 3,
  tinkerRepairHpPerSecAtPivot: 0.25,
  tinkerRepairHpPerSecPerPoint: 0.05,
  carapaceGuardHpPerPoint: 0.025,
  pulseDamagePerPoint: 0.02,
  reflexDroneSpeedPerPoint: 0.02,
  reflexDodgePerPoint: 0.006,
  focusLockRangePerPoint: 0.015,
  focusAccuracyPerPoint: 0.012,
  sonarScanRangeBase: 36,
  sonarScanRangePerPoint: 2,
  nerveLowHpThreshold: 0.35,
  nervePenaltyAtZero: 0.24,
  nervePenaltyReductionPerPoint: 0.02,
  temperDamagePerPoint: 0.012,
  temperAccuracyPerPoint: 0.01,
} as const;

export const SPECIES_BASELINES: Record<Species, Record<TraitKey, number>> = {
  snail: {
    harvest: 6,
    haul: 6,
    tinker: 5,
    carapace: 4,
    pulse: 4,
    reflex: 4,
    focus: 4,
    sonar: 4,
    nerve: 5,
    temper: 4,
  },
  hermit_crab: {
    harvest: 3,
    haul: 5,
    tinker: 6,
    carapace: 6,
    pulse: 5,
    reflex: 5,
    focus: 4,
    sonar: 4,
    nerve: 6,
    temper: 6,
  },
  nautilus: {
    harvest: 3,
    haul: 4,
    tinker: 5,
    carapace: 4,
    pulse: 6,
    reflex: 5,
    focus: 6,
    sonar: 6,
    nerve: 5,
    temper: 5,
  },
  scallop_clam: {
    harvest: 4,
    haul: 5,
    tinker: 4,
    carapace: 5,
    pulse: 5,
    reflex: 5,
    focus: 5,
    sonar: 7,
    nerve: 5,
    temper: 4,
  },
};

export const INHERITANCE = {
  pickCopyChance: 0.5,
  crossSpeciesChance: 0.5,
  dominantRule: "higher-value-copy-expresses",
} as const;

export const MUTATION = {
  chance: 0.08,
  cosmeticShare: 0.5,
  minorShare: 0.5,
  minorBonus: 1,
  maxMinorMutations: 1,
  cosmeticGlowColors: ["#7ef0c8", "#f0a43a", "#c89bff", "#ff8b7a"] as const,
  cosmeticPatterns: ["two-tone-shell", "nacre-glow", "band-stripe"] as const,
} as const;

export const SIGNATURE_TRAITS: Record<
  Species,
  { id: string; name: string; placeholder: true; effect: string; miningMul: number; guardHpMul: number; scanRangeAdd: number; dodgeAdd: number }
> = {
  snail: {
    id: "nacre-sheen",
    name: "Nacre Sheen",
    placeholder: true,
    effect: "+2% mining yield (minor, ≤ +1 mutation)",
    miningMul: 1.02,
    guardHpMul: 1,
    scanRangeAdd: 0,
    dodgeAdd: 0,
  },
  hermit_crab: {
    id: "borrowed-plate",
    name: "Borrowed Plate",
    placeholder: true,
    effect: "+2% guard drone HP (minor, ≤ +1 mutation)",
    miningMul: 1,
    guardHpMul: 1.02,
    scanRangeAdd: 0,
    dodgeAdd: 0,
  },
  nautilus: {
    id: "chamber-echo",
    name: "Chamber Echo",
    placeholder: true,
    effect: "+2 m scan range (minor, ≤ +1 mutation)",
    miningMul: 1,
    guardHpMul: 1,
    scanRangeAdd: 2,
    dodgeAdd: 0,
  },
  scallop_clam: {
    id: "fan-sense",
    name: "Fan Sense",
    placeholder: true,
    effect: "+1% dodge (minor, ≤ +1 mutation)",
    miningMul: 1,
    guardHpMul: 1,
    scanRangeAdd: 0,
    dodgeAdd: 0.01,
  },
};

export const FREE_BREEDING_CAP = {
  traitMin: TRAIT_MIN,
  traitMax: TRAIT_MAX,
  maxMinorMutations: 1,
  minorBonus: 1,
  requireSpeciesSignature: true,
  requireReachableByBreeding: true,
} as const;

export const MIGRATION = {
  version: BREEDING_DEPTH_VERSION,
  keepLegacyOrder: LEGACY_TRAIT_KEYS,
  newTraitsAtSpeciesBaseline: true,
  hiddenGenesOnMigrate: false,
  mutationsOnMigrate: false,
} as const;

export const ODDS_RATE_TOLERANCE = 0.02;
export const ODDS_SAMPLE_BREEDINGS = 10_000;
