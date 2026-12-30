import { describe, expect, it } from "vitest";
import { applyAction, cargoCapacity, coralNodePosition, createPlayer, toGameplayStats, zoneById } from "../src/index.js";

describe("coral-reef mining", () => {
  it("harvests ore over elapsed server time up to cargo capacity", () => {
    let player = createPlayer("miner", 0);
    player = { ...player, position: { ...coralNodePosition(zoneById("home-reef")) } };
    player = applyAction(player, { type: "launchDrone", role: "miner" }, 1000);
    player = applyAction(player, { type: "assignMiner" }, 1000);
    expect(player.mining.active).toBe(true);
    player = applyAction(player, { type: "setPosition", position: player.position }, 4000);
    expect(player.coralOre).toBeGreaterThan(5);
    const cap = cargoCapacity(toGameplayStats(player));
    player = applyAction(player, { type: "setPosition", position: player.position }, 1_000_000);
    expect(player.coralOre).toBe(cap);
    expect(player.mining.active).toBe(false);
  });
});
