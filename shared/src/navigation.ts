import { TICK_MS, distance, type Vec3 } from "./world.js";

export type NavMode = "idle" | "approach" | "orbit" | "keep_at_range" | "slipstream" | "jumping";

export interface NavState {
  mode: NavMode;
  targetId: string | null;
  target: Vec3 | null;
  range: number;
  orbitSign: 1 | -1;
  jumpToZoneId: string | null;
  jumpArriveAt: number | null;
  jumpGate: Vec3 | null;
}

export const DEFAULT_ORBIT_RANGE = 12;
export const DEFAULT_SLIPSTREAM_RANGE = 16;
export const ARRIVAL_RANGE = 3.2;
export const SLIPSTREAM_FACTOR = 2.35;

export function idleNav(): NavState {
  return {
    mode: "idle",
    targetId: null,
    target: null,
    range: 0,
    orbitSign: 1,
    jumpToZoneId: null,
    jumpArriveAt: null,
    jumpGate: null,
  };
}

export function slipstreamSpeed(cruiseSpeed: number): number {
  return cruiseSpeed * SLIPSTREAM_FACTOR;
}

export function stepToward(position: Vec3, target: Vec3, speed: number, dt = 1): Vec3 {
  const delta = { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z };
  const dist = Math.hypot(delta.x, delta.y, delta.z);
  if (dist <= 1e-6) return { ...position };
  const step = Math.min(dist, speed * dt);
  return {
    x: position.x + (delta.x / dist) * step,
    y: position.y + (delta.y / dist) * step,
    z: position.z + (delta.z / dist) * step,
  };
}

/** Destiny-style keep-at-range: hold a point at `range` along the connecting vector. */
export function keepAtRangePoint(position: Vec3, target: Vec3, range: number): Vec3 {
  const delta = { x: position.x - target.x, y: position.y - target.y, z: position.z - target.z };
  const dist = Math.hypot(delta.x, delta.y, delta.z);
  if (dist < 1e-6) return { x: target.x + range, y: target.y, z: target.z };
  return {
    x: target.x + (delta.x / dist) * range,
    y: target.y + (delta.y / dist) * range,
    z: target.z + (delta.z / dist) * range,
  };
}

/**
 * 3D orbit: circle in a plane through the target.
 * Horizontal offset uses XZ; leftover range becomes inclination so a carrier
 * above or below the target still orbits at roughly `range` in 3D, ending
 * near the target's depth as the orbit settles.
 */
export function orbitPoint(position: Vec3, target: Vec3, range: number, speed: number, sign: 1 | -1, dt = 1): Vec3 {
  const dx = position.x - target.x;
  const dy = position.y - target.y;
  const dz = position.z - target.z;
  const horiz = Math.hypot(dx, dz) || 1;
  const angle = Math.atan2(dz, dx);
  const omega = (speed / Math.max(range, 1)) * dt * sign;
  const nextAngle = angle + omega;
  const orbitRange = Math.max(range, 1);
  const blendedHoriz = horiz * 0.35 + orbitRange * 0.65;
  const settledY = target.y + dy * 0.35;
  const remaining = Math.sqrt(Math.max(0, orbitRange * orbitRange - Math.min(orbitRange * orbitRange, blendedHoriz * blendedHoriz)));
  const inclinedY = target.y + Math.sign(dy || 1) * remaining * 0.35;
  return {
    x: target.x + Math.cos(nextAngle) * blendedHoriz,
    y: settledY * 0.65 + inclinedY * 0.35,
    z: target.z + Math.sin(nextAngle) * blendedHoriz,
  };
}

export function applyNavTick(
  position: Vec3,
  nav: NavState,
  cruiseSpeed: number,
): { position: Vec3; nav: NavState; arrived: boolean } {
  if (nav.mode === "idle" || nav.mode === "jumping" || !nav.target) {
    return { position, nav, arrived: false };
  }
  const speed = nav.mode === "slipstream" ? slipstreamSpeed(cruiseSpeed) : cruiseSpeed;
  if (nav.mode === "approach") {
    const next = stepToward(position, nav.target, speed, 1);
    const arrived = distance(next, nav.target) <= ARRIVAL_RANGE;
    return { position: arrived ? { ...nav.target } : next, nav: arrived ? idleNav() : nav, arrived };
  }
  if (nav.mode === "keep_at_range" || nav.mode === "slipstream") {
    const hold = keepAtRangePoint(position, nav.target, Math.max(nav.range, ARRIVAL_RANGE));
    const next = stepToward(position, hold, speed, 1);
    const arrived = Math.abs(distance(next, nav.target) - nav.range) <= 2.4 || distance(next, hold) <= ARRIVAL_RANGE;
    if (nav.mode === "slipstream" && arrived) {
      return { position: hold, nav: idleNav(), arrived: true };
    }
    return { position: next, nav, arrived };
  }
  const orbit = orbitPoint(position, nav.target, nav.range || DEFAULT_ORBIT_RANGE, cruiseSpeed, nav.orbitSign, 1);
  return { position: stepToward(position, orbit, cruiseSpeed, 1), nav, arrived: false };
}

export function ticksNeeded(from: Vec3, to: Vec3, speed: number): number {
  return Math.max(1, Math.ceil(distance(from, to) / Math.max(0.1, speed)));
}

export function elapsedTicks(lastTickAt: number, now: number): number {
  return Math.max(0, Math.floor((now - lastTickAt) / TICK_MS));
}
