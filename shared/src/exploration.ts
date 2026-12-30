import { midDepthY, nearSeabedY } from "./depth.js";
import { createRng } from "./rng.js";
import { ZONES, distance, landmarksForZone, zoneById, type LandmarkDef, type Vec3 } from "./world.js";

export type AnomalyKind = "uncharted_reef" | "sunken_wreck" | "hunting_pocket";

export interface AnomalyDef {
  id: string;
  zoneId: string;
  kind: AnomalyKind;
  name: string;
  position: Vec3;
  dropsManual: boolean;
}

export interface Bookmark {
  id: string;
  name: string;
  zoneId: string;
  position: Vec3;
  anomalyId: string | null;
  ownerId: string;
  guildId: string | null;
  scope: "personal" | "guild";
  createdAt: number;
}

export interface OverviewEntry {
  id: string;
  kind: string;
  name: string;
  position: Vec3;
  source: "landmark" | "anomaly" | "bookmark";
}

const KIND_CYCLE: AnomalyKind[] = ["uncharted_reef", "sunken_wreck", "hunting_pocket"];

export function anomaliesForZone(zoneId: string): AnomalyDef[] {
  const zoneIndex = Math.max(0, ZONES.findIndex((zone) => zone.id === zoneId));
  const zone = zoneById(zoneId);
  const rng = createRng(0xaC3_0001 + zoneIndex * 97);
  return KIND_CYCLE.map((kind) => {
    const angle = rng() * Math.PI * 2;
    const radius = 12 + rng() * 10;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y =
      kind === "hunting_pocket" ? midDepthY(zone, x, z) : nearSeabedY(zone, x, z, kind === "sunken_wreck" ? 2.2 : 3.4);
    return {
      id: `${zoneId}-anomaly-${kind}`,
      zoneId,
      kind,
      name:
        kind === "uncharted_reef"
          ? "Uncharted Rich Reef"
          : kind === "sunken_wreck"
            ? "Sunken Wreck"
            : "Hidden Hunting Pocket",
      position: { x, y, z },
      dropsManual: kind === "sunken_wreck",
    };
  });
}

export function anomalyById(anomalyId: string): AnomalyDef | undefined {
  for (const zone of ZONES) {
    const found = anomaliesForZone(zone.id).find((anomaly) => anomaly.id === anomalyId);
    if (found) return found;
  }
  return undefined;
}

export function defaultOverview(zoneId: string, bookmarks: Bookmark[] = []): OverviewEntry[] {
  const landmarks = landmarksForZone(zoneId).filter((landmark) => landmark.known);
  const visibleBookmarks = bookmarks.filter((bookmark) => bookmark.zoneId === zoneId);
  return [
    ...landmarks.map(landmarkEntry),
    ...visibleBookmarks.map(bookmarkEntry),
  ];
}

export function overviewWithDiscoveries(
  zoneId: string,
  discoveredIds: string[],
  bookmarks: Bookmark[] = [],
): OverviewEntry[] {
  const discovered = anomaliesForZone(zoneId).filter((anomaly) => discoveredIds.includes(anomaly.id));
  return [
    ...defaultOverview(zoneId, bookmarks),
    ...discovered.map((anomaly) => ({
      id: anomaly.id,
      kind: anomaly.kind,
      name: anomaly.name,
      position: anomaly.position,
      source: "anomaly" as const,
    })),
  ];
}

export function sweepAnomalies(
  zoneId: string,
  scannerLaunched: boolean,
  scanRange = 999,
  origin: Vec3 = { x: 0, y: 0, z: 0 },
): string[] {
  if (!scannerLaunched) throw new Error("Launch the Recon Scanner before sweeping");
  return anomaliesForZone(zoneId)
    .filter((anomaly) => distance(anomaly.position, origin) <= scanRange + 12)
    .map((anomaly) => anomaly.id);
}

function landmarkEntry(landmark: LandmarkDef): OverviewEntry {
  return {
    id: landmark.id,
    kind: landmark.kind,
    name: landmark.name,
    position: landmark.position,
    source: "landmark",
  };
}

function bookmarkEntry(bookmark: Bookmark): OverviewEntry {
  return {
    id: bookmark.id,
    kind: "bookmark",
    name: bookmark.name,
    position: bookmark.position,
    source: "bookmark",
  };
}
