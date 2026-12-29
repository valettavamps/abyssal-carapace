import { describe, expect, it } from "vitest";
import {
  applyAction,
  cargoCapacity,
  carrierSpeed,
  createPlayer,
  injectManual,
  toGameplayStats,
} from "../src/index.js";

describe("4 modular bays, cargo pods, and loaded-hauler speed", () => {
  it("starts with 4 drone bays", () => {
    const player = createPlayer("p1", 0);
    expect(player.bays).toHaveLength(4);
    expect(player.bays.every((b) => b.fitting === "drone")).toBe(true);
  });

  it("requires the Hauling manual before fitting an External Cargo Pod", () => {
    const player = createPlayer("p1", 0);
    expect(() => applyAction(player, { type: "fitBay", bayIndex: 3, fitting: "cargo_pod" }, 1)).toThrow(
      /Hauling/,
    );
  });

  it("fitting a cargo pod raises capacity and lowers speed; load adds more penalty", () => {
    let player = createPlayer("p1", 0);
    player = applyAction(player, { type: "claimStarter" }, 1);
    const hauling = player.skills.manuals.find((m) => m.treeId === "hauling_cargo")!;
    player = {
      ...player,
      skills: injectManual(player.skills, hauling.id),
    };
    const baseCap = cargoCapacity(toGameplayStats(player));
    const baseSpeed = carrierSpeed(toGameplayStats(player));
    player = applyAction(player, { type: "fitBay", bayIndex: 3, fitting: "cargo_pod" }, 2);
    expect(cargoCapacity(toGameplayStats(player))).toBe(baseCap + 90);
    expect(carrierSpeed(toGameplayStats(player))).toBeLessThan(baseSpeed);
    const unloaded = carrierSpeed(toGameplayStats(player));
    player = { ...player, coralOre: cargoCapacity(toGameplayStats(player)) };
    expect(carrierSpeed(toGameplayStats(player))).toBeLessThan(unloaded);
  });
});
