import type { ZoneDef, Vec3 } from "./world.js";

export const WATER_SURFACE_Y = 7.05;
export const DEPTH_VERSION = 1;
export const HULL_CLEARANCE = 2.4;
export const SURFACE_CLEARANCE = 0.65;
export const CAMERA_SURFACE_CLEARANCE = 0.45;
export const CAMERA_SEABED_CLEARANCE = 0.8;
export const CAMERA_DRAG_THRESHOLD_PX = 6;
export const ZONE_XZ_LIMIT = 42;
export const MINING_RANGE = 22;
export const GUARD_INTERCEPT_RANGE = 16;
export const EWAR_JAM_RANGE = 28;
export const DRONE_ORBIT_RADIUS = 6.2;
export const CORAL_NODE_XZ = { x: 10, z: -4 };

export interface DepthBand {
  floor: number;
  ceiling: number;
}

export type ColliderKind = "sphere" | "capsule" | "box";

export interface Collider {
  id: string;
  kind: ColliderKind;
  center: Vec3;
  radius: number;
  halfHeight: number;
  halfExtents: Vec3;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (x <= edge0) return 0;
  if (x >= edge1) return 1;
  const t = (x - edge0) / (edge1 - edge0);
  return t * t * (3 - 2 * t);
}

function hash(x: number, z: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
}

function fbm(x: number, z: number): number {
  return hash(x, z) * 0.55 + hash(x * 2.1, z * 2.1) * 0.3 + hash(x * 4.3, z * 4.3) * 0.15;
}

/** Shared cheap heightfield. Mean seabed sits about `zone.depth` metres below the surface. */
export function seafloorHeight(zone: ZoneDef, x: number, z: number): number {
  const n = fbm(x * 0.038, z * 0.038);
  const ripple = Math.sin(x * 0.42 + z * 0.16) * 0.16 + Math.sin(z * 0.55 + x * 0.08) * 0.09;
  const shelf = Math.max(0, Math.sin(x * 0.07 + 1.2) * Math.cos(z * 0.06)) * 1.85;
  let y = WATER_SURFACE_Y - zone.depth + n * 1.45 + ripple * 1.45 + shelf * 0.95;
  if (zone.beach) {
    const span = Math.max(1, zone.beach.runwayStart.z - zone.beach.beach.z);
    const along = clamp((zone.beach.runwayStart.z - z) / span, 0, 1);
    y += along * along * Math.min(7.4, zone.depth * 0.55);
    const dx = x - zone.beach.beach.x;
    const dz = z - zone.beach.beach.z;
    const beach = Math.exp(-(dx * dx + dz * dz) / 78);
    y += beach * 2.6;
  }
  if (zone.lagoon) {
    const dx = x - zone.lagoon.center.x;
    const dz = z - zone.lagoon.center.z;
    const r = Math.hypot(dx, dz);
    const bowl = Math.exp(-(r * r) / 420);
    y -= bowl * 0.85;
    const ridge = Math.exp(-((r - zone.lagoon.radius) ** 2) / 18);
    const angle = Math.atan2(dx, dz);
    let delta = angle - zone.lagoon.gapAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const gap = Math.abs(delta) < zone.lagoon.gapHalfWidth ? 0.08 : 1;
    y += ridge * Math.min(6.2, zone.depth * 0.7) * gap;
  }
  if (zone.buoyStation) {
    const dx = x - zone.buoyStation.position.x;
    const dz = z - zone.buoyStation.position.z;
    y -= Math.exp(-(dx * dx + dz * dz) / 48) * 2.4;
  }
  if (zone.band !== "sunlit_shallows") {
    const drop = smoothstep(-8, 24, z);
    y -= drop * (zone.band === "abyssal_dark_water" ? Math.min(18, zone.depth * 0.08) : Math.min(8, zone.depth * 0.08));
    y -= Math.hypot(x + 10, z - 8) < 11 ? 3.8 : 0;
  } else if (zone.id === "sunlit-channel") {
    const edge = smoothstep(8, 28, z);
    y -= edge * 3.4;
  }
  return Math.min(y, WATER_SURFACE_Y - 1.15);
}

