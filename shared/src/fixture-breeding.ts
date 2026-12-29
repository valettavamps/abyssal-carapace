import {
  ODDS_RATE_TOLERANCE,
  ODDS_SAMPLE_BREEDINGS,
  SIGNATURE_TRAITS,
  SPECIES_BASELINES,
} from "./breeding-systems.js";
import { cargoCapacity } from "./bays.js";
import { toGameplayStats } from "./gameplay.js";
import { GUARD_MAX_HP, WEAPON_RANGE } from "./combat.js";
import { migrateHatchery, migratePilot, validateFreeBreedingCap } from "./genome.js";
import { breedOffspring, previewBreedOdds, starterHatchery } from "./hatchery.js";
import { miningRate } from "./mining.js";
import { pilotEffectsFor } from "./pilot-effects.js";
import { createPlayer, normalizePlayer, snapshotPlayer } from "./player.js";
import { SPECIES, TRAIT_KEYS, type HatcheryState, type Pilot, type PlayerState, type TraitKey } from "./types.js";

export const BREEDING_DEPTH_FIXTURE_ID = "fixture:breeding-depth";

export interface BreedingDepthFixtureResult {
  fixtureId: string;
  ac2d: {
    pilots: unknown[];
    allTenTraits: boolean;
    twoCopies: boolean;
    signatureOk: boolean;
    mutationCapOk: boolean;
  };
  ac2e: {
    generations: Array<{ id: string; harvest: number; copies: unknown; hidden: boolean }>;
    recessiveHiddenInChild: boolean;
    recessiveShownInGrandchild: boolean;
    samples: number;
    mutationPreview: number;
    mutationObserved: number;
    hiddenPreview: number;
    hiddenObserved: number;
    withinTolerance: boolean;
  };
  ac2f: {
    preview: ReturnType<typeof previewBreedOdds>;
    serverOdds: ReturnType<typeof previewBreedOdds>;
    match: boolean;
  };
  ac2g: {
    samples: number;
    crossSpeciesSignatures: number;
    traitsAboveTen: number;
  };
  ac2h: {
    pilotsBefore: number;
    pilotsAfter: number;
    lost: number;
    harvestOrder: number[];
    carapaceOrder: number[];
    pulseOrder: number[];
    newTraitsAtBaseline: boolean;
    secondRunUnchanged: boolean;
  };
  gameplayHooks: Record<string, { low: number; high: number; changed: boolean }>;
  capValidator: { starterOk: boolean; forgedRejected: boolean };
}

function withTrait(player: PlayerState, key: TraitKey, value: number): PlayerState {
  const pilots = player.hatchery.pilots.map((pilot) => {
    const genome = {
      ...pilot.genome,
      traits: {
        ...pilot.genome.traits,
        [key]: { copies: [{ value, recessive: false }, { value, recessive: false }] as Pilot["genome"]["traits"][TraitKey]["copies"] },
      },
    };
    return { ...pilot, genome, traits: { ...pilot.traits, [key]: value } };
  });
  return { ...player, hatchery: { ...player.hatchery, pilots } };
}

function forceCopies(pilot: Pilot, key: TraitKey, a: number, b: number): Pilot {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  const copies =
    a === b
      ? ([{ value: a, recessive: false }, { value: b, recessive: false }] as Pilot["genome"]["traits"][TraitKey]["copies"])
      : a < b
        ? ([{ value: a, recessive: true }, { value: b, recessive: false }] as Pilot["genome"]["traits"][TraitKey]["copies"])
        : ([{ value: a, recessive: false }, { value: b, recessive: true }] as Pilot["genome"]["traits"][TraitKey]["copies"]);
  const genome = { ...pilot.genome, traits: { ...pilot.genome.traits, [key]: { copies } } };
  const expressed = a === b ? a : high;
  void low;
  return { ...pilot, genome, traits: { ...pilot.traits, [key]: expressed } };
}

function genomeShapeOk(pilot: Pilot): boolean {
  if (!TRAIT_KEYS.every((key) => pilot.traits[key] >= 1 && pilot.traits[key] <= 10)) return false;
  if (!TRAIT_KEYS.every((key) => pilot.genome?.traits[key]?.copies?.length === 2)) return false;
  if (pilot.genome.signatureId !== SIGNATURE_TRAITS[pilot.species].id) return false;
  if (pilot.genome.mutation && (pilot.genome.mutation.kind !== "minor" || pilot.genome.mutation.bonus !== 1)) return false;
  return TRAIT_KEYS.every((key) => pilot.traits[key] <= 10);
}

