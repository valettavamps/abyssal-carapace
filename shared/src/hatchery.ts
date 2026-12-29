import {
  HATCHERY_CAPACITY,
  MUTATION_CHANCE,
  SPECIES_LABELS,
  TRAIT_MAX,
  TRAIT_MIN,
} from "./constants.js";
import { createRng, pickIndex } from "./rng.js";
import type { BreedOdds, HatcheryState, Pilot, Species, TraitKey, Traits } from "./types.js";
import { SPECIES, TRAIT_KEYS } from "./types.js";

const PILOT_NAMES = [
  "Nacre",
  "Brine",
  "Kelp",
  "Rook",
  "Pearl",
  "Tide",
  "Silt",
  "Lumen",
  "Barnacle",
  "Echo",
  "Drift",
  "Abyss",
];

export function clampTrait(value: number): number {
  return Math.max(TRAIT_MIN, Math.min(TRAIT_MAX, Math.round(value)));
}

export function makeTraits(harvest: number, carapace: number, pulse: number): Traits {
  return {
    harvest: clampTrait(harvest),
    carapace: clampTrait(carapace),
    pulse: clampTrait(pulse),
  };
}

export function starterHatchery(): HatcheryState {
  const seeds: Array<[Species, Traits]> = [
    ["snail", makeTraits(6, 3, 4)],
    ["snail", makeTraits(5, 4, 3)],
    ["hermit_crab", makeTraits(3, 6, 4)],
    ["nautilus", makeTraits(3, 4, 7)],
    ["scallop_clam", makeTraits(4, 5, 6)],
    ["scallop_clam", makeTraits(2, 7, 5)],
  ];
  const pilots: Pilot[] = seeds.map(([species, traits], i) => ({
    id: `pilot-${i + 1}`,
    name: `${PILOT_NAMES[i]} ${SPECIES_LABELS[species]}`,
    species,
    traits,
    generation: 1,
    parentIds: null,
  }));
  return { pilots, nextPilotSeq: pilots.length + 1 };
}

export function previewBreedOdds(parentA: Pilot, parentB: Pilot): BreedOdds {
  const species = {} as Record<Species, number>;
  for (const s of SPECIES) species[s] = 0;
  if (parentA.species === parentB.species) {
    species[parentA.species] = 1;
  } else {
    species[parentA.species] = 0.5;
    species[parentB.species] = 0.5;
  }

  const traits = {} as BreedOdds["traits"];
  for (const key of TRAIT_KEYS) {
    const a = parentA.traits[key];
    const b = parentB.traits[key];
    const inheritExpected = 0.5 * a + 0.5 * b;
    const mutationExpected = inheritExpected; // mutation is ±1 around inherited roll
    traits[key] = {
      parentA: 0.45,
      parentB: 0.45,
      mutation: MUTATION_CHANCE,
      expected: (1 - MUTATION_CHANCE) * inheritExpected + MUTATION_CHANCE * mutationExpected,
    };
  }
  return { species, traits };
}

export function inheritTrait(a: number, b: number, rng: () => number): number {
  const roll = rng();
  let value: number;
  if (roll < 0.45) value = a;
  else if (roll < 0.9) value = b;
  else {
    const base = rng() < 0.5 ? a : b;
    value = base + (rng() < 0.5 ? -1 : 1);
  }
  return clampTrait(value);
}

export function breedOffspring(
  hatchery: HatcheryState,
  parentAId: string,
  parentBId: string,
  seed: number,
): { hatchery: HatcheryState; offspring: Pilot } {
  if (parentAId === parentBId) throw new Error("Select two distinct parents");
  if (hatchery.pilots.length >= HATCHERY_CAPACITY) throw new Error("Hatchery is full (12 pilots)");
  const parentA = hatchery.pilots.find((p) => p.id === parentAId);
  const parentB = hatchery.pilots.find((p) => p.id === parentBId);
  if (!parentA || !parentB) throw new Error("Parent pilot not found");

  const rng = createRng(seed);
  const species: Species =
    parentA.species === parentB.species
      ? parentA.species
      : rng() < 0.5
        ? parentA.species
        : parentB.species;

  const traits = {} as Traits;
  for (const key of TRAIT_KEYS) {
    traits[key] = inheritTrait(parentA.traits[key], parentB.traits[key], rng);
  }

  const seq = hatchery.nextPilotSeq;
  const offspring: Pilot = {
    id: `pilot-${seq}`,
    name: `${PILOT_NAMES[pickIndex(rng, PILOT_NAMES.length)]} ${SPECIES_LABELS[species]}`,
    species,
    traits,
    generation: Math.max(parentA.generation, parentB.generation) + 1,
    parentIds: [parentA.id, parentB.id],
  };

  return {
    offspring,
    hatchery: {
      pilots: [...hatchery.pilots, offspring],
      nextPilotSeq: seq + 1,
    },
  };
}

export function traitTotal(traits: Traits): number {
  return TRAIT_KEYS.reduce((sum, key: TraitKey) => sum + traits[key], 0);
}
