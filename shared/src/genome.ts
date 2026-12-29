import {
  BREEDING_DEPTH_VERSION,
  FREE_BREEDING_CAP,
  INHERITANCE,
  LEGACY_TRAIT_KEYS,
  MUTATION,
  NEW_TRAIT_KEYS,
  SIGNATURE_TRAITS,
  SPECIES_BASELINES,
  TRAIT_MAX,
  TRAIT_MIN,
} from "./breeding-systems.js";
import { SPECIES, TRAIT_KEYS, type GeneCopy, type Pilot, type PilotGenome, type PilotMutation, type Species, type TraitGenome, type TraitKey, type Traits } from "./types.js";

export function clampTrait(value: number): number {
  return Math.max(TRAIT_MIN, Math.min(TRAIT_MAX, Math.round(value)));
}

export function copyGene(value: number, recessive = false): GeneCopy {
  return { value: clampTrait(value), recessive };
}

export function homozygousGenome(traits: Traits, species: Species, mutation: PilotMutation | null = null): PilotGenome {
  const genomeTraits = {} as Record<TraitKey, TraitGenome>;
  for (const key of TRAIT_KEYS) {
    const value = clampTrait(traits[key]);
    genomeTraits[key] = { copies: [copyGene(value), copyGene(value)] };
  }
  return {
    version: BREEDING_DEPTH_VERSION,
    traits: genomeTraits,
    signatureId: SIGNATURE_TRAITS[species].id,
    mutation,
    cosmetic: null,
  };
}

export function expressTrait(genome: TraitGenome): number {
  const [a, b] = genome.copies;
  const shown = [a, b].filter((copy) => !copy.recessive);
  if (shown.length === 0) return clampTrait((a.value + b.value) / 2);
  if (shown.length === 1) return clampTrait(shown[0]!.value);
  return clampTrait((shown[0]!.value + shown[1]!.value) / 2);
}

export function expressTraits(genome: PilotGenome): Traits {
  const traits = {} as Traits;
  for (const key of TRAIT_KEYS) traits[key] = expressTrait(genome.traits[key]);
  return traits;
}

export function hiddenGenePresent(genome: TraitGenome): boolean {
  const [a, b] = genome.copies;
  const expressed = expressTrait(genome);
  return (a.recessive && a.value !== expressed) || (b.recessive && b.value !== expressed) || (a.value !== b.value && Math.min(a.value, b.value) !== expressed);
}

export function normalizeCopies(a: GeneCopy, b: GeneCopy): [GeneCopy, GeneCopy] {
  const left = copyGene(a.value, a.recessive);
  const right = copyGene(b.value, b.recessive);
  if (left.value === right.value) {
    const bothHidden = left.recessive && right.recessive;
    return [copyGene(left.value, bothHidden), copyGene(right.value, bothHidden)];
  }
  if (left.value < right.value) return [copyGene(left.value, true), copyGene(right.value, false)];
  return [copyGene(left.value, false), copyGene(right.value, true)];
}

export function baselineTraits(species: Species): Traits {
  return { ...SPECIES_BASELINES[species] };
}

export function traitsFromLegacy(
  species: Species,
  harvest: number,
  carapace: number,
  pulse: number,
): Traits {
  const traits = baselineTraits(species);
  traits.harvest = clampTrait(harvest);
  traits.carapace = clampTrait(carapace);
  traits.pulse = clampTrait(pulse);
  return traits;
}

export function makePilotGenome(species: Species, traits: Traits): PilotGenome {
  return homozygousGenome(traits, species, null);
}

export function applyMinorMutation(genome: PilotGenome, trait: TraitKey): PilotGenome {
  const expressed = expressTraits(genome);
  if (expressed[trait] >= TRAIT_MAX) return genome;
  const nextTraits = { ...genome.traits };
  const copies = genome.traits[trait].copies;
  const dominantIndex = copies[0].recessive ? 1 : 0;
  const bumped = copies.map((copy, index) =>
    index === dominantIndex ? copyGene(Math.min(TRAIT_MAX, copy.value + MUTATION.minorBonus), copy.recessive) : copyGene(copy.value, copy.recessive),
  ) as [GeneCopy, GeneCopy];
  nextTraits[trait] = { copies: normalizeCopies(bumped[0], bumped[1]) };
  return {
    ...genome,
    traits: nextTraits,
    mutation: { kind: "minor", trait, bonus: 1 },
  };
}

export function inheritTraitGenome(
  parentA: TraitGenome,
  parentB: TraitGenome,
  rng: () => number,
): TraitGenome {
  const copyA = parentA.copies[rng() < INHERITANCE.pickCopyChance ? 0 : 1]!;
  const copyB = parentB.copies[rng() < INHERITANCE.pickCopyChance ? 0 : 1]!;
  return { copies: normalizeCopies(copyA, copyB) };
}

export function pickMutationTrait(genome: PilotGenome, rng: () => number): TraitKey | null {
  const open = TRAIT_KEYS.filter((key) => expressTrait(genome.traits[key]) < TRAIT_MAX);
  if (open.length === 0) return null;
  return open[Math.min(open.length - 1, Math.floor(rng() * open.length))]!;
}

export function ensurePilotGenome(pilot: Pilot): Pilot {
  if (pilot.genome?.version === BREEDING_DEPTH_VERSION && pilot.genome.traits && TRAIT_KEYS.every((key) => pilot.genome.traits[key]?.copies?.length === 2)) {
    const traits = expressTraits(pilot.genome);
    return {
      ...pilot,
      traits,
      genome: {
        ...pilot.genome,
        signatureId: SIGNATURE_TRAITS[pilot.species].id,
      },
    };
  }
  return migratePilot(pilot);
}