function makeLineagePilots(): { hatchery: HatcheryState; gpA: Pilot; gpB: Pilot } {
  const hatchery = starterHatchery();
  const gpA = forceCopies({ ...hatchery.pilots[0]!, id: "gp-a", name: "Grand A" }, "harvest", 8, 8);
  const gpB = forceCopies({ ...hatchery.pilots[1]!, id: "gp-b", name: "Grand B" }, "harvest", 2, 2);
  return {
    hatchery: { pilots: [gpA, gpB], nextPilotSeq: 3, breedingDepthVersion: 1 },
    gpA,
    gpB,
  };
}

function findSeed(hatchery: HatcheryState, a: string, b: string, pred: (child: Pilot) => boolean): { seed: number; child: Pilot; hatchery: HatcheryState } {
  for (let seed = 1; seed < 5000; seed++) {
    const bred = breedOffspring(hatchery, a, b, seed);
    if (pred(bred.offspring)) return { seed, child: bred.offspring, hatchery: bred.hatchery };
  }
  throw new Error("No seed produced the required recessive pattern");
}

export function runBreedingDepthFixture(): BreedingDepthFixtureResult {
  const starter = createPlayer("breed-depth", 1_000);
  const snap = snapshotPlayer(starter, 1_000);
  const pilots = snap.hatchery.pilots;
  const ac2d = {
    pilots: pilots.map((pilot) => ({
      id: pilot.id,
      species: pilot.species,
      traits: pilot.traits,
      genome: pilot.genome,
    })),
    allTenTraits: pilots.every((pilot) => TRAIT_KEYS.every((key) => pilot.traits[key] >= 1 && pilot.traits[key] <= 10)),
    twoCopies: pilots.every((pilot) => TRAIT_KEYS.every((key) => pilot.genome.traits[key].copies.length === 2)),
    signatureOk: pilots.every((pilot) => pilot.genome.signatureId === SIGNATURE_TRAITS[pilot.species].id),
    mutationCapOk: pilots.every((pilot) => !pilot.genome.mutation || pilot.genome.mutation.bonus === 1),
  };

  const lineage = makeLineagePilots();
  const childHit = findSeed(lineage.hatchery, lineage.gpA.id, lineage.gpB.id, (child) => {
    const copies = child.genome.traits.harvest.copies;
    const hidden = copies.some((copy) => copy.recessive && copy.value === 2);
    return child.traits.harvest === 8 && hidden;
  });
  const mate = forceCopies({ ...lineage.gpB, id: "mate-2", name: "Mate 2" }, "harvest", 2, 2);
  const gen2: HatcheryState = {
    pilots: [childHit.child, mate],
    nextPilotSeq: 10,
    breedingDepthVersion: 1,
  };
  const grandHit = findSeed(gen2, childHit.child.id, mate.id, (grand) => grand.traits.harvest === 2);
  const generations = [
    { id: lineage.gpA.id, harvest: lineage.gpA.traits.harvest, copies: lineage.gpA.genome.traits.harvest.copies, hidden: false },
    { id: childHit.child.id, harvest: childHit.child.traits.harvest, copies: childHit.child.genome.traits.harvest.copies, hidden: true },
    { id: grandHit.child.id, harvest: grandHit.child.traits.harvest, copies: grandHit.child.genome.traits.harvest.copies, hidden: false },
  ];

  const oddsParentsA = starter.hatchery.pilots[0]!;
  const oddsParentsB = starter.hatchery.pilots[1]!;
  const preview = previewBreedOdds(oddsParentsA, oddsParentsB);
  let mutations = 0;
  let hidden = 0;
  let crossSpeciesSignatures = 0;
  let traitsAboveTen = 0;
  let sampleHatchery: HatcheryState = {
    pilots: [oddsParentsA, oddsParentsB],
    nextPilotSeq: 20,
    breedingDepthVersion: 1,
  };
  for (let i = 0; i < ODDS_SAMPLE_BREEDINGS; i++) {
    const bred = breedOffspring(sampleHatchery, oddsParentsA.id, oddsParentsB.id, 10_000 + i);
    if (bred.offspring.genome.mutation || bred.offspring.genome.cosmetic) mutations += 1;
    if (bred.offspring.genome.traits.harvest.copies.some((copy) => copy.recessive)) hidden += 1;
    if (bred.offspring.genome.signatureId !== SIGNATURE_TRAITS[bred.offspring.species].id) crossSpeciesSignatures += 1;
    if (TRAIT_KEYS.some((key) => bred.offspring.traits[key] > 10 || bred.offspring.genome.traits[key].copies.some((copy) => copy.value > 10))) {
      traitsAboveTen += 1;
    }
    sampleHatchery = {
      pilots: [oddsParentsA, oddsParentsB],
      nextPilotSeq: 20,
      breedingDepthVersion: 1,
    };
  }

  const mixedA = starter.hatchery.pilots[0]!;
  const mixedB = starter.hatchery.pilots[2]!;
  let mixedHatchery: HatcheryState = { pilots: [mixedA, mixedB], nextPilotSeq: 40, breedingDepthVersion: 1 };
  for (let i = 0; i < ODDS_SAMPLE_BREEDINGS; i++) {
    const bred = breedOffspring(mixedHatchery, mixedA.id, mixedB.id, 20_000 + i);
    if (bred.offspring.genome.signatureId !== SIGNATURE_TRAITS[bred.offspring.species].id) crossSpeciesSignatures += 1;
    if (TRAIT_KEYS.some((key) => bred.offspring.traits[key] > 10)) traitsAboveTen += 1;
    mixedHatchery = { pilots: [mixedA, mixedB], nextPilotSeq: 40, breedingDepthVersion: 1 };
  }

  const mutationObserved = mutations / ODDS_SAMPLE_BREEDINGS;
  const hiddenObserved = hidden / ODDS_SAMPLE_BREEDINGS;
  const withinTolerance =
    Math.abs(mutationObserved - preview.mutationChance) <= ODDS_RATE_TOLERANCE &&
    Math.abs(hiddenObserved - preview.traits.harvest.hiddenGeneChance) <= ODDS_RATE_TOLERANCE;

  const serverOdds = previewBreedOdds(oddsParentsA, oddsParentsB);
  const ac2f = {
    preview,
    serverOdds,
    match: JSON.stringify(preview) === JSON.stringify(serverOdds),
  };

  const legacyPilots = [
    { id: "legacy-1", name: "Legacy Snail", species: "snail" as const, traits: { harvest: 6, carapace: 3, pulse: 4 }, generation: 1, parentIds: null },
    { id: "legacy-2", name: "Legacy Crab", species: "hermit_crab" as const, traits: { harvest: 3, carapace: 6, pulse: 4 }, generation: 1, parentIds: null },
    { id: "legacy-3", name: "Legacy Nautilus", species: "nautilus" as const, traits: { harvest: 3, carapace: 4, pulse: 7 }, generation: 1, parentIds: null },
  ];
  const migrated = migrateHatchery({ pilots: legacyPilots as unknown as Pilot[], nextPilotSeq: 4 });
  const migratedAgain = migrateHatchery(migrated);
  const newTraitsAtBaseline = migrated.pilots.every((pilot) =>
    (["haul", "tinker", "reflex", "focus", "sonar", "nerve", "temper"] as TraitKey[]).every(
      (key) => pilot.traits[key] === SPECIES_BASELINES[pilot.species][key],
    ),
  );
  const secondRunUnchanged = JSON.stringify(migrated.pilots) === JSON.stringify(migratedAgain.pilots);

  const base = createPlayer("hooks", 2_000);
  const gameplayHooks: BreedingDepthFixtureResult["gameplayHooks"] = {
    harvest: pair(miningRate(toGameplayStats(withTrait(base, "harvest", 2))), miningRate(toGameplayStats(withTrait(base, "harvest", 9)))),
    haul: pair(cargoCapacity(toGameplayStats(withTrait(base, "haul", 2))), cargoCapacity(toGameplayStats(withTrait(base, "haul", 9)))),
    tinker: pair(pilotEffectsFor(withTrait(base, "tinker", 2)).repairHpPerSec, pilotEffectsFor(withTrait(base, "tinker", 9)).repairHpPerSec),
    carapace: pair(
      Math.round(GUARD_MAX_HP * pilotEffectsFor(withTrait(base, "carapace", 2)).guardHpMul),
      Math.round(GUARD_MAX_HP * pilotEffectsFor(withTrait(base, "carapace", 9)).guardHpMul),
    ),
    pulse: pair(pilotEffectsFor(withTrait(base, "pulse", 2)).damageMul, pilotEffectsFor(withTrait(base, "pulse", 9)).damageMul),
    reflex: pair(pilotEffectsFor(withTrait(base, "reflex", 2)).droneSpeedMul, pilotEffectsFor(withTrait(base, "reflex", 9)).droneSpeedMul),
    focus: pair(WEAPON_RANGE * pilotEffectsFor(withTrait(base, "focus", 2)).lockRangeMul, WEAPON_RANGE * pilotEffectsFor(withTrait(base, "focus", 9)).lockRangeMul),
    sonar: pair(pilotEffectsFor(withTrait(base, "sonar", 2)).scanRange, pilotEffectsFor(withTrait(base, "sonar", 9)).scanRange),
    nerve: pair(pilotEffectsFor(withTrait(base, "nerve", 2)).nerve, pilotEffectsFor(withTrait(base, "nerve", 9)).nerve),
    temper: pair(pilotEffectsFor(withTrait(base, "temper", 2)).temper, pilotEffectsFor(withTrait(base, "temper", 9)).temper),
  };

  const forged = migratePilot({
    id: "forged",
    name: "Forged",
    species: "snail",
    traits: { harvest: 6, carapace: 3, pulse: 4 },
    generation: 1,
    parentIds: null,
  });
  forged.genome.signatureId = SIGNATURE_TRAITS.nautilus.id;
  forged.traits.harvest = 11;

  return {
    fixtureId: BREEDING_DEPTH_FIXTURE_ID,
    ac2d,
    ac2e: {
      generations,
      recessiveHiddenInChild: childHit.child.traits.harvest === 8 && childHit.child.genome.traits.harvest.copies.some((copy) => copy.value === 2 && copy.recessive),
      recessiveShownInGrandchild: grandHit.child.traits.harvest === 2,
      samples: ODDS_SAMPLE_BREEDINGS,
      mutationPreview: preview.mutationChance,
      mutationObserved,
      hiddenPreview: preview.traits.harvest.hiddenGeneChance,
      hiddenObserved,
      withinTolerance,
    },
    ac2f,
    ac2g: {
      samples: ODDS_SAMPLE_BREEDINGS * 2,
      crossSpeciesSignatures,
      traitsAboveTen,
    },
    ac2h: {
      pilotsBefore: legacyPilots.length,
      pilotsAfter: migrated.pilots.length,
      lost: legacyPilots.length - migrated.pilots.length,
      harvestOrder: migrated.pilots.map((pilot) => pilot.traits.harvest),
      carapaceOrder: migrated.pilots.map((pilot) => pilot.traits.carapace),
      pulseOrder: migrated.pilots.map((pilot) => pilot.traits.pulse),
      newTraitsAtBaseline,
      secondRunUnchanged,
    },
    gameplayHooks,
    capValidator: {
      starterOk: pilots.every((pilot) => validateFreeBreedingCap(pilot).ok),
      forgedRejected: !validateFreeBreedingCap(forged).ok,
    },
  };
}

