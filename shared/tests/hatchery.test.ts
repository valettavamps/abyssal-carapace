import { describe, expect, it } from "vitest";
import {
  HATCHERY_CAPACITY,
  breedOffspring,
  previewBreedOdds,
  starterHatchery,
} from "../src/index.js";

describe("12-pilot hatchery and 2-parent breeding", () => {
  it("starts with pilots across 4 species and room for 12", () => {
    const hatchery = starterHatchery();
    expect(hatchery.pilots.length).toBeGreaterThanOrEqual(4);
    expect(hatchery.pilots.length).toBeLessThan(HATCHERY_CAPACITY);
    const species = new Set(hatchery.pilots.map((p) => p.species));
    expect(species.size).toBe(4);
    for (const pilot of hatchery.pilots) {
      expect(pilot.traits.harvest).toBeGreaterThanOrEqual(1);
      expect(pilot.traits.carapace).toBeGreaterThanOrEqual(1);
      expect(pilot.traits.pulse).toBeGreaterThanOrEqual(1);
    }
  });

  it("previews 2-parent inheritance odds", () => {
    const hatchery = starterHatchery();
    const odds = previewBreedOdds(hatchery.pilots[0]!, hatchery.pilots[2]!);
    expect(odds.traits.harvest.parentA).toBeCloseTo(0.45);
    expect(odds.traits.harvest.mutation).toBeCloseTo(0.1);
    const speciesSum = Object.values(odds.species).reduce((a, b) => a + b, 0);
    expect(speciesSum).toBeCloseTo(1);
  });

  it("produces one offspring with inherited traits from the two parents", () => {
    const hatchery = starterHatchery();
    const a = hatchery.pilots[0]!;
    const b = hatchery.pilots[1]!;
    const { offspring, hatchery: next } = breedOffspring(hatchery, a.id, b.id, 42);
    expect(next.pilots).toHaveLength(hatchery.pilots.length + 1);
    expect(offspring.parentIds).toEqual([a.id, b.id]);
    expect(offspring.generation).toBe(2);
    for (const key of ["harvest", "carapace", "pulse"] as const) {
      const value = offspring.traits[key];
      const allowed = new Set([
        a.traits[key],
        b.traits[key],
        a.traits[key] - 1,
        a.traits[key] + 1,
        b.traits[key] - 1,
        b.traits[key] + 1,
      ]);
      expect(allowed.has(value)).toBe(true);
    }
  });

  it("refuses breeding when the hatchery already holds 12 pilots", () => {
    let hatchery = starterHatchery();
    let seed = 1;
    while (hatchery.pilots.length < HATCHERY_CAPACITY) {
      hatchery = breedOffspring(hatchery, hatchery.pilots[0]!.id, hatchery.pilots[1]!.id, seed++).hatchery;
    }
    expect(hatchery.pilots).toHaveLength(12);
    expect(() => breedOffspring(hatchery, hatchery.pilots[0]!.id, hatchery.pilots[1]!.id, 99)).toThrow(
      /full/,
    );
  });
});