export function migratePilot(raw: {
  id?: string;
  name?: string;
  species: Species;
  traits?: Partial<Traits>;
  genome?: PilotGenome;
  generation?: number;
  parentIds?: [string, string] | null;
}): Pilot {
  const species = SPECIES.includes(raw.species) ? raw.species : "snail";
  if (raw.genome?.version === BREEDING_DEPTH_VERSION && raw.genome.traits && TRAIT_KEYS.every((key) => raw.genome?.traits[key]?.copies?.length === 2)) {
    const genome = {
      ...raw.genome,
      signatureId: SIGNATURE_TRAITS[species].id,
    };
    return {
      id: raw.id ?? "pilot-migrated",
      name: raw.name ?? "Migrated Pilot",
      species,
      traits: expressTraits(genome),
      genome,
      generation: raw.generation ?? 1,
      parentIds: raw.parentIds ?? null,
    };
  }

  const harvest = Number(raw.traits?.harvest ?? SPECIES_BASELINES[species].harvest);
  const carapace = Number(raw.traits?.carapace ?? SPECIES_BASELINES[species].carapace);
  const pulse = Number(raw.traits?.pulse ?? SPECIES_BASELINES[species].pulse);
  const traits = traitsFromLegacy(species, harvest, carapace, pulse);
  for (const key of NEW_TRAIT_KEYS) {
    traits[key] = SPECIES_BASELINES[species][key];
  }
  for (const key of LEGACY_TRAIT_KEYS) {
    traits[key] = clampTrait(Number(raw.traits?.[key] ?? traits[key]));
  }
  const genome = homozygousGenome(traits, species, null);
  return {
    id: raw.id ?? "pilot-migrated",
    name: raw.name ?? "Migrated Pilot",
    species,
    traits: expressTraits(genome),
    genome,
    generation: raw.generation ?? 1,
    parentIds: raw.parentIds ?? null,
  };
}

export function migrateHatchery<T extends { pilots: Array<Partial<Pilot> & { species: Species }>; nextPilotSeq: number; breedingDepthVersion?: number }>(
  hatchery: T,
): T & { pilots: Pilot[]; breedingDepthVersion: number } {
  const pilots = (hatchery.pilots ?? []).map((pilot) => migratePilot(pilot as Pilot));
  return {
    ...hatchery,
    pilots,
    nextPilotSeq: hatchery.nextPilotSeq ?? pilots.length + 1,
    breedingDepthVersion: BREEDING_DEPTH_VERSION,
  };
}

export interface CapCheck {
  ok: boolean;
  reasons: string[];
}

export function validateFreeBreedingCap(pilot: Pilot): CapCheck {
  const reasons: string[] = [];
  if (!pilot?.genome || !pilot.traits) {
    return { ok: false, reasons: ["pilot is missing a breeding-depth genome"] };
  }
  for (const key of TRAIT_KEYS) {
    const value = pilot.traits[key];
    if (!Number.isFinite(value) || value < FREE_BREEDING_CAP.traitMin || value > FREE_BREEDING_CAP.traitMax) {
      reasons.push(`${key} is outside ${FREE_BREEDING_CAP.traitMin}–${FREE_BREEDING_CAP.traitMax}`);
    }
    const copies = pilot.genome.traits[key]?.copies;
    if (!copies || copies.length !== 2) {
      reasons.push(`${key} is missing two gene copies`);
      continue;
    }
    for (const copy of copies) {
      if (copy.value < TRAIT_MIN || copy.value > TRAIT_MAX) reasons.push(`${key} gene copy is outside 1–10`);
    }
    if (expressTrait(pilot.genome.traits[key]) !== value) reasons.push(`${key} phenotype does not match its gene copies`);
  }
  const minorCount = pilot.genome.mutation?.kind === "minor" ? 1 : 0;
  if (minorCount > FREE_BREEDING_CAP.maxMinorMutations) reasons.push("more than one minor mutation");
  if (pilot.genome.mutation && pilot.genome.mutation.bonus !== FREE_BREEDING_CAP.minorBonus) {
    reasons.push("minor mutation bonus is not +1");
  }
  const expectedSignature = SIGNATURE_TRAITS[pilot.species]?.id;
  if (FREE_BREEDING_CAP.requireSpeciesSignature && pilot.genome.signatureId !== expectedSignature) {
    reasons.push("signature does not match species");
  }
  if (FREE_BREEDING_CAP.requireReachableByBreeding && !walletFreeReachable(pilot)) {
    reasons.push("genome is not reachable by wallet-free in-game breeding");
  }
  return { ok: reasons.length === 0, reasons };
}

export function walletFreeReachable(pilot: Pilot): boolean {
  const genome = pilot.genome;
  if (!genome || genome.version !== BREEDING_DEPTH_VERSION) return false;
  if (genome.signatureId !== SIGNATURE_TRAITS[pilot.species].id) return false;
  if (genome.mutation && (genome.mutation.kind !== "minor" || genome.mutation.bonus !== 1)) return false;
  for (const key of TRAIT_KEYS) {
    const trait = genome.traits[key];
    if (!trait?.copies || trait.copies.length !== 2) return false;
    const [a, b] = trait.copies;
    if (a.value < TRAIT_MIN || b.value < TRAIT_MIN || a.value > TRAIT_MAX || b.value > TRAIT_MAX) return false;
    const expressed = expressTrait(trait);
    if (expressed < TRAIT_MIN || expressed > TRAIT_MAX) return false;
  }
  if (!pilot.parentIds) {
    if (genome.mutation) return false;
    for (const key of TRAIT_KEYS) {
      const [a, b] = genome.traits[key].copies;
      if (a.recessive || b.recessive || a.value !== b.value) return false;
    }
  }
  return true;
}

export function signatureFor(species: Species) {
  return SIGNATURE_TRAITS[species];
}