export function depthBand(zone: ZoneDef, x: number, z: number): DepthBand {
  const ceiling = WATER_SURFACE_Y - SURFACE_CLEARANCE;
  const floor = seafloorHeight(zone, x, z) + HULL_CLEARANCE;
  if (floor >= ceiling - 0.35) {
    return { floor: ceiling - 0.35, ceiling };
  }
  return { floor, ceiling };
}

export function clampYToBand(zone: ZoneDef, position: Vec3): Vec3 {
  const band = depthBand(zone, position.x, position.z);
  return { ...position, y: clamp(position.y, band.floor, band.ceiling) };
}

export function placeInBand(zone: ZoneDef, x: number, z: number, preferredY: number): Vec3 {
  return clampYToBand(zone, { x, y: preferredY, z });
}

export function bandFractionY(zone: ZoneDef, x: number, z: number, fractionFromFloor: number): number {
  const band = depthBand(zone, x, z);
  return band.floor + (band.ceiling - band.floor) * clamp(fractionFromFloor, 0, 1);
}

export function nearSurfaceY(zone: ZoneDef, x: number, z: number): number {
  return bandFractionY(zone, x, z, zone.band === "sunlit_shallows" ? 0.72 : 0.88);
}

export function midDepthY(zone: ZoneDef, x: number, z: number): number {
  return bandFractionY(zone, x, z, zone.band === "abyssal_dark_water" ? 0.38 : 0.5);
}

export function nearSeabedY(zone: ZoneDef, x: number, z: number, lift = 3.2): number {
  const band = depthBand(zone, x, z);
  return clamp(band.floor + lift, band.floor, band.ceiling);
}

export function gateDepthY(zone: ZoneDef, x: number, z: number): number {
  if (zone.band === "sunlit_shallows") return nearSurfaceY(zone, x, z);
  if (zone.band === "twilight_dropoff") return midDepthY(zone, x, z);
  return bandFractionY(zone, x, z, 0.3);
}

export function isFiniteVec3(position: Vec3 | null | undefined): position is Vec3 {
  return Boolean(
    position &&
      Number.isFinite(position.x) &&
      Number.isFinite(position.y) &&
      Number.isFinite(position.z),
  );
}

export function insideDepthBand(zone: ZoneDef, position: Vec3, slack = 0.08): boolean {
  if (!isFiniteVec3(position)) return false;
  if (Math.abs(position.x) > ZONE_XZ_LIMIT + slack || Math.abs(position.z) > ZONE_XZ_LIMIT + slack) return false;
  const band = depthBand(zone, position.x, position.z);
  return position.y >= band.floor - slack && position.y <= band.ceiling + slack;
}

export function coralNodePosition(zone: ZoneDef): Vec3 {
  return {
    x: CORAL_NODE_XZ.x,
    y: nearSeabedY(zone, CORAL_NODE_XZ.x, CORAL_NODE_XZ.z, 3.4),
    z: CORAL_NODE_XZ.z,
  };
}

function sphere(id: string, center: Vec3, radius: number): Collider {
  return { id, kind: "sphere", center, radius, halfHeight: 0, halfExtents: { x: 0, y: 0, z: 0 } };
}

function capsule(id: string, center: Vec3, radius: number, halfHeight: number): Collider {
  return { id, kind: "capsule", center, radius, halfHeight, halfExtents: { x: 0, y: 0, z: 0 } };
}

function box(id: string, center: Vec3, halfExtents: Vec3): Collider {
  return { id, kind: "box", center, radius: 0, halfHeight: 0, halfExtents };
}

