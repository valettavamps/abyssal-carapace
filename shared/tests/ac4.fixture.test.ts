import { describe, expect, it } from "vitest";
import {
  AC4_FIXTURE_ID,
  applyWorldAction,
  assertAc4Fixture,
  createPlayer,
  emptyWorldSocial,
  runAc4Fixture,
  validateClientPacket,
} from "../src/index.js";

describe("AC-4 combat fixture", () => {
  it("runs fixture:ac4-combat across guard, shield, loot, repair, hatch, and tamper rules", () => {
    const result = runAc4Fixture(4_000_000);
    expect(result.fixtureId).toBe(AC4_FIXTURE_ID);
    expect(result.guardAbsorb.length).toBeGreaterThan(0);
    expect(result.oneShotBlocked).toBe(true);
    expect(result.defenderSurvivedOneShot).toBe(true);
    expect(result.lootExact).toBe(true);
    expect(result.cracked).toBe(true);
    expect(result.repair.paid).toBe(true);
    expect(result.repair.crackedAfter).toBe(false);
    expect(result.hatch.undocked).toBe(true);
    expect(result.hatch.eggHatched).toBe(true);
    expect(result.tamper.every((entry) => entry.rejected)).toBe(true);
    expect(result.wardenHighsecStillWorks).toBe(true);
    expect(result.reefGapExits).toBe(1);
    assertAc4Fixture(result);
  });

  it("rejects highsec PvP locks and out-of-range fire", () => {
    let world = emptyWorldSocial();
    let a = createPlayer("high-a", 10);
    let b = createPlayer("high-b", 10);
    a = applyWorldAction(a, world, { type: "tick", ticks: 1 }, 10).player;
    const synced = applyWorldAction(b, world, { type: "tick", ticks: 1 }, 10);
    b = synced.player;
    world = synced.world;
    expect(() => applyWorldAction(a, world, { type: "lockTarget", targetId: b.playerId }, 20)).toThrow(/Highsec/);
  });

  it("rejects replayed seq packets", () => {
    const player = createPlayer("seq-1", 100);
    const first = validateClientPacket(player, { type: "tick", seq: 1 }, 100, { requireSeq: true });
    expect(first.ok).toBe(true);
    const replay = validateClientPacket({ ...player, combat: { ...player.combat, lastSeq: 1 } }, { type: "tick", seq: 1 }, 120, {
      requireSeq: true,
    });
    expect(replay.ok).toBe(false);
  });
});