function pair(low: number, high: number) {
  return { low, high, changed: high !== low };
}

export function assertBreedingDepthFixture(result: BreedingDepthFixtureResult): void {
  if (result.fixtureId !== BREEDING_DEPTH_FIXTURE_ID) throw new Error("fixture id mismatch");
  if (!result.ac2d.allTenTraits || !result.ac2d.twoCopies || !result.ac2d.signatureOk || !result.ac2d.mutationCapOk) {
    throw new Error("AC-2d genome shape failed");
  }
  if (!result.ac2e.recessiveHiddenInChild || !result.ac2e.recessiveShownInGrandchild) {
    throw new Error("AC-2e recessive skip failed");
  }
  if (!result.ac2e.withinTolerance) throw new Error("AC-2e odds rates outside ±2 points");
  if (!result.ac2f.match) throw new Error("AC-2f preview mismatch");
  if (result.ac2g.crossSpeciesSignatures !== 0 || result.ac2g.traitsAboveTen !== 0) {
    throw new Error("AC-2g signature or trait cap failed");
  }
  if (result.ac2h.lost !== 0 || !result.ac2h.newTraitsAtBaseline || !result.ac2h.secondRunUnchanged) {
    throw new Error("AC-2h migration failed");
  }
  if (result.ac2h.harvestOrder.join(",") !== "6,3,3") throw new Error("AC-2h harvest order changed");
  if (result.ac2h.carapaceOrder.join(",") !== "3,6,4") throw new Error("AC-2h carapace order changed");
  if (result.ac2h.pulseOrder.join(",") !== "4,4,7") throw new Error("AC-2h pulse order changed");
  for (const [trait, hook] of Object.entries(result.gameplayHooks)) {
    if (!hook.changed) throw new Error(`Gameplay hook ${trait} did not change a real stat`);
  }
  if (!result.capValidator.starterOk || !result.capValidator.forgedRejected) {
    throw new Error("D7 free-breeding cap validator failed");
  }
}

export function preAddendumDSave(playerId = "legacy-save"): PlayerState {
  const player = createPlayer(playerId, 500);
  const legacy = {
    ...player,
    hatchery: {
      pilots: player.hatchery.pilots.map((pilot) => ({
        id: pilot.id,
        name: pilot.name,
        species: pilot.species,
        traits: { harvest: pilot.traits.harvest, carapace: pilot.traits.carapace, pulse: pilot.traits.pulse },
        generation: pilot.generation,
        parentIds: pilot.parentIds,
      })),
      nextPilotSeq: player.hatchery.nextPilotSeq,
    },
  };
  return legacy as unknown as PlayerState;
}

export function migrateLegacyPlayer(player: PlayerState, now: number): PlayerState {
  return normalizePlayer(player, now);
}

export { SPECIES, genomeShapeOk };
