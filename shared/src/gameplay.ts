import { DRONE_ROLES, type BaySlot, type DroneRole, type DroneStatus, type HatcheryState, type PlayerState, type SkillState } from "./types.js";

/**
 * Branded gameplay-only view. Cosmetic skins, glow, and wallet fields are
 * stripped here so they cannot be passed into stat functions.
 */
export interface GameplayStatView {
  readonly statsKind: "coratide-gameplay";
  skills: SkillState;
  bays: readonly BaySlot[];
  coralOre: number;
  droneStatuses: Readonly<Record<DroneRole, DroneStatus>>;
  hatchery: HatcheryState;
}

export function toGameplayStats(
  player: Pick<PlayerState, "skills" | "bays" | "coralOre" | "drones"> & { hatchery?: HatcheryState },
): GameplayStatView {
  const droneStatuses = {} as Record<DroneRole, DroneStatus>;
  for (const role of DRONE_ROLES) {
    droneStatuses[role] = player.drones[role]?.status ?? "docked";
  }
  return {
    statsKind: "coratide-gameplay",
    skills: player.skills,
    bays: player.bays,
    coralOre: player.coralOre,
    droneStatuses,
    hatchery: player.hatchery ?? { pilots: [], nextPilotSeq: 1 },
  };
}

export function isGameplayStatView(value: unknown): value is GameplayStatView {
  return Boolean(value && typeof value === "object" && (value as GameplayStatView).statsKind === "coratide-gameplay");
}
