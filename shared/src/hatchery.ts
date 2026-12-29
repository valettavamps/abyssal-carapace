import { SPECIES_LABELS } from "./constants.js";
import {
  INHERITANCE,
  MUTATION,
  SIGNATURE_TRAITS,
  SPECIES_BASELINES,
} from "./breeding-systems.js";
import {
  applyMinorMutation,
  baselineTraits,
  clampTrait,
  expressTrait,
  expressTraits,
  hiddenGenePresent,
  inheritTraitGenome,
  makePilotGenome,
  normalizeCopies,
  pickMutationTrait,
  traitsFromLegacy,
} from "./genome.js";
import { createRng, pickIndex } from "./rng.js";
import type { BreedOdds, HatcheryState, Pilot, PilotGenome, Species, TraitKey, Traits } from "./types.js";
import { SPECIES, TRAIT_KEYS } from "./types.js";
import { HATCHERY_CAPACITY } from "./constants.js";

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

export { clampTrait };

export function makeTraits(harvest: number, carapace: number, pulse: number, species: Species = "snail"): Traits {
  return traitsFromLegacy(species, harvest, carapace, pulse);
}

function makeStarterPilot(id: string, name: string, species: Species, harvest: number, carapace: number, pulse: number): Pilot {
  const traits = traitsFromLegacy(species, harvest, carapace, pulse);
  const genome = makePilotGenome(species, traits);
  return {
    id,
    name,
    species,
    traits: expressTraits(genome),
    genome,
    generation: 1,
    parentIds: null,
  };
}

export function starterHatchery(): HatcheryState {
  const seeds: Array<[Species, number, number, number]> = [
    ["snail", 6, 3, 4],
    ["snail", 5, 4, 3],
    ["hermit_crab", 3, 6, 4],
    ["nautilus", 3, 4, 7],
    ["scallop_clam", 4, 5, 6],
    ["scallop_clam", 2, 7, 5],
  ];
  const pilots: Pilot[] = seeds.map(([species, harvest, carapace, pulse], i) =>
    makeStarterPilot(`pilot-${i + 1}`, `${PILOT_NAMES[i]} ${SPECIES_LABELS[species]}`, species, harvest, carapace, pulse),
  );
  return { pilots, nextPilotSeq: pilots.length + 1, breedingDepthVersion: 1 };
}

function speciesOdds(parentA: Pilot, parentB: Pilot): Record<Species, number> {
  const species = {} as Record<Species, number>;
  for (const s of SPECIES) species[s] = 0;
  if (parentA.species === parentB.species) {
    species[parentA.species] = 1;
  } else {
    species[parentA.species] = INHERITANCE.crossSpeciesChance;
    species[parentB.species] = INHERITANCE.crossSpeciesChance;
  }
  return species;
}

function traitOutcomes(parentA: Pilot, parentB: Pilot, key: TraitKey): Array<{ expressed: number; hidden: boolean; chance: number }> {
  const outcomes: Array<{ expressed: number; hidden: boolean; chance: number }> = [];
  const chance = INHERITANCE.pickCopyChance * INHERITANCE.pickCopyChance;
  for (const copyA of parentA.genome.traits[key].copies) {
    for (const copyB of parentB.genome.traits[key].copies) {
      const inherited = { copies: normalizeCopies(copyA, copyB) };
      outcomes.push({
        expressed: expressTrait(inherited),
        hidden: hiddenGenePresent(inherited),
        chance,
      });
    }
  }
  return outcomes;
}

