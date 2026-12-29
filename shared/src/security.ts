import { zoneById, type SecurityTier } from "./world.js";
import type { WardenEvent } from "./guild.js";

export const WARDEN_RESPONSE_MS = 3000;
export const WARDEN_MAX_MS = 5000;

export interface AggressionState {
  at: number;
  zoneId: string;
  resolved: boolean;
}

export function wardenShouldIntervene(security: SecurityTier): boolean {
  return security === "high";
}

export function scheduleAggression(zoneId: string, now: number): AggressionState {
  return { at: now, zoneId, resolved: false };
}

export function resolveWarden(
  aggression: AggressionState | null,
  now: number,
  aggressorId: string,
): { aggression: AggressionState | null; event: WardenEvent | null } {
  if (!aggression || aggression.resolved) return { aggression, event: null };
  const zone = zoneById(aggression.zoneId);
  const delay = now - aggression.at;
  if (zone.security === "high") {
    if (delay < WARDEN_RESPONSE_MS) return { aggression, event: null };
    return {
      aggression: { ...aggression, resolved: true },
      event: {
        at: now,
        zoneId: zone.id,
        security: zone.security,
        aggressorId,
        intervened: true,
        delayMs: delay,
      },
    };
  }
  return {
    aggression: { ...aggression, resolved: true },
    event: {
      at: now,
      zoneId: zone.id,
      security: zone.security,
      aggressorId,
      intervened: false,
      delayMs: null,
    },
  };
}

export function wardenInterventionCount(log: WardenEvent[], security?: SecurityTier): number {
  return log.filter((event) => event.intervened && (security ? event.security === security : true)).length;
}
