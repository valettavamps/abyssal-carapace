import { describe, expect, it } from "vitest";
import {
  HATCHERY_CAPACITY,
  TRAIT_KEYS,
  breedOffspring,
  previewBreedOdds,
  starterHatchery,
  validateFreeBreedingCap,
} from "../src/index.js";

describe("12-pilot hatchery and 2-parent breeding", () => {
  it("starts with pilots across 4 species and room for 12", () => {
    const hatchery = starterHatchery();
    expect(hatchery.pilots.length).toBeGreaterThanOrEqual(4);
    expect(hatchery.pilots.length).toBeLessThan(HATCHERY_CAPACITY);
    const species = new Set(hatchery.pilots.map((p) => p.species));
    expect(species.size).toBe(4);
    for (const pilot of hatchery.pilots) {
      for (const key of TRAIT_KEYS) {
        expect(pilot.traits[key]).toBeGreaterThanOrEqual(1);
        expect(pilot.traits[key]).toBeLessThanOrEqual(10);
        expect(pilot.genome.traits[key].copies).toHaveLength(2);
      }
      expect(validateFreeBreedingCap(pilot).ok).toBe(true);
    }
  });

  it("previews 2-parent inheritance odds", () => {
    const hatchery = starterHatchery();
    const odds = previewBreedOdds(hatchery.pilots[0]!, hatchery.pilots[2]!);
    expect(odds.mutationChance).toBeCloseTo(0.08);
    expect(odds.traits.harvest.min).toBeGreaterThanOrEqual(1);
    expect(odds.traits.harvest.max).toBeLessThanOrEqual(10);
    expect(odds.traits.harvest.hiddenGeneChance).toBeGreaterThanOrEqual(0);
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
    expect(offspring.genome.signatureId).toBe(a.genome.signatureId);
    for (const key of TRAIT_KEYS) {
      expect(offspring.traits[key]).toBeGreaterThanOrEqual(1);
      expect(offspring.traits[key]).toBeLessThanOrEqual(10);
      expect(offspring.genome.traits[key].copies).toHaveLength(2);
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
