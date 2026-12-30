export const SPECIES = ["snail", "hermit_crab", "nautilus", "scallop_clam"] as const;
export type Species = (typeof SPECIES)[number];

export const TRAIT_KEYS = [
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
export type TraitKey = (typeof TRAIT_KEYS)[number];

export type Traits = Record<TraitKey, number>;

export interface GeneCopy {
  value: number;
  recessive: boolean;
}

export interface TraitGenome {
  copies: [GeneCopy, GeneCopy];
}

export interface PilotMutation {
  kind: "minor";
  trait: TraitKey;
  bonus: 1;
}

export interface CosmeticMutation {
  kind: "cosmetic";
  glowColor: string;
  patternId: string;
}

export interface PilotGenome {
  version: number;
  traits: Record<TraitKey, TraitGenome>;
  signatureId: string;
  mutation: PilotMutation | null;
  cosmetic: CosmeticMutation | null;
}

export const SKILL_TREES = [
  "weapons",
  "carapace_shield_armor",
  "drone_handling_guard",
  "scanning_ewar",
  "husbandry",
  "hauling_cargo",
] as const;
export type SkillTreeId = (typeof SKILL_TREES)[number];

export const DRONE_ROLES = ["miner", "missile", "ewar", "scanner", "guard"] as const;
export type DroneRole = (typeof DRONE_ROLES)[number];

export const BAY_FITTINGS = ["empty", "drone", "cargo_pod"] as const;
export type BayFitting = (typeof BAY_FITTINGS)[number];

export type DroneStatus = "docked" | "launching" | "patrol" | "orbit" | "mining" | "recalling";

export interface Pilot {
  id: string;
  name: string;
  species: Species;
  traits: Traits;
  genome: PilotGenome;
  generation: number;
  parentIds: [string, string] | null;
}

export interface SunkenManual {
  id: string;
  treeId: SkillTreeId;
  name: string;
  source: "purchase" | "salvage" | "starter";
  injected: boolean;
}

export interface SkillQueueEntry {
  skillId: string;
  treeId: SkillTreeId;
  targetLevel: number;
  startedAt: number | null;
  durationMs: number;
}

export interface SkillProgress {
  skillId: string;
  treeId: SkillTreeId;
  targetLevel: number;
  startedAt: number;
  completesAt: number;
  elapsedMs: number;
  remainingMs: number;
  progress: number;
}

export interface SkillState {
  manuals: SunkenManual[];
  injectedTrees: SkillTreeId[];
  levels: Record<string, number>;
  queue: SkillQueueEntry[];
}

export interface BaySlot {
  index: number;
  fitting: BayFitting;
}

export interface DroneState {
  role: DroneRole;
  status: DroneStatus;
  assignedPilotId: string | null;
  glow: import("./glow.js").DroneGlow;
  position?: { x: number; y: number; z: number };
}

export interface MiningState {
  active: boolean;
  nodeId: string;
  lastTickAt: number;
  harvestedTotal: number;
}

export interface HatcheryState {
  pilots: Pilot[];
  nextPilotSeq: number;
  breedingDepthVersion?: number;
}

export interface PlayerState {
  playerId: string;
  createdAt: number;
  updatedAt: number;
  credits: number;
  coralOre: number;
  starterClaimed: boolean;
  hatchery: HatcheryState;
  skills: SkillState;
  bays: BaySlot[];
  drones: Record<DroneRole, DroneState>;
  mining: MiningState;
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  depthVersion: number;
  zoneId: string;
  nav: import("./navigation.js").NavState;
  lastNavTickAt: number;
  discoveredAnomalyIds: string[];
  personalBookmarks: import("./exploration.js").Bookmark[];
  guildId: string | null;
  docked: boolean;
  dockedAt: string | null;
  eggSlots: import("./home.js").EggSlot[];
  aggression: import("./security.js").AggressionState | null;
  lastFastTravelHome: { x: number; y: number; z: number } | null;
  combat: import("./combat.js").PlayerCombatState;
  cosmetics: import("./cosmetics.js").CosmeticLoadout;
}

export interface DerivedStats {
  cargoCapacity: number;
  cargoUsed: number;
  cargoFree: number;
  loadRatio: number;
  speed: number;
  droneBayCount: number;
  cargoPodCount: number;
  droneWingCap: number;
  activeDroneCount: number;
  miningRate: number;
}

export interface PlayerSnapshot extends PlayerState {
  serverNow: number;
  derived: DerivedStats;
  training: SkillProgress | null;
  overview: import("./exploration.js").OverviewEntry[];
  zone: {
    id: string;
    name: string;
    band: string;
    security: string;
    shoreDistance: number;
    depth: number;
    beach: { id: string; name: string; lightColor: string; runwayColor: string } | null;
  };
  guildBookmarks: import("./exploration.js").Bookmark[];
  combatLog: import("./combat.js").CombatLogEntry[];
  nearby: import("./combat.js").Combatant[];
  wrecks: import("./combat.js").LootWreck[];
  guild: import("./guild.js").Guild | null;
  outposts: import("./outpost.js").OutpostStation[];
  vulnerability: import("./outpost.js").VulnerabilityWindow;
  harvestBonus: number;
  pilotEffects: import("./pilot-effects.js").PilotEffects;
}

export interface BreedOdds {
  species: Record<Species, number>;
  signature: Record<Species, { id: string; name: string; chance: number }>;
  mutationChance: number;
  cosmeticMutationChance: number;
  minorMutationChance: number;
  childSignature: { id: string; name: string } | null;
  traits: Record<
    TraitKey,
    {
      min: number;
      max: number;
      expected: number;
      hiddenGeneChance: number;
      mutation: number;
    }
  >;
}

export type ActionType =
  | "claimStarter"
  | "buyManual"
  | "injectManual"
  | "queueSkill"
  | "cancelQueue"
  | "breed"
  | "fitBay"
  | "launchDrone"
  | "recallDrone"
  | "assignMiner"
  | "stopMining"
  | "sellOre"
  | "setPosition"
  | "approach"
  | "orbit"
  | "slipstream"
  | "stopNav"
  | "jumpCurrent"
  | "sweep"
  | "saveBookmark"
  | "createGuild"
  | "joinGuild"
  | "inviteGuild"
  | "leaveGuild"
  | "guildChat"
  | "deployOutpost"
  | "outpostRepair"
  | "outpostRearm"
  | "aggress"
  | "fastTravelHome"
  | "dock"
  | "undock"
  | "tick"
  | "lockTarget"
  | "unlockTarget"
  | "fire"
  | "stopFire"
  | "lootWreck"
  | "repairShell"
  | "hatchBackup"
  | "commandDrone"
  | "grantSkin"
  | "unequipSkin";

export interface GameAction {
  type: ActionType;
  treeId?: SkillTreeId;
  manualId?: string;
  skillId?: string;
  targetLevel?: number;
  queueIndex?: number;
  parentA?: string;
  parentB?: string;
  bayIndex?: number;
  fitting?: BayFitting;
  role?: DroneRole;
  amount?: number;
  position?: { x: number; y: number; z: number };
  seed?: number;
  targetId?: string;
  range?: number;
  currentId?: string;
  toZoneId?: string;
  bookmarkName?: string;
  bookmarkScope?: "personal" | "guild";
  anomalyId?: string;
  guildId?: string;
  guildName?: string;
  inviteeId?: string;
  message?: string;
  anchorId?: string;
  ticks?: number;
  landmarkId?: string;
  seq?: number;
  volley?: "standard" | "heavy";
  wreckId?: string;
  droneId?: string;
  skinId?: string;
  slot?: import("./cosmetics.js").SkinSlot;
  color?: string;
  patternId?: string;
  skin?: unknown;
}