export function collidersForZone(zone: ZoneDef): Collider[] {
  const colliders: Collider[] = [];
  const reef = coralNodePosition(zone);
  colliders.push(sphere(`${zone.id}-reef`, reef, 4.2));
  if (zone.beach) {
    const arch = zone.beach.arch;
    colliders.push(capsule(`${zone.beach.id}-arch-l`, { x: arch.x - 2.3, y: arch.y + 1.4, z: arch.z }, 0.7, 2.2));
    colliders.push(capsule(`${zone.beach.id}-arch-r`, { x: arch.x + 2.3, y: arch.y + 1.4, z: arch.z }, 0.7, 2.2));
    colliders.push(
      box(`${zone.beach.id}-arch-lintel`, { x: arch.x, y: arch.y + 3.5, z: arch.z }, { x: 3.1, y: 0.45, z: 0.7 }),
    );
    colliders.push(
      box(`${zone.beach.id}-dock`, { x: zone.beach.dock.x, y: zone.beach.dock.y + 0.6, z: zone.beach.dock.z }, { x: 2.4, y: 0.8, z: 1.8 }),
    );
  }
  if (zone.buoyStation) {
    const p = zone.buoyStation.position;
    colliders.push(capsule(zone.buoyStation.id, { x: p.x, y: p.y, z: p.z }, 2.4, 3.2));
  }
  if (zone.guildAnchor) {
    const p = zone.guildAnchor.position;
    colliders.push(sphere(zone.guildAnchor.id, p, 3.6));
  }
  if (zone.lagoon) {
    const lagoon = zone.lagoon;
    const samples = 28;
    for (let i = 0; i < samples; i++) {
      const angle = (i / samples) * Math.PI * 2;
      let delta = angle - lagoon.gapAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      if (Math.abs(delta) <= lagoon.gapHalfWidth + 0.04) continue;
      const x = lagoon.center.x + Math.sin(angle) * lagoon.radius;
      const z = lagoon.center.z + Math.cos(angle) * lagoon.radius;
      const floor = seafloorHeight(zone, x, z);
      const top = WATER_SURFACE_Y - 0.12;
      const mid = (floor + top) / 2;
      colliders.push(capsule(`reef-wall-${i}`, { x, y: mid, z }, 3.1, Math.max(1.2, (top - floor) / 2)));
    }
  }
  return colliders;
}

function closestPointOnSegment(point: Vec3, a: Vec3, b: Vec3): Vec3 {
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const ap = { x: point.x - a.x, y: point.y - a.y, z: point.z - a.z };
  const denom = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z || 1;
  const t = clamp((ap.x * ab.x + ap.y * ab.y + ap.z * ab.z) / denom, 0, 1);
  return { x: a.x + ab.x * t, y: a.y + ab.y * t, z: a.z + ab.z * t };
}

export function resolveCollider(position: Vec3, collider: Collider, hullRadius = 1.7, previous?: Vec3): Vec3 {
  if (collider.kind === "sphere") {
    let dx = position.x - collider.center.x;
    let dy = position.y - collider.center.y;
    let dz = position.z - collider.center.z;
    const actualDist = Math.hypot(dx, dy, dz);
    const minDist = collider.radius + hullRadius;
    if (actualDist >= minDist) return position;
    if (actualDist < 1e-5) {
      dx = (previous?.x ?? collider.center.x + 1) - collider.center.x;
      dy = (previous?.y ?? collider.center.y) - collider.center.y;
      dz = (previous?.z ?? collider.center.z) - collider.center.z;
      if (Math.hypot(dx, dy, dz) < 1e-5) {
        dx = 1;
        dy = 0;
        dz = 0;
      }
    }
    const dist = Math.hypot(dx, dy, dz) || 1;
    const scale = minDist / dist;
    return {
      x: collider.center.x + dx * scale,
      y: collider.center.y + dy * scale,
      z: collider.center.z + dz * scale,
    };
  }
  if (collider.kind === "capsule") {
    const a = { x: collider.center.x, y: collider.center.y - collider.halfHeight, z: collider.center.z };
    const b = { x: collider.center.x, y: collider.center.y + collider.halfHeight, z: collider.center.z };
    const closest = closestPointOnSegment(position, a, b);
    return resolveCollider(position, sphere(collider.id, closest, collider.radius), hullRadius, previous);
  }
  const dx = position.x - collider.center.x;
  const dy = position.y - collider.center.y;
  const dz = position.z - collider.center.z;
  const ox = collider.halfExtents.x + hullRadius - Math.abs(dx);
  const oy = collider.halfExtents.y + hullRadius - Math.abs(dy);
  const oz = collider.halfExtents.z + hullRadius - Math.abs(dz);
  if (ox <= 0 || oy <= 0 || oz <= 0) return position;
  if (ox <= oy && ox <= oz) return { ...position, x: collider.center.x + Math.sign(dx || 1) * (collider.halfExtents.x + hullRadius) };
  if (oy <= ox && oy <= oz) return { ...position, y: collider.center.y + Math.sign(dy || 1) * (collider.halfExtents.y + hullRadius) };
  return { ...position, z: collider.center.z + Math.sign(dz || 1) * (collider.halfExtents.z + hullRadius) };
}

