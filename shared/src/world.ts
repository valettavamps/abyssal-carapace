import {
  ZONE_XZ_LIMIT,
  clampYToBand,
  coralNodePosition,
  gateDepthY,
  midDepthY,
  migratePosition,
  nearSeabedY,
  nearSurfaceY,
  resolveColliders,
} from "./depth.js";

export type SecurityTier = "high" | "low" | "null";
export type SecurityBand = "sunlit_shallows" | "twilight_dropoff" | "abyssal_dark_water";
export type LandmarkKind =
  | "beach_dock"
  | "buoy_station"
  | "current_jump"
  | "coral_reef"
  | "hunting_ground"
  | "guild_anchor"
  | "reef_gap"
  | "runway_start"
  | "nesting_beach";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BeachDef {
  id: string;
  name: string;
  lightColor: string;
  runwayColor: string;
  nesting: boolean;
  beach: Vec3;
  dock: Vec3;
  runwayStart: Vec3;
  arch: Vec3;
}

export interface LandmarkDef {
  id: string;
  zoneId: string;
  kind: LandmarkKind;
  name: string;
  position: Vec3;
  known: boolean;
}

export interface ZoneDef {
  id: string;
  name: string;
  band: SecurityBand;
  security: SecurityTier;
  shoreDistance: number;
  depth: number;
  fogColor: number;
  fogDensity: number;
  waterColor: number;
  spawn: Vec3;
  beach?: BeachDef;
  buoyStation?: { id: string; name: string; position: Vec3 };
  guildAnchor?: { id: string; name: string; position: Vec3 };
  lagoon?: {
    center: Vec3;
    radius: number;
    gapAngle: number;
    gapHalfWidth: number;
  };
}

export interface CurrentDef {
  id: string;
  fromZoneId: string;
  toZoneId: string;
  fromGate: Vec3;
  toGate: Vec3;
  length: number;
}

export const HOME_ZONE_ID = "home-reef";
export const HOME_BEACH_ID = "nesting-beach";
export const TICK_MS = 1000;
export const CURRENT_GATE_RANGE = 14;
export const DOCK_RANGE = 12;

