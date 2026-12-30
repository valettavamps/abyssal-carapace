import { cargoCapacity, carrierSpeed, deriveStats } from "./bays.js";
import {
  applyWorldAction,
  createPlayer,
  snapshotPlayer,
  tickPlayer,
} from "./player.js";
import { emptyWorldSocial, type WorldSocialState } from "./guild.js";
import { maxHullFor, maxShieldFor, REPAIR_BILL, STANDARD_VOLLEY, SHIELD_GATE_CAP, GUARD_MAX_HP } from "./combat.js";
import { miningRate } from "./mining.js";
import { trainingDurationMs } from "./skills.js";
import { harvestBonusFor, OUTPOST_HARVEST_BONUS } from "./outpost.js";
import { coralNodePosition } from "./depth.js";
import { currentGate, findCurrent, travelTicks, zoneById } from "./world.js";
import { validateClientPacket } from "./validate.js";
import {
  emptyCosmetics,
  equippedSkinCount,
  fullCosmeticLoadout,
  parseCosmeticSkinPayload,
  SKIN_SLOTS,
} from "./cosmetics.js";
import { toGameplayStats } from "./gameplay.js";
import type { GameAction, PlayerSnapshot, PlayerState } from "./types.js";

export const AC6_FIXTURE_ID = "fixture:ac6-zero-p2w";

export const AC6_GAMEPLAY_FIELDS = [
  "damage",
  "shieldGate",
  "guardAbsorb",
  "speed",
  "currentSpeed",
  "cargoCapacity",
  "cargoUsed",
  "miningYield",
  "miningRate",
  "trainingRate",
  "trainingDurationMs",
  "outpostHarvestBonus",
  "repairCost",
  "hull",
  "maxHull",
  "shield",
  "maxShield",
  "guardHp",
] as const;

export type Ac6GameplayField = (typeof AC6_GAMEPLAY_FIELDS)[number];

export interface Ac6NumericFields {
  damage: number;
  shieldGate: number;
  guardAbsorb: number;
  speed: number;
  currentSpeed: number;
  cargoCapacity: number;
  cargoUsed: number;
  miningYield: number;
  miningRate: number;
  trainingRate: number;
  trainingDurationMs: number;
  outpostHarvestBonus: number;
  repairCost: number;
  hull: number;
  maxHull: number;
  shield: number;
  maxShield: number;
  guardHp: number;
}

export interface Ac6FixtureResult {
  fixtureId: string;
  unskinned: Ac6NumericFields;
  skinned: Ac6NumericFields;
  fieldList: readonly string[];
  differences: Array<{ field: string; unskinned: number; skinned: number; delta: number }>;
  zeroDifferences: boolean;
  smuggleRejected: { rejected: boolean; reason: string; code: string | null };
  cosmeticsStoredSeparately: boolean;
  slotsSkinned: number;
  statViewOmitsCosmetics: boolean;
}

export function extractGameplayFields(
  snap: PlayerSnapshot,
  extras: Partial<Ac6NumericFields> = {},
): Ac6NumericFields {
  const stats = toGameplayStats(snap);
  const derived = deriveStats(stats, miningRate(stats, snap.harvestBonus ?? 1));
  return {
    damage: extras.damage ?? STANDARD_VOLLEY,
    shieldGate: extras.shieldGate ?? SHIELD_GATE_CAP,
    guardAbsorb: extras.guardAbsorb ?? GUARD_MAX_HP,
    speed: derived.speed,
    currentSpeed: extras.currentSpeed ?? derived.speed,
    cargoCapacity: derived.cargoCapacity,
    cargoUsed: derived.cargoUsed,
    miningYield: extras.miningYield ?? snap.mining.harvestedTotal,
    miningRate: derived.miningRate,
    trainingRate: extras.trainingRate ?? (snap.training ? 1 / Math.max(1, snap.training.remainingMs + snap.training.elapsedMs) : 0),
    trainingDurationMs: extras.trainingDurationMs ?? trainingDurationMs("torpedo_gunnery", 1),
    outpostHarvestBonus: extras.outpostHarvestBonus ?? snap.harvestBonus ?? 1,
    repairCost: extras.repairCost ?? REPAIR_BILL,
    hull: snap.combat.hull,
    maxHull: maxHullFor(stats),
    shield: snap.combat.shield,
    maxShield: maxShieldFor(stats),
    guardHp: extras.guardHp ?? snap.combat.guardHp,
  };
}

export function diffGameplayFields(a: Ac6NumericFields, b: Ac6NumericFields) {
  return AC6_GAMEPLAY_FIELDS.flatMap((field) => {
    const delta = Number(b[field]) - Number(a[field]);
    return delta === 0 ? [] : [{ field, unskinned: a[field], skinned: b[field], delta }];
  });
}

