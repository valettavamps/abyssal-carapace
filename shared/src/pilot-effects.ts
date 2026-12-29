import { SIGNATURE_TRAITS, TRAIT_EFFECT_PIVOT, TRAIT_EFFECTS } from "./breeding-systems.js";
import { ensurePilotGenome } from "./genome.js";
import type { HatcheryState, Pilot, PlayerState, TraitKey, Traits } from "./types.js";
import type { GameplayStatView } from "./gameplay.js";
import { TRAIT_KEYS } from "./types.js";

export interface PilotEffects {
  traits: Traits;
  miningMul: number;
  cargoBonus: number;
  repairHpPerSec: number;
  guardHpMul: number;
  damageMul: number;
  droneSpeedMul: number;
  dodge: number;
  lockRangeMul: number;
  accuracyMul: number;
  scanRange: number;
  nerve: number;
  temper: number;
  signatureId: string | null;
}

function emptyTraits(): Traits {
  const traits = {} as Traits;
  for (const key of TRAIT_KEYS) traits[key] = TRAIT_EFFECT_PIVOT;
  return traits;
}

export function hatcheryMeanTraits(player: PlayerState): Traits {
  return hatcheryMeanTraitsFrom(player.hatchery);
}

export function hatcheryMeanTraitsFrom(hatchery: HatcheryState | undefined): Traits {
  const pilots = (hatchery?.pilots ?? []).map((pilot) => ensurePilotGenome(pilot));
  if (pilots.length === 0) return emptyTraits();
  const traits = emptyTraits();
  for (const key of TRAIT_KEYS) {
    traits[key] = pilots.reduce((sum, pilot) => sum + pilot.traits[key], 0) / pilots.length;
  }
  return traits;
}

function delta(trait: number): number {
  return trait - TRAIT_EFFECT_PIVOT;
}

export function signatureBonus(pilots: Pilot[]) {
  const bonus = { miningMul: 1, guardHpMul: 1, scanRangeAdd: 0, dodgeAdd: 0, signatureId: null as string | null };
  if (pilots.length === 0) return bonus;
  const counts = new Map<string, number>();
  for (const pilot of pilots) {
    const id = pilot.genome?.signatureId ?? SIGNATURE_TRAITS[pilot.species].id;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let best = pilots[0]!.genome?.signatureId ?? SIGNATURE_TRAITS[pilots[0]!.species].id;
  for (const [id, count] of counts) {
    if (count > (counts.get(best) ?? 0)) best = id;
  }
  const spec = Object.values(SIGNATURE_TRAITS).find((entry) => entry.id === best) ?? SIGNATURE_TRAITS.snail;
  return {
    miningMul: spec.miningMul,
    guardHpMul: spec.guardHpMul,
    scanRangeAdd: spec.scanRangeAdd,
    dodgeAdd: spec.dodgeAdd,
    signatureId: spec.id,
  };
}

export function pilotEffectsFor(player: PlayerState): PilotEffects {
  return pilotEffectsFromHatchery(player.hatchery);
}

export function pilotEffectsFromView(stats: GameplayStatView): PilotEffects {
  return pilotEffectsFromHatchery(stats.hatchery);
}

export function pilotEffectsFromHatchery(hatchery: HatcheryState | undefined): PilotEffects {
  const pilots = (hatchery?.pilots ?? []).map((pilot) => ensurePilotGenome(pilot));
  const traits = hatcheryMeanTraitsFrom(hatchery);
  const signature = signatureBonus(pilots);
  const repairHpPerSec = Math.max(
    0.05,
    TRAIT_EFFECTS.tinkerRepairHpPerSecAtPivot + delta(traits.tinker) * TRAIT_EFFECTS.tinkerRepairHpPerSecPerPoint,
  );
  return {
    traits,
    miningMul: (1 + delta(traits.harvest) * TRAIT_EFFECTS.harvestMiningPerPoint) * signature.miningMul,
    cargoBonus: Math.round(delta(traits.haul) * TRAIT_EFFECTS.haulCargoPerPoint),
    repairHpPerSec,
    guardHpMul: (1 + delta(traits.carapace) * TRAIT_EFFECTS.carapaceGuardHpPerPoint) * signature.guardHpMul,
    damageMul: 1 + delta(traits.pulse) * TRAIT_EFFECTS.pulseDamagePerPoint,
    droneSpeedMul: 1 + delta(traits.reflex) * TRAIT_EFFECTS.reflexDroneSpeedPerPoint,
    dodge: Math.max(0, delta(traits.reflex) * TRAIT_EFFECTS.reflexDodgePerPoint + signature.dodgeAdd),
    lockRangeMul: 1 + delta(traits.focus) * TRAIT_EFFECTS.focusLockRangePerPoint,
    accuracyMul: 1 + delta(traits.focus) * TRAIT_EFFECTS.focusAccuracyPerPoint,
    scanRange: TRAIT_EFFECTS.sonarScanRangeBase + delta(traits.sonar) * TRAIT_EFFECTS.sonarScanRangePerPoint + signature.scanRangeAdd,
    nerve: traits.nerve,
    temper: traits.temper,
    signatureId: signature.signatureId,
  };
}

export function temperDamageMul(temper: number): number {
  return 1 + delta(temper) * TRAIT_EFFECTS.temperDamagePerPoint;
}

export function temperAccuracyMul(temper: number): number {
  return 1 - delta(temper) * TRAIT_EFFECTS.temperAccuracyPerPoint;
}

export function nerveDamageMul(nerve: number, hull: number, maxHull: number): number {
  if (maxHull <= 0 || hull / maxHull >= TRAIT_EFFECTS.nerveLowHpThreshold) return 1;
  const penalty = Math.max(0, TRAIT_EFFECTS.nervePenaltyAtZero - nerve * TRAIT_EFFECTS.nervePenaltyReductionPerPoint);
  return 1 - penalty;
}

export function traitValue(player: PlayerState, key: TraitKey): number {
  return hatcheryMeanTraits(player)[key];
}