export const ZONES: ZoneDef[] = [
  {
    id: "home-reef",
    name: "Home Reef",
    band: "sunlit_shallows",
    security: "high",
    shoreDistance: 0.12,
    depth: 8,
    fogColor: 0x083844,
    fogDensity: 0.0092,
    waterColor: 0x052834,
    spawn: { x: 0, y: 3.2, z: 6 },
    beach: {
      id: HOME_BEACH_ID,
      name: "Nesting Beach",
      lightColor: "#3ad4e6",
      runwayColor: "#3ad4e6",
      nesting: true,
      beach: { x: 0, y: 1.8, z: -34 },
      dock: { x: 0, y: 1.4, z: -24 },
      runwayStart: { x: 0, y: 3.2, z: -8 },
      arch: { x: 0, y: 2.4, z: -22 },
    },
    lagoon: {
      center: { x: 0, y: 0, z: -2 },
      radius: 30,
      gapAngle: 0,
      gapHalfWidth: 0.28,
    },
  },
  {
    id: "sunlit-garden",
    name: "Sunlit Garden",
    band: "sunlit_shallows",
    security: "high",
    shoreDistance: 0.28,
    depth: 12,
    fogColor: 0x083c4a,
    fogDensity: 0.013,
    waterColor: 0x062e3a,
    spawn: { x: 4, y: 3.4, z: 10 },
    beach: {
      id: "garden-strand",
      name: "Garden Strand",
      lightColor: "#f0a43a",
      runwayColor: "#f0a43a",
      nesting: false,
      beach: { x: -6, y: 1.7, z: -32 },
      dock: { x: -6, y: 1.3, z: -22 },
      runwayStart: { x: -6, y: 3.2, z: -6 },
      arch: { x: -6, y: 2.3, z: -20 },
    },
  },
  {
    id: "sunlit-channel",
    name: "Sunlit Channel",
    band: "sunlit_shallows",
    security: "high",
    shoreDistance: 0.46,
    depth: 16,
    fogColor: 0x073844,
    fogDensity: 0.014,
    waterColor: 0x052c38,
    spawn: { x: -2, y: 3.6, z: 8 },
    beach: {
      id: "channel-spit",
      name: "Channel Spit",
      lightColor: "#7dffb3",
      runwayColor: "#7dffb3",
      nesting: false,
      beach: { x: 8, y: 1.6, z: -30 },
      dock: { x: 8, y: 1.3, z: -21 },
      runwayStart: { x: 8, y: 3.2, z: -5 },
      arch: { x: 8, y: 2.2, z: -19 },
    },
    buoyStation: {
      id: "reef-edge-buoy",
      name: "Reef Edge Buoy",
      position: { x: 18, y: 4.2, z: 22 },
    },
  },
  {
    id: "twilight-shelf",
    name: "Twilight Shelf",
    band: "twilight_dropoff",
    security: "low",
    shoreDistance: 0.62,
    depth: 48,
    fogColor: 0x072838,
    fogDensity: 0.02,
    waterColor: 0x061e2c,
    spawn: { x: 0, y: 5.2, z: 4 },
    buoyStation: {
      id: "shelf-buoy",
      name: "Shelf Buoy Station",
      position: { x: 14, y: 5.4, z: 10 },
    },
  },
  {
    id: "twilight-canyon",
    name: "Twilight Canyon",
    band: "twilight_dropoff",
    security: "low",
    shoreDistance: 0.7,
    depth: 62,
    fogColor: 0x061f30,
    fogDensity: 0.022,
    waterColor: 0x051826,
    spawn: { x: -6, y: 5.6, z: 2 },
    buoyStation: {
      id: "canyon-buoy",
      name: "Canyon Buoy Station",
      position: { x: -16, y: 5.8, z: 12 },
    },
  },
  {
    id: "twilight-wreck",
    name: "Twilight Wreck",
    band: "twilight_dropoff",
    security: "low",
    shoreDistance: 0.76,
    depth: 74,
    fogColor: 0x051a2a,
    fogDensity: 0.024,
    waterColor: 0x041420,
    spawn: { x: 8, y: 5.8, z: 0 },
    buoyStation: {
      id: "wreck-buoy",
      name: "Wreck Buoy Station",
      position: { x: 16, y: 6.0, z: -8 },
    },
  },
  {
    id: "abyss-trench",
    name: "Abyss Trench",
    band: "abyssal_dark_water",
    security: "null",
    shoreDistance: 0.88,
    depth: 140,
    fogColor: 0x020b14,
    fogDensity: 0.03,
    waterColor: 0x020810,
    spawn: { x: 0, y: 7.2, z: 0 },
    guildAnchor: {
      id: "anchor-trench",
      name: "Trench Outpost Anchor",
      position: { x: 12, y: 6.4, z: -10 },
    },
  },
  {
    id: "abyss-vent",
    name: "Abyss Vent",
    band: "abyssal_dark_water",
    security: "null",
    shoreDistance: 0.93,
    depth: 168,
    fogColor: 0x020910,
    fogDensity: 0.032,
    waterColor: 0x01070e,
    spawn: { x: -4, y: 7.4, z: 4 },
    guildAnchor: {
      id: "anchor-vent",
      name: "Vent Outpost Anchor",
      position: { x: -14, y: 6.6, z: 8 },
    },
  },
  {
    id: "abyss-null",
    name: "Abyss Null",
    band: "abyssal_dark_water",
    security: "null",
    shoreDistance: 0.98,
    depth: 196,
    fogColor: 0x01060c,
    fogDensity: 0.034,
    waterColor: 0x01050a,
    spawn: { x: 6, y: 7.6, z: -2 },
    guildAnchor: {
      id: "anchor-null",
      name: "Null Outpost Anchor",
      position: { x: 10, y: 6.8, z: 12 },
    },
  },
];