export function runAc6Fixture(now0 = 4_000_000): Ac6FixtureResult {
  const unskinned = runCarrierScript("ac6-plain", now0, false);
  const skinned = runCarrierScript("ac6-skin", now0, true);

  const smuggle = validateClientPacket(
    createPlayer("ac6-smuggle", now0),
    {
      type: "grantSkin",
      skin: {
        skinId: "abyss-ember",
        slot: "carapace",
        color: "#ff6a3d",
        patternId: "ember-scale",
        damage: 99,
        speed: 40,
        miningRate: 12,
      },
    },
    now0,
  );

  const differences = diffGameplayFields(unskinned.fields, skinned.fields);
  const view = toGameplayStats(skinned.player);
  return {
    fixtureId: AC6_FIXTURE_ID,
    unskinned: unskinned.fields,
    skinned: skinned.fields,
    fieldList: AC6_GAMEPLAY_FIELDS,
    differences,
    zeroDifferences: differences.length === 0,
    smuggleRejected: {
      rejected: !smuggle.ok,
      reason: smuggle.ok ? "accepted" : smuggle.reason,
      code: smuggle.ok ? null : smuggle.code,
    },
    cosmeticsStoredSeparately:
      equippedSkinCount(unskinned.player.cosmetics) === 0 &&
      equippedSkinCount(skinned.player.cosmetics) === SKIN_SLOTS.length &&
      JSON.stringify(unskinned.player.skills) === JSON.stringify(skinned.player.skills),
    slotsSkinned: equippedSkinCount(skinned.player.cosmetics),
    statViewOmitsCosmetics: !("cosmetics" in view) && !("glow" in view),
  };
}

export function assertAc6Fixture(result: Ac6FixtureResult): void {
  if (result.fixtureId !== AC6_FIXTURE_ID) throw new Error("fixture id mismatch");
  if (!result.zeroDifferences) throw new Error("skinned carrier stats diverged from unskinned");
  if (!result.smuggleRejected.rejected) throw new Error("smuggled skin stats were accepted");
  if (!result.cosmeticsStoredSeparately) throw new Error("cosmetics were not stored separately");
  if (result.slotsSkinned !== SKIN_SLOTS.length) throw new Error("not every slot was skinned");
  if (!result.statViewOmitsCosmetics) throw new Error("gameplay stat view still exposes cosmetics");
}

