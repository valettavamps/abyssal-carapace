import { describe, expect, it } from "vitest";
import { cargoCapacity, carrierSpeed, createPlayer, deriveStats, maxHullFor, miningRate, toGameplayStats } from "../src/index.js";

describe("AC-6 type isolation", () => {
  it("refuses to pass a full player or cosmetics into stat functions", () => {
    const player = createPlayer("ac6-brand", 0);
    const stats = toGameplayStats(player);
    expect(deriveStats(stats, miningRate(stats)).speed).toBeGreaterThan(0);
    expect(maxHullFor(stats)).toBeGreaterThan(0);

    if (false as boolean) {
      // @ts-expect-error cosmetics and wallet-bearing player state cannot reach cargoCapacity
      cargoCapacity(player);
      // @ts-expect-error cosmetics and wallet-bearing player state cannot reach carrierSpeed
      carrierSpeed(player);
      // @ts-expect-error cosmetics cannot reach deriveStats
      deriveStats(player, 1);
      // @ts-expect-error cosmetics cannot reach miningRate
      miningRate(player);
      // @ts-expect-error cosmetics cannot reach maxHullFor
      maxHullFor(player);
    }
    expect(true).toBe(true);
  });
});
