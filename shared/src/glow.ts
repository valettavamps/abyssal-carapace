import type { DroneRole } from "./types.js";

export interface DroneGlow {
  color: string;
  patternId: string;
}

export const STANDARD_CYAN_GLOW: DroneGlow = {
  color: "#3ad4e6",
  patternId: "standard-cyan",
};

export function resolveDroneGlow(glow?: Partial<DroneGlow> | null): DroneGlow {
  return {
    color: glow?.color && glow.color.length > 0 ? glow.color : STANDARD_CYAN_GLOW.color,
    patternId: glow?.patternId && glow.patternId.length > 0 ? glow.patternId : STANDARD_CYAN_GLOW.patternId,
  };
}

export function defaultDroneGlow(_role?: DroneRole): DroneGlow {
  return { ...STANDARD_CYAN_GLOW };
}
