import { carrierSpeed, droneWingCap } from "./bays.js";
import { parseCosmeticSkinPayload } from "./cosmetics.js";
import { toGameplayStats } from "./gameplay.js";
import { currentLevel } from "./skills.js";
import { DRONE_ROLES, type GameAction, type PlayerState } from "./types.js";
import { insideDepthBand, isFiniteVec3 } from "./depth.js";
import { distance, zoneById } from "./world.js";

export interface PacketReject {
  ok: false;
  reason: string;
  code:
    | "speed_hack"
    | "out_of_range"
    | "forged_id"
    | "replayed_seq"
    | "out_of_order_seq"
    | "unowned_drone"
    | "invalid_packet"
    | "out_of_band"
    | "smuggled_skin_stats"
    | "invalid_skin";
}

export interface PacketAccept {
  ok: true;
}

export type PacketCheck = PacketAccept | PacketReject;

const SPEED_SLACK = 6;

export function validateClientPacket(
  player: PlayerState,
  action: GameAction,
  now: number,
  options: { requireSeq?: boolean } = {},
): PacketCheck {
  if (!action || typeof action !== "object" || typeof action.type !== "string") {
    return reject("invalid_packet", "Malformed client packet");
  }

  if (action.seq != null || options.requireSeq) {
    const lastSeq = player.combat?.lastSeq ?? 0;
    if (typeof action.seq !== "number" || !Number.isInteger(action.seq) || action.seq <= 0) {
      return reject("invalid_packet", "seq must be a positive integer");
    }
    if (action.seq === lastSeq || action.seq < lastSeq) {
      return reject(action.seq === lastSeq ? "replayed_seq" : "out_of_order_seq", action.seq === lastSeq ? "Replayed seq" : "Out-of-order seq");
    }
    if (action.seq !== lastSeq + 1) {
      return reject("out_of_order_seq", "Out-of-order seq");
    }
  }

  if (action.type === "setPosition") {
    if (!action.position) return reject("invalid_packet", "position required");
    if (!isFiniteVec3(action.position)) return reject("invalid_packet", "position must be finite");
    if (player.nav.mode === "jumping") return { ok: true };
    const zone = zoneById(player.zoneId);
    if (!insideDepthBand(zone, action.position)) {
      return reject("out_of_band", "Position is outside the zone depth band");
    }
    const elapsedSec = Math.max(0.25, (now - (player.updatedAt || now)) / 1000);
    const allowed = carrierSpeed(toGameplayStats(player));
    const maxDist = allowed * elapsedSec + SPEED_SLACK;
    const dist = distance(player.position, action.position);
    if (!Number.isFinite(dist) || dist > maxDist) {
      return reject("speed_hack", `Speed hack rejected (${dist.toFixed(1)} > ${maxDist.toFixed(1)})`);
    }
  }

  if (action.type === "launchDrone" || action.type === "recallDrone" || action.type === "commandDrone") {
    if (action.role && !DRONE_ROLES.includes(action.role)) {
      return reject("unowned_drone", "Unowned drone");
    }
    if (action.droneId && !action.droneId.startsWith(`${player.playerId}:`)) {
      return reject("unowned_drone", "Unowned drone");
    }
    if (action.type === "launchDrone") {
      const cap = droneWingCap(currentLevel(player.skills, "drone_operation"));
      const active = Object.values(player.drones).filter((drone) => drone.status !== "docked").length;
      if (action.role && player.drones[action.role]?.status === "docked" && active >= cap) {
        return reject("invalid_packet", `Active drone wing is full (${cap})`);
      }
    }
  }

  if (action.type === "lockTarget" || action.type === "approach" || action.type === "orbit" || action.type === "slipstream") {
    if (action.targetId != null && !/^[a-zA-Z0-9:_-]{2,80}$/.test(action.targetId)) {
      return reject("forged_id", "Forged target id");
    }
  }

  if (action.type === "lootWreck") {
    const wreckId = action.wreckId ?? action.targetId;
    if (!wreckId || !/^wreck-[a-zA-Z0-9:_-]+$/.test(wreckId)) {
      return reject("forged_id", "Forged wreck id");
    }
  }

  if (action.type === "joinGuild" || action.type === "inviteGuild" || action.type === "createGuild") {
    if (action.guildId != null && !/^[a-zA-Z0-9:_-]{2,80}$/.test(action.guildId)) {
      return reject("forged_id", "Forged guild id");
    }
    if (action.inviteeId != null && !/^[a-zA-Z0-9_-]{3,80}$/.test(action.inviteeId)) {
      return reject("forged_id", "Forged player id");
    }
  }

  if (action.type === "grantSkin") {
    try {
      parseCosmeticSkinPayload(
        action.skin ?? {
          skinId: action.skinId,
          slot: action.slot,
          color: action.color,
          patternId: action.patternId,
        },
      );
    } catch (err) {
      const code = err instanceof Error ? ((err as Error & { code?: string }).code ?? "invalid_skin") : "invalid_skin";
      const reason = err instanceof Error ? err.message : "Invalid skin payload";
      return reject(code === "smuggled_skin_stats" ? "smuggled_skin_stats" : "invalid_skin", reason);
    }
  }

  if (action.type === "deployOutpost") {
    const anchorId = action.anchorId ?? action.landmarkId ?? action.targetId;
    if (anchorId != null && !/^[a-zA-Z0-9:_-]{2,80}$/.test(anchorId)) {
      return reject("forged_id", "Forged anchor id");
    }
  }

  return { ok: true };
}

function reject(code: PacketReject["code"], reason: string): PacketReject {
  return { ok: false, code, reason };
}