export const CURRENTS: CurrentDef[] = [
  current("home-reef", "sunlit-garden", { x: -22, y: 3.4, z: 10 }, { x: 20, y: 3.4, z: -8 }, 86),
  current("home-reef", "sunlit-channel", { x: 0, y: 3.4, z: 28 }, { x: -4, y: 3.5, z: -18 }, 94),
  current("sunlit-garden", "sunlit-channel", { x: 22, y: 3.5, z: 6 }, { x: -20, y: 3.5, z: 4 }, 78),
  current("sunlit-channel", "twilight-shelf", { x: 6, y: 3.8, z: 30 }, { x: 0, y: 5.0, z: -24 }, 120),
  current("sunlit-garden", "twilight-canyon", { x: -8, y: 3.6, z: 26 }, { x: 4, y: 5.2, z: -22 }, 128),
  current("twilight-shelf", "twilight-canyon", { x: -24, y: 5.2, z: 2 }, { x: 22, y: 5.4, z: 0 }, 90),
  current("twilight-shelf", "twilight-wreck", { x: 24, y: 5.3, z: -4 }, { x: -20, y: 5.6, z: 6 }, 96),
  current("twilight-canyon", "abyss-trench", { x: 2, y: 5.8, z: 26 }, { x: -6, y: 7.0, z: -20 }, 150),
  current("twilight-wreck", "abyss-vent", { x: 4, y: 6.0, z: 24 }, { x: 8, y: 7.1, z: -18 }, 156),
  current("twilight-wreck", "abyss-null", { x: 18, y: 6.1, z: 18 }, { x: -10, y: 7.3, z: -16 }, 162),
  current("abyss-trench", "abyss-vent", { x: -22, y: 7.1, z: 6 }, { x: 20, y: 7.2, z: -4 }, 110),
  current("abyss-vent", "abyss-null", { x: 22, y: 7.3, z: 2 }, { x: -18, y: 7.4, z: 4 }, 114),
];

function current(
  fromZoneId: string,
  toZoneId: string,
  fromGate: Vec3,
  toGate: Vec3,
  length: number,
): CurrentDef {
  return {
    id: `current-${fromZoneId}-${toZoneId}`,
    fromZoneId,
    toZoneId,
    fromGate,
    toGate,
    length,
  };
}

export const ZONE_BY_ID: Record<string, ZoneDef> = Object.fromEntries(ZONES.map((zone) => [zone.id, zone]));

export function zoneById(zoneId: string): ZoneDef {
  const zone = ZONE_BY_ID[zoneId];
  if (!zone) throw new Error(`Unknown zone ${zoneId}`);
  return zone;
}

export function beaches(): BeachDef[] {
  return ZONES.flatMap((zone) => (zone.beach ? [zone.beach] : []));
}

export function beachById(beachId: string): BeachDef {
  const beach = beaches().find((entry) => entry.id === beachId);
  if (!beach) throw new Error(`Unknown beach ${beachId}`);
  return beach;
}

export function currentsFrom(zoneId: string): CurrentDef[] {
  return CURRENTS.filter((currentDef) => currentDef.fromZoneId === zoneId || currentDef.toZoneId === zoneId);
}

export function findCurrent(fromZoneId: string, toZoneId: string): CurrentDef | undefined {
  return CURRENTS.find(
    (currentDef) =>
      (currentDef.fromZoneId === fromZoneId && currentDef.toZoneId === toZoneId) ||
      (currentDef.fromZoneId === toZoneId && currentDef.toZoneId === fromZoneId),
  );
}

export function currentGate(currentDef: CurrentDef, zoneId: string): Vec3 {
  if (currentDef.fromZoneId === zoneId) return currentDef.fromGate;
  if (currentDef.toZoneId === zoneId) return currentDef.toGate;
  throw new Error(`Current ${currentDef.id} does not touch ${zoneId}`);
}

export function currentDestination(currentDef: CurrentDef, zoneId: string): { zoneId: string; gate: Vec3 } {
  if (currentDef.fromZoneId === zoneId) return { zoneId: currentDef.toZoneId, gate: currentDef.toGate };
  if (currentDef.toZoneId === zoneId) return { zoneId: currentDef.fromZoneId, gate: currentDef.fromGate };
  throw new Error(`Current ${currentDef.id} does not touch ${zoneId}`);
}

