import { describe, expect, it } from "vitest";
import {
  AC6_FIXTURE_ID,
  applyWorldAction,
  assertAc6Fixture,
  cargoCapacity,
  carrierSpeed,
  createPlayer,
  deriveStats,
  emptyWorldSocial,
  parseCosmeticSkinPayload,
  runAc6Fixture,
  toGameplayStats,
  validateClientPacket,
} from "../src/index.js";

describe("fixture:ac6-zero-p2w", () => {
  it("keeps skinned and unskinned gameplay fields identical and rejects smuggled stats", () => {
    const result = runAc6Fixture();
    expect(result.fixtureId).toBe(AC6_FIXTURE_ID);
    expect(result.zeroDifferences).toBe(true);
    expect(result.differences).toEqual([]);
    expect(result.smuggleRejected.rejected).toBe(true);
    expect(result.smuggleRejected.code).toBe("smuggled_skin_stats");
    expect(result.slotsSkinned).toBe(5);
    expect(result.statViewOmitsCosmetics).toBe(true);
    assertAc6Fixture(result);
  });

  it("computes stats from a branded gameplay view that cannot include cosmetics", () => {
    const player = createPlayer("ac6-types", 0);
    const view = toGameplayStats(player);
    expect(view.statsKind).toBe("coratide-gameplay");
    expect("cosmetics" in view).toBe(false);
    const derived = deriveStats(view, 3.4);
    expect(derived.speed).toBe(carrierSpeed(view));
    expect(derived.cargoCapacity).toBe(cargoCapacity(view));
    expect(() =>
      parseCosmeticSkinPayload({
        skinId: "abyss-ember",
        slot: "carapace",
        color: "#ff6a3d",
        patternId: "ember-scale",
        shield: 999,
      }),
    ).toThrow(/smuggled gameplay fields/);
  });

  it("rejects grantSkin packets that add combat modifiers", () => {
    const player = createPlayer("ac6-packet", 1);
    const check = validateClientPacket(
      player,
      {
        type: "grantSkin",
        skin: { skinId: "violet-pulse", slot: "drone", color: "#b56bff", patternId: "pulse-ring", trainingRate: 2 },
      },
      1,
    );
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.code).toBe("smuggled_skin_stats");
  });

  it("stores granted cosmetics separately from skills and bays", () => {
    let player = createPlayer("ac6-store", 10);
    const before = toGameplayStats(player);
    player = applyWorldAction(
      player,
      emptyWorldSocial(),
      { type: "grantSkin", skinId: "abyss-ember", slot: "carapace", color: "#ff6a3d", patternId: "ember-scale" },
      10,
    ).player;
    expect(player.cosmetics.carapace?.skinId).toBe("abyss-ember");
    expect(carrierSpeed(toGameplayStats(player))).toBe(carrierSpeed(before));
    expect(player.bays).toEqual(createPlayer("ac6-store", 10).bays);
  });
});
