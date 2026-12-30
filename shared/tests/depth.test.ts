import { describe, expect, it } from "vitest";
import {
  CAMERA_DRAG_THRESHOLD_PX,
  DEPTH_VERSION,
  applyWorldAction,
  clampCameraY,
  clampToZone,
  collidersForZone,
  coralNodePosition,
  createPlayer,
  currentGate,
  depthBand,
  emptyWorldSocial,
  findCurrent,
  isCameraDrag,
  migratePosition,
  normalizePlayer,
  orbitPoint,
  seafloorHeight,
  sweepAnomalies,
  tickPlayer,
  validateClientPacket,
  zoneById,
  WATER_SURFACE_Y,
} from "../src/index.js";

describe("first-class ocean depth", () => {
  it("gives deeper zones a deeper surface-to-seabed band", () => {
    const home = zoneById("home-reef");
    const abyss = zoneById("abyss-null");
    const homeBand = depthBand(home, 0, 6);
    const abyssBand = depthBand(abyss, 0, 0);
    expect(homeBand.ceiling).toBeLessThan(WATER_SURFACE_Y);
    expect(abyssBand.ceiling - abyssBand.floor).toBeGreaterThan(homeBand.ceiling - homeBand.floor + 80);
    expect(seafloorHeight(abyss, 0, 0)).toBeLessThan(seafloorHeight(home, 0, 6) - 80);
  });

  it("clamps climb and dive to the ceiling and floor", () => {
    const zone = zoneById("twilight-shelf");
    const band = depthBand(zone, 0, 4);
    const previous = { x: 0, y: (band.floor + band.ceiling) / 2, z: 4 };
    const climbed = clampToZone(zone, { x: 0, y: band.ceiling + 20, z: 4 }, previous);
    const dove = clampToZone(zone, { x: 0, y: band.floor - 20, z: 4 }, previous);
    expect(climbed.y).toBeLessThanOrEqual(band.ceiling + 1e-6);
    expect(dove.y).toBeGreaterThanOrEqual(band.floor - 1e-6);
  });

  it("accepts a finite climb and rejects NaN or out-of-band packets", () => {
    const player = createPlayer("depth-validate", 1000);
    const band = depthBand(zoneById(player.zoneId), player.position.x, player.position.z);
    const climbY = Math.min(band.ceiling, player.position.y + 0.8);
    const ok = validateClientPacket(player, { type: "setPosition", position: { ...player.position, y: climbY } }, 1300);
    expect(ok.ok).toBe(true);
    const nan = validateClientPacket(
      player,
      { type: "setPosition", position: { x: player.position.x, y: Number.NaN, z: player.position.z } },
      1300,
    );
    expect(nan.ok).toBe(false);
    const high = validateClientPacket(
      player,
      { type: "setPosition", position: { ...player.position, y: WATER_SURFACE_Y + 4 } },
      1300,
    );
    expect(high.ok).toBe(false);
    if (!high.ok) expect(high.code).toBe("out_of_band");
  });

  it("orbits at the target depth in 3D", () => {
    const target = { x: 4, y: -18, z: -3 };
    let position = { x: 16, y: -8, z: -3 };
    for (let i = 0; i < 18; i++) {
      position = orbitPoint(position, target, 12, 10, 1, 1);
    }
    expect(position.y).toBeLessThan(-12);
    expect(Math.hypot(position.x - target.x, position.z - target.z)).toBeGreaterThan(6);
    expect(Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z)).toBeGreaterThan(6);
  });

  it("sweeps anomalies from the carrier in 3D", () => {
    const player = createPlayer("depth-scan", 10);
    const fromCarrier = sweepAnomalies("home-reef", true, 36, player.position);
    const fromFar = sweepAnomalies("home-reef", true, 4, { x: 40, y: player.position.y, z: 40 });
    expect(fromCarrier.length).toBeGreaterThan(0);
    expect(fromFar.length).toBeLessThan(fromCarrier.length);
  });

  it("blocks swimming over the lagoon reef except through the gap", () => {
    const zone = zoneById("home-reef");
    const inside = { x: 0, y: zone.spawn.y, z: 0 };
    const overWall = { x: 0, y: zone.spawn.y, z: -38 };
    const blocked = clampToZone(zone, overWall, inside);
    expect(blocked.z).toBeGreaterThan(-30);
    const overTop = clampToZone(zone, { x: 0, y: WATER_SURFACE_Y - 0.7, z: -38 }, inside);
    expect(Math.hypot(overTop.x, overTop.z + 2)).toBeLessThan(32);
    const gapInside = { x: 0, y: zone.spawn.y, z: 26 };
    const gapOutside = clampToZone(zone, { x: 0, y: zone.spawn.y, z: 34 }, gapInside);
    expect(gapOutside.z).toBeGreaterThan(30);
    expect(collidersForZone(zone).some((collider) => collider.id.startsWith("reef-wall-"))).toBe(true);
  });

  it("pushes the carrier out of a reef sphere so you go around it", () => {
    const zone = zoneById("sunlit-garden");
    const node = coralNodePosition(zone);
    const previous = { x: node.x + 8, y: node.y, z: node.z };
    const pushed = clampToZone(zone, { ...node }, previous);
    expect(Math.hypot(pushed.x - node.x, pushed.y - node.y, pushed.z - node.z)).toBeGreaterThan(4);
  });

  it("places current gates at real zone depths", () => {
    const twilight = zoneById("twilight-shelf");
    const abyss = zoneById("abyss-trench");
    const twilightGate = currentGate(findCurrent("sunlit-channel", "twilight-shelf")!, "twilight-shelf");
    const abyssGate = currentGate(findCurrent("twilight-canyon", "abyss-trench")!, "abyss-trench");
    expect(twilightGate.y).toBeLessThan(twilight.spawn.y + 0.2);
    expect(abyssGate.y).toBeLessThan(abyss.spawn.y - 8);
  });

  it("migrates old saves into the depth band once and keeps state", () => {
    const created = createPlayer("depth-migrate", 50);
    const legacy = {
      ...created,
      depthVersion: 0,
      position: { x: 3, y: 3.2, z: 4 },
      velocity: undefined as unknown as typeof created.velocity,
    };
    const once = normalizePlayer(legacy, 60);
    const twice = normalizePlayer(once, 70);
    expect(once.depthVersion).toBe(DEPTH_VERSION);
    expect(once.coralOre).toBe(created.coralOre);
    expect(once.hatchery.pilots).toHaveLength(created.hatchery.pilots.length);
    expect(twice.position).toEqual(once.position);
    const abyss = migratePosition(zoneById("abyss-null"), { x: 2, y: 7.6, z: -2 }, created.position);
    const band = depthBand(zoneById("abyss-null"), 2, -2);
    expect(abyss.y).toBeGreaterThanOrEqual(band.floor);
    expect(abyss.y).toBeLessThanOrEqual(band.ceiling);
  });

  it("keeps launched drones on a server position and requires mining range", () => {
    let player = createPlayer("depth-drone", 100);
    player = applyWorldAction(player, emptyWorldSocial(), { type: "launchDrone", role: "miner" }, 100).player;
    expect(player.drones.miner.position).toBeTruthy();
    const node = coralNodePosition(zoneById("home-reef"));
    player = { ...player, position: { x: -30, y: player.position.y, z: 30 } };
    expect(() => applyWorldAction(player, emptyWorldSocial(), { type: "assignMiner" }, 120)).toThrow(/coral node/);
    player = { ...player, position: { ...node } };
    player = applyWorldAction(player, emptyWorldSocial(), { type: "assignMiner" }, 140).player;
    expect(player.mining.active).toBe(true);
    const ticked = tickPlayer(player, 1140, emptyWorldSocial());
    expect(ticked.player.drones.miner.position).toBeTruthy();
  });

  it("clamps the camera between surface and seabed and uses a drag threshold", () => {
    const zone = zoneById("abyss-trench");
    expect(clampCameraY(zone, 0, 0, 40)).toBeLessThan(WATER_SURFACE_Y);
    expect(clampCameraY(zone, 0, 0, -400)).toBeGreaterThan(seafloorHeight(zone, 0, 0));
    expect(isCameraDrag(2, 2)).toBe(false);
    expect(isCameraDrag(CAMERA_DRAG_THRESHOLD_PX, 0)).toBe(true);
  });
});