export function resolveColliders(zone: ZoneDef, position: Vec3, previous: Vec3): Vec3 {
  let next = { ...position };
  const colliders = collidersForZone(zone);
  for (let pass = 0; pass < 3; pass++) {
    for (const collider of colliders) {
      next = resolveCollider(next, collider, 1.7, previous);
    }
  }
  if (zone.lagoon) {
    next = enforceLagoonWall(zone, next, previous);
  }
  return next;
}

export function inReefGapAngle(zone: ZoneDef, position: Vec3): boolean {
  if (!zone.lagoon) return false;
  const dx = position.x - zone.lagoon.center.x;
  const dz = position.z - zone.lagoon.center.z;
  const radius = Math.hypot(dx, dz);
  if (radius < zone.lagoon.radius - 5) return false;
  const angle = Math.atan2(dx, dz);
  let delta = angle - zone.lagoon.gapAngle;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return Math.abs(delta) <= zone.lagoon.gapHalfWidth;
}

export function enforceLagoonWall(zone: ZoneDef, next: Vec3, previous: Vec3): Vec3 {
  if (!zone.lagoon) return next;
  const lagoon = zone.lagoon;
  const radiusOf = (p: Vec3) => Math.hypot(p.x - lagoon.center.x, p.z - lagoon.center.z);
  const wasInside = radiusOf(previous) <= lagoon.radius + 1.5;
  const nowInside = radiusOf(next) <= lagoon.radius + 1.5;
  if (wasInside !== nowInside && !inReefGapAngle(zone, next) && !inReefGapAngle(zone, previous)) {
    return previous;
  }
  const r = radiusOf(next);
  const inWall = Math.abs(r - lagoon.radius) < 3.2 && next.y < WATER_SURFACE_Y - 0.08;
  if (inWall && !inReefGapAngle(zone, next)) {
    const dx = next.x - lagoon.center.x;
    const dz = next.z - lagoon.center.z;
    const safeR = wasInside ? lagoon.radius - 3.4 : lagoon.radius + 3.4;
    const scale = safeR / (r || 1);
    return { x: lagoon.center.x + dx * scale, y: next.y, z: lagoon.center.z + dz * scale };
  }
  return next;
}

export function clampCameraY(zone: ZoneDef, x: number, z: number, y: number): number {
  const floor = seafloorHeight(zone, x, z) + CAMERA_SEABED_CLEARANCE;
  const ceiling = WATER_SURFACE_Y - CAMERA_SURFACE_CLEARANCE;
  return clamp(y, Math.min(floor, ceiling - 0.2), ceiling);
}

export function isCameraDrag(dx: number, dy: number, threshold = CAMERA_DRAG_THRESHOLD_PX): boolean {
  return Math.hypot(dx, dy) >= threshold;
}

export function migratePosition(zone: ZoneDef, position: Vec3 | null | undefined, fallback: Vec3): Vec3 {
  const source = isFiniteVec3(position) ? position : fallback;
  const xz = {
    x: clamp(source.x, -ZONE_XZ_LIMIT, ZONE_XZ_LIMIT),
    y: source.y,
    z: clamp(source.z, -ZONE_XZ_LIMIT, ZONE_XZ_LIMIT),
  };
  return clampYToBand(zone, xz);
}