function runCarrierScript(playerId: string, now0: number, skinned: boolean) {
  let now = now0;
  let world = emptyWorldSocial();
  let player = createPlayer(playerId, now);
  const extras: Partial<Ac6NumericFields> = {};

  ({ player, world } = act(player, world, { type: "claimStarter" }, now));
  if (skinned) {
    const loadout = fullCosmeticLoadout();
    for (const slot of SKIN_SLOTS) {
      const skin =
        slot === "carapace"
          ? loadout.carapace
          : slot === "drone_bay"
            ? loadout.droneBay
            : slot === "drone"
              ? loadout.drone
              : slot === "cargo_pod"
                ? loadout.cargoPod
                : loadout.station;
      ({ player, world } = act(player, world, { type: "grantSkin", skin }, now));
    }
  }

  const weapons = player.skills.manuals.find((manual) => manual.treeId === "weapons")!;
  ({ player, world } = act(player, world, { type: "injectManual", manualId: weapons.id }, now));
  ({ player, world } = act(player, world, { type: "queueSkill", skillId: "torpedo_gunnery", targetLevel: 1 }, now));
  extras.trainingDurationMs = trainingDurationMs("torpedo_gunnery", 1);
  extras.trainingRate = 1000 / extras.trainingDurationMs;
  now += extras.trainingDurationMs + 25;
  ({ player, world } = tick(player, world, now));

  player = { ...player, position: { ...coralNodePosition(zoneById(player.zoneId)) } };
  ({ player, world } = act(player, world, { type: "launchDrone", role: "miner" }, now));
  ({ player, world } = act(player, world, { type: "assignMiner" }, now));
  now += 4000;
  ({ player, world } = tick(player, world, now));
  extras.miningYield = player.mining.harvestedTotal;
  ({ player, world } = act(player, world, { type: "recallDrone", role: "miner" }, now));

  const hauling = player.skills.manuals.find((manual) => manual.treeId === "hauling_cargo")!;
  ({ player, world } = act(player, world, { type: "injectManual", manualId: hauling.id }, now));
  ({ player, world } = act(player, world, { type: "fitBay", bayIndex: 3, fitting: "cargo_pod" }, now));

  const hopped = travelHop(player, world, now, "sunlit-garden");
  player = hopped.player;
  world = hopped.world;
  now = hopped.now;
  extras.currentSpeed = carrierSpeed(toGameplayStats(player));

  ({ player, world, now } = travelHop(player, world, now, "twilight-canyon"));
  ({ player, world } = act(player, world, { type: "launchDrone", role: "guard" }, now));
  ({ player, world } = tick(player, world, now));

  let attacker = createPlayer(`${playerId}-atk`, now);
  attacker = { ...attacker, zoneId: player.zoneId, position: { ...player.position } };
  ({ player: attacker, world } = act(attacker, world, { type: "launchDrone", role: "missile" }, now));
  ({ player: attacker, world } = act(attacker, world, { type: "lockTarget", targetId: player.playerId }, now));
  ({ player: attacker, world } = act(attacker, world, { type: "fire", volley: "heavy" }, now));
  ({ player, world } = tick(player, world, now));
  const absorb = world.combatLog.find((entry) => entry.kind === "guard_absorb" && entry.targetId === player.playerId);
  const gate = world.combatLog.find((entry) => entry.kind === "shield_gate" && entry.targetId === player.playerId);
  extras.guardAbsorb = absorb?.absorbed ?? 0;
  extras.shieldGate = gate?.applied ?? SHIELD_GATE_CAP;
  extras.damage = world.combatLog.find((entry) => entry.targetId === player.playerId && entry.damage > 0)?.damage ?? STANDARD_VOLLEY;
  extras.guardHp = player.combat.guardHp;

  ({ player: attacker, world } = act(attacker, world, { type: "stopFire" }, now));
  for (let i = 0; i < 40 && !player.combat.cracked; i++) {
    now += 1000;
    ({ player, world } = tick(player, world, now));
    if (player.combat.cracked) break;
    ({ player: attacker, world } = act(attacker, world, { type: "lockTarget", targetId: player.playerId }, now));
    ({ player: attacker, world } = act(attacker, world, { type: "fire", volley: "standard" }, now));
    ({ player, world } = tick(player, world, now));
  }
  const creditsBefore = player.credits;
  ({ player, world } = act(player, world, { type: "repairShell" }, now));
  extras.repairCost = creditsBefore - player.credits;

  ({ player, world } = act(player, world, { type: "undock" }, now));
  ({ player, world } = act(player, world, { type: "createGuild", guildId: `guild-${playerId}`, guildName: "Zero Pay Compact" }, now));
  let mate = createPlayer(`${playerId}-mate`, now);
  ({ player: mate, world } = act(mate, world, { type: "joinGuild", guildId: `guild-${playerId}` }, now));
  for (const hop of ["sunlit-garden", "twilight-canyon", "abyss-trench"] as const) {
    ({ player, world, now } = travelHop(player, world, now, hop));
  }
  player = { ...player, position: { ...zoneById("abyss-trench").guildAnchor!.position } };
  mate = { ...mate, zoneId: "abyss-trench", position: { ...player.position }, guildId: `guild-${playerId}` };
  ({ player, world } = act(player, world, { type: "deployOutpost", anchorId: "anchor-trench" }, now));
  extras.outpostHarvestBonus = harvestBonusFor(player, world);
  ({ player, world } = act(player, world, { type: "dock" }, now));

  const snap = snapshotPlayer(player, now, world);
  const fields = extractGameplayFields(snap, extras);
  fields.cargoCapacity = cargoCapacity(toGameplayStats(player));
  fields.speed = carrierSpeed(toGameplayStats(player));
  fields.outpostHarvestBonus = extras.outpostHarvestBonus ?? OUTPOST_HARVEST_BONUS;
  return { player, world, fields };
}

function act(player: PlayerState, world: WorldSocialState, action: GameAction, now: number) {
  const next = applyWorldAction(player, world, action, now);
  return { player: next.player, world: next.world };
}

function tick(player: PlayerState, world: WorldSocialState, now: number) {
  const next = tickPlayer(player, now, world);
  return { player: next.player, world: next.world };
}

function travelHop(player: PlayerState, world: WorldSocialState, now: number, dest: string) {
  const current = findCurrent(player.zoneId, dest);
  if (!current) throw new Error(`No current from ${player.zoneId} to ${dest}`);
  const gate = currentGate(current, player.zoneId);
  player = { ...player, position: { ...gate } };
  const jumped = applyWorldAction(player, world, { type: "jumpCurrent", toZoneId: dest }, now);
  const arrive = jumped.player.nav.jumpArriveAt ?? now + travelTicks(current.length, carrierSpeed(toGameplayStats(player))) * 1000;
  const arrived = tickPlayer(jumped.player, arrive, jumped.world);
  return { player: arrived.player, world: arrived.world, now: arrive };
}

export function ac6ParseProof() {
  parseCosmeticSkinPayload({
    skinId: "abyss-ember",
    slot: "carapace",
    color: "#ff6a3d",
    patternId: "ember-scale",
  });
  return emptyCosmetics();
}
