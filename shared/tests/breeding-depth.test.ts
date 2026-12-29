import { describe, expect, it } from "vitest";
import {
  BREEDING_DEPTH_FIXTURE_ID,
  assertBreedingDepthFixture,
  migrateLegacyPlayer,
  preAddendumDSave,
  runBreedingDepthFixture,
  validateFreeBreedingCap,
} from "../src/index.js";

describe("Addendum D breeding depth", () => {
  it("runs fixture:breeding-depth across AC-2d through AC-2h", () => {
    const result = runBreedingDepthFixture();
    expect(result.fixtureId).toBe(BREEDING_DEPTH_FIXTURE_ID);
    assertBreedingDepthFixture(result);
  });

  it("migrates a pre-Addendum-D save once and stays stable", () => {
    const legacy = preAddendumDSave("legacy-1");
    const first = migrateLegacyPlayer(legacy, 800);
    expect(first.hatchery.pilots).toHaveLength(legacy.hatchery.pilots.length);
    expect(first.hatchery.pilots[0]?.traits.harvest).toBe(6);
    expect(first.hatchery.pilots[0]?.genome.traits.haul.copies).toHaveLength(2);
    const second = migrateLegacyPlayer(first, 900);
    expect(second.hatchery.pilots).toEqual(first.hatchery.pilots);
  });

  it("rejects genomes outside the free-breeding cap", () => {
    const player = migrateLegacyPlayer(preAddendumDSave("cap-1"), 10);
    const pilot = player.hatchery.pilots[0]!;
    expect(validateFreeBreedingCap(pilot).ok).toBe(true);
    const forged = {
      ...pilot,
      traits: { ...pilot.traits, harvest: 12 },
      genome: { ...pilot.genome, signatureId: "chamber-echo" },
    };
    expect(validateFreeBreedingCap(forged).reasons.length).toBeGreaterThan(0);
    expect(validateFreeBreedingCap(forged).ok).toBe(false);
  });
});