export function previewBreedOdds(parentA: Pilot, parentB: Pilot): BreedOdds {
  const species = speciesOdds(parentA, parentB);
  const signature = {} as BreedOdds["signature"];
  for (const s of SPECIES) {
    signature[s] = { id: SIGNATURE_TRAITS[s].id, name: SIGNATURE_TRAITS[s].name, chance: species[s] };
  }
  const traits = {} as BreedOdds["traits"];
  for (const key of TRAIT_KEYS) {
    const outcomes = traitOutcomes(parentA, parentB, key);
    const expressed = outcomes.map((entry) => entry.expressed);
    const min = Math.min(...expressed);
    const max = Math.max(...expressed);
    const expectedInherit = outcomes.reduce((sum, entry) => sum + entry.expressed * entry.chance, 0);
    const hiddenGeneChance = outcomes.reduce((sum, entry) => sum + (entry.hidden ? entry.chance : 0), 0);
    const mutatedMax = Math.min(10, max + MUTATION.minorBonus);
    const expected =
      (1 - MUTATION.chance) * expectedInherit +
      MUTATION.chance * (MUTATION.cosmeticShare * expectedInherit + MUTATION.minorShare * Math.min(10, expectedInherit + MUTATION.minorBonus / TRAIT_KEYS.length));
    traits[key] = {
      min,
      max: MUTATION.chance > 0 ? mutatedMax : max,
      expected,
      hiddenGeneChance,
      mutation: MUTATION.chance,
    };
  }
  const same = parentA.species === parentB.species ? parentA.species : null;
  return {
    species,
    signature,
    mutationChance: MUTATION.chance,
    cosmeticMutationChance: MUTATION.chance * MUTATION.cosmeticShare,
    minorMutationChance: MUTATION.chance * MUTATION.minorShare,
    childSignature: same ? { id: SIGNATURE_TRAITS[same].id, name: SIGNATURE_TRAITS[same].name } : null,
    traits,
  };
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

function inheritGenome(parentA: Pilot, parentB: Pilot, rng: () => number): PilotGenome {
  const traits = {} as PilotGenome["traits"];
  for (const key of TRAIT_KEYS) {
    traits[key] = inheritTraitGenome(parentA.genome.traits[key], parentB.genome.traits[key], rng);
  }
  return {
    version: 1,
    traits,
    signatureId: "",
    mutation: null,
    cosmetic: null,
  };
}

function applyOffspringMutation(genome: PilotGenome, rng: () => number): PilotGenome {
  if (rng() >= MUTATION.chance) return genome;
  if (rng() < MUTATION.cosmeticShare) {
    return {
      ...genome,
      cosmetic: {
        kind: "cosmetic",
        glowColor: MUTATION.cosmeticGlowColors[pickIndex(rng, MUTATION.cosmeticGlowColors.length)]!,
        patternId: MUTATION.cosmeticPatterns[pickIndex(rng, MUTATION.cosmeticPatterns.length)]!,
      },
    };
  }
  const trait = pickMutationTrait(genome, rng);
  if (!trait) return genome;
  return applyMinorMutation(genome, trait);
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
      : rng() < INHERITANCE.crossSpeciesChance
        ? parentA.species
        : parentB.species;

  let genome = inheritGenome(parentA, parentB, rng);
  genome = applyOffspringMutation(genome, rng);
  genome = { ...genome, signatureId: SIGNATURE_TRAITS[species].id };

  const seq = hatchery.nextPilotSeq;
  const offspring: Pilot = {
    id: `pilot-${seq}`,
    name: `${PILOT_NAMES[pickIndex(rng, PILOT_NAMES.length)]} ${SPECIES_LABELS[species]}`,
    species,
    traits: expressTraits(genome),
    genome,
    generation: Math.max(parentA.generation, parentB.generation) + 1,
    parentIds: [parentA.id, parentB.id],
  };

  return {
    offspring,
    hatchery: {
      pilots: [...hatchery.pilots, offspring],
      nextPilotSeq: seq + 1,
      breedingDepthVersion: 1,
    },
  };
}

export function traitTotal(traits: Traits): number {
  return TRAIT_KEYS.reduce((sum, key: TraitKey) => sum + traits[key], 0);
}

export function speciesBaseline(species: Species): Traits {
  return baselineTraits(species);
}

export { SPECIES_BASELINES };
