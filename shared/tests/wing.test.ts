import { describe, expect, it } from "vitest";
import { applyAction, createPlayer, droneWingCap } from "../src/index.js";

describe("Drone Handling active wing cap", () => {
  it("scales from 5 to 20 with 5 + 3 * level", () => {
    expect([0, 1, 2, 3, 4, 5].map((level) => droneWingCap(level))).toEqual([5, 8, 11, 14, 17, 20]);
  });

  it("starts at a cap of 5 and allows the five Gate 1 roles", () => {
    let player = createPlayer("wing", 0);
    expect(droneWingCap(player.skills.levels.drone_operation ?? 0)).toBe(5);
    for (const role of ["miner", "missile", "ewar", "scanner", "guard"] as const) {
      player = applyAction(player, { type: "launchDrone", role }, 1);
    }
    expect(Object.values(player.drones).every((drone) => drone.status !== "docked")).toBe(true);
  });
});