export function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function landmarksForZone(zoneId: string): LandmarkDef[] {
  const zone = zoneById(zoneId);
  const landmarks: LandmarkDef[] = [];
  if (zone.beach) {
    landmarks.push({
      id: `${zone.beach.id}-dock`,
      zoneId,
      kind: "beach_dock",
      name: `${zone.beach.name} Dock`,
      position: zone.beach.dock,
      known: true,
    });
    landmarks.push({
      id: `${zone.beach.id}-runway`,
      zoneId,
      kind: "runway_start",
      name: `${zone.beach.name} Runway`,
      position: zone.beach.runwayStart,
      known: true,
    });
    if (zone.beach.nesting) {
      landmarks.push({
        id: `${zone.beach.id}-nest`,
        zoneId,
        kind: "nesting_beach",
        name: zone.beach.name,
        position: zone.beach.beach,
        known: true,
      });
    }
  }
  if (zone.lagoon) {
    landmarks.push({
      id: "home-reef-gap",
      zoneId,
      kind: "reef_gap",
      name: "Barrier Reef Gap",
      position: { x: 0, y: nearSurfaceY(zone, 0, 28), z: 28 },
      known: true,
    });
    landmarks.push({
      id: "home-reef-west",
      zoneId,
      kind: "reef_gap",
      name: "West Reef Passage",
      position: { x: -38, y: nearSurfaceY(zone, -38, -20), z: -20 },
      known: true,
    });
    landmarks.push({
      id: "home-reef-northwest",
      zoneId,
      kind: "reef_gap",
      name: "Northwest Reef Passage",
      position: { x: -38, y: nearSurfaceY(zone, -38, 22), z: 22 },
      known: true,
    });
    landmarks.push({
      id: "home-reef-north",
      zoneId,
      kind: "reef_gap",
      name: "North Gap Approach",
      position: { x: 0, y: nearSurfaceY(zone, 0, 36), z: 36 },
      known: true,
    });
  }
  if (zone.buoyStation) {
    landmarks.push({
      id: zone.buoyStation.id,
      zoneId,
      kind: "buoy_station",
      name: zone.buoyStation.name,
      position: zone.buoyStation.position,
      known: true,
    });
  }
  if (zone.guildAnchor) {
    landmarks.push({
      id: zone.guildAnchor.id,
      zoneId,
      kind: "guild_anchor",
      name: zone.guildAnchor.name,
      position: zone.guildAnchor.position,
      known: true,
    });
  }
  for (const currentDef of currentsFrom(zoneId)) {
    const dest = currentDestination(currentDef, zoneId);
    landmarks.push({
      id: `${currentDef.id}-${zoneId}`,
      zoneId,
      kind: "current_jump",
      name: `Current to ${zoneById(dest.zoneId).name}`,
      position: currentGate(currentDef, zoneId),
      known: true,
    });
  }
  landmarks.push({
    id: `${zoneId}-reef`,
    zoneId,
    kind: "coral_reef",
    name: `${zone.name} Coral Reef`,
    position: coralNodePosition(zone),
    known: true,
  });
  landmarks.push({
    id: `${zoneId}-hunt`,
    zoneId,
    kind: "hunting_ground",
    name: `${zone.name} Hunting Ground`,
    position: { x: -12, y: midDepthY(zone, -12, 12), z: 12 },
    known: true,
  });
  return landmarks;
}

export function landmarkById(landmarkId: string): LandmarkDef | undefined {
  for (const zone of ZONES) {
    const found = landmarksForZone(zone.id).find((landmark) => landmark.id === landmarkId);
    if (found) return found;
  }
  return undefined;
}

export function zoneMap() {
  return {
    zones: ZONES.map((zone) => ({
      id: zone.id,
      name: zone.name,
      band: zone.band,
      security: zone.security,
      shoreDistance: zone.shoreDistance,
      depth: zone.depth,
      beach: zone.beach
        ? {
            id: zone.beach.id,
            name: zone.beach.name,
            lightColor: zone.beach.lightColor,
            runwayColor: zone.beach.runwayColor,
          }
        : null,
      buoyStation: zone.buoyStation ?? null,
      guildAnchor: zone.guildAnchor ?? null,
    })),
    currents: CURRENTS.map((currentDef) => ({
      id: currentDef.id,
      fromZoneId: currentDef.fromZoneId,
      toZoneId: currentDef.toZoneId,
      length: currentDef.length,
    })),
    tiers: [
      { band: "sunlit_shallows", security: "high", zones: ZONES.filter((z) => z.band === "sunlit_shallows").map((z) => z.id) },
      { band: "twilight_dropoff", security: "low", zones: ZONES.filter((z) => z.band === "twilight_dropoff").map((z) => z.id) },
      { band: "abyssal_dark_water", security: "null", zones: ZONES.filter((z) => z.band === "abyssal_dark_water").map((z) => z.id) },
    ],
  };
}

