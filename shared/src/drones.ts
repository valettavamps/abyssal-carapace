import { DRONE_ROLES, type DroneRole, type DroneState, type PlayerState } from "./types.js";
import { coralNodePosition, DRONE_ORBIT_RADIUS, migratePosition } from "./depth.js";
import { zoneById, type Vec3 } from "./world.js";

const ROLE_PHASE: Record<DroneRole, number> = {
  miner: 0.2,
  missile: 1.4,
  ewar: 2.5,
  scanner: 3.6,
  guard: 4.8,
};

export function dockedDronePosition(carrier: Vec3): Vec3 {
  return { ...carrier };
}

export function launchDronePosition(carrier: Vec3, role: DroneRole): Vec3 {
  const phase = ROLE_PHASE[role];
  return {
    x: carrier.x + Math.cos(phase) * 3.2,
    y: carrier.y + 0.6,
    z: carrier.z + Math.sin(phase) * 3.2,
  };
}

export function droneTargetPosition(player: PlayerState, role: DroneRole, now: number): Vec3 {
  const carrier = player.position;
  if (role === "miner" && player.mining.active) {
    const node = coralNodePosition(zoneById(player.zoneId));
    return { x: node.x + 1.4, y: node.y + 1.1, z: node.z - 1.2 };
  }
  if (role === "guard") {
    return { x: carrier.x + 2.4, y: carrier.y + 0.4, z: carrier.z - 1.6 };
  }
  if (role === "scanner") {
    return { x: carrier.x - 1.2, y: carrier.y + 1.4, z: carrier.z + 3.4 };
  }
  const phase = ROLE_PHASE[role] + now / 1800;
  return {
    x: carrier.x + Math.cos(phase) * DRONE_ORBIT_RADIUS,
    y: carrier.y + 0.55,
    z: carrier.z + Math.sin(phase) * DRONE_ORBIT_RADIUS,
  };
}

export function tickDrones(player: PlayerState, now: number): PlayerState {
  const zone = zoneById(player.zoneId);
  const drones = { ...player.drones };
  for (const role of DRONE_ROLES) {
    const drone = drones[role];
    if (drone.status === "docked") {
      drones[role] = { ...drone, position: dockedDronePosition(player.position) };
      continue;
    }
    const current = drone.position ?? launchDronePosition(player.position, role);
    const target = droneTargetPosition(player, role, now);
    const next = {
      x: current.x + (target.x - current.x) * 0.45,
      y: current.y + (target.y - current.y) * 0.45,
      z: current.z + (target.z - current.z) * 0.45,
    };
    drones[role] = { ...drone, position: migratePosition(zone, next, player.position) };
  }
  return { ...player, drones };
}

export function dronePositionOf(player: PlayerState, role: DroneRole): Vec3 {
  const drone = player.drones[role];
  if (!drone || drone.status === "docked") return player.position;
  return drone.position ?? launchDronePosition(player.position, role);
}

export function normalizeDrone(drone: DroneState, carrier: Vec3, zoneId: string): DroneState {
  const zone = zoneById(zoneId);
  const fallback = drone.status === "docked" ? carrier : launchDronePosition(carrier, drone.role);
  return {
    ...drone,
    position: migratePosition(zone, drone.position, fallback),
  };
}