export function securityOrderedByDepth(): boolean {
  const ordered = [...ZONES].sort((a, b) => a.shoreDistance - b.shoreDistance);
  const rank = { high: 0, low: 1, null: 2 };
  for (let i = 1; i < ordered.length; i++) {
    if (rank[ordered[i]!.security] < rank[ordered[i - 1]!.security]) return false;
    if (ordered[i]!.depth < ordered[i - 1]!.depth) return false;
  }
  return (
    ZONES.filter((z) => z.security === "high").length === 3 &&
    ZONES.filter((z) => z.security === "low").length === 3 &&
    ZONES.filter((z) => z.security === "null").length === 3
  );
}

export function insideLagoon(zone: ZoneDef, position: Vec3): boolean {
  if (!zone.lagoon) return true;
  const dx = position.x - zone.lagoon.center.x;
  const dz = position.z - zone.lagoon.center.z;
  return Math.hypot(dx, dz) <= zone.lagoon.radius + 1.5;
}

export function inReefGap(zone: ZoneDef, position: Vec3): boolean {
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

export function clampToZone(zone: ZoneDef, position: Vec3, previous: Vec3): Vec3 {
  const bounded = migratePosition(zone, position, previous);
  const resolved = resolveColliders(zone, bounded, previous);
  const next = clampYToBand(zone, {
    x: Math.max(-ZONE_XZ_LIMIT, Math.min(ZONE_XZ_LIMIT, resolved.x)),
    y: resolved.y,
    z: Math.max(-ZONE_XZ_LIMIT, Math.min(ZONE_XZ_LIMIT, resolved.z)),
  });
  if (!zone.lagoon) return next;
  const wasInside = insideLagoon(zone, previous);
  const nowInside = insideLagoon(zone, next);
  if (wasInside !== nowInside && !inReefGap(zone, next) && !inReefGap(zone, previous)) {
    return previous;
  }
  return next;
}

function hydrateZoneDepths(): void {
  for (const zone of ZONES) {
    zone.spawn = {
      x: zone.spawn.x,
      y: nearSurfaceY(zone, zone.spawn.x, zone.spawn.z),
      z: zone.spawn.z,
    };
    if (zone.beach) {
      zone.beach.beach = {
        ...zone.beach.beach,
        y: nearSeabedY(zone, zone.beach.beach.x, zone.beach.beach.z, 0.8),
      };
      zone.beach.dock = {
        ...zone.beach.dock,
        y: nearSeabedY(zone, zone.beach.dock.x, zone.beach.dock.z, 1.6),
      };
      zone.beach.arch = {
        ...zone.beach.arch,
        y: nearSeabedY(zone, zone.beach.arch.x, zone.beach.arch.z, 2.2),
      };
      zone.beach.runwayStart = {
        ...zone.beach.runwayStart,
        y: nearSurfaceY(zone, zone.beach.runwayStart.x, zone.beach.runwayStart.z),
      };
    }
    if (zone.buoyStation) {
      zone.buoyStation.position = {
        ...zone.buoyStation.position,
        y: nearSurfaceY(zone, zone.buoyStation.position.x, zone.buoyStation.position.z),
      };
    }
    if (zone.guildAnchor) {
      zone.guildAnchor.position = {
        ...zone.guildAnchor.position,
        y: midDepthY(zone, zone.guildAnchor.position.x, zone.guildAnchor.position.z),
      };
    }
  }
  for (const currentDef of CURRENTS) {
    const fromZone = zoneById(currentDef.fromZoneId);
    const toZone = zoneById(currentDef.toZoneId);
    currentDef.fromGate = {
      ...currentDef.fromGate,
      y: gateDepthY(fromZone, currentDef.fromGate.x, currentDef.fromGate.z),
    };
    currentDef.toGate = {
      ...currentDef.toGate,
      y: gateDepthY(toZone, currentDef.toGate.x, currentDef.toGate.z),
    };
  }
}

hydrateZoneDepths();

export function travelTicks(length: number, speed: number): number {
  return Math.max(1, Math.ceil(length / Math.max(0.1, speed)));
}
