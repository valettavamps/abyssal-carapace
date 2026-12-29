import { LEVEL_BASE_MS, TREE_LABELS } from "./constants.js";
import type {
  SkillProgress,
  SkillQueueEntry,
  SkillState,
  SkillTreeId,
  SunkenManual,
} from "./types.js";
import { SKILL_TREES } from "./types.js";

export interface SkillDef {
  id: string;
  treeId: SkillTreeId;
  name: string;
  rank: number;
}

export const SKILL_CATALOG: SkillDef[] = [
  { id: "torpedo_gunnery", treeId: "weapons", name: "Torpedo Gunnery", rank: 1 },
  { id: "missile_projection", treeId: "weapons", name: "Missile Projection", rank: 2 },
  { id: "carapace_shield_operation", treeId: "carapace_shield_armor", name: "Carapace Shield Operation", rank: 1 },
  { id: "hull_armor_reinforcement", treeId: "carapace_shield_armor", name: "Hull Armor Reinforcement", rank: 2 },
  { id: "drone_operation", treeId: "drone_handling_guard", name: "Drone Operation", rank: 1 },
  { id: "guard_screen_tactics", treeId: "drone_handling_guard", name: "Guard Screen Tactics", rank: 2 },
  { id: "recon_scanning", treeId: "scanning_ewar", name: "Recon Scanning", rank: 1 },
  { id: "electronic_warfare", treeId: "scanning_ewar", name: "Electronic Warfare", rank: 2 },
  { id: "hatchery_management", treeId: "husbandry", name: "Hatchery Management", rank: 1 },
  { id: "trait_selection", treeId: "husbandry", name: "Trait Selection", rank: 2 },
  { id: "cargo_hold_expansion", treeId: "hauling_cargo", name: "Cargo Hold Expansion", rank: 1 },
  { id: "external_pod_fitting", treeId: "hauling_cargo", name: "External Pod Fitting", rank: 2 },
];

export function skillById(skillId: string): SkillDef | undefined {
  return SKILL_CATALOG.find((s) => s.id === skillId);
}

export function skillsForTree(treeId: SkillTreeId): SkillDef[] {
  return SKILL_CATALOG.filter((s) => s.treeId === treeId);
}

export function trainingDurationMs(skillId: string, targetLevel: number): number {
  const skill = skillById(skillId);
  if (!skill) throw new Error(`Unknown skill ${skillId}`);
  if (targetLevel < 1 || targetLevel > 5) throw new Error("Target level must be I–V");
  const base = LEVEL_BASE_MS[targetLevel as 1 | 2 | 3 | 4 | 5];
  return base * skill.rank;
}

export function skillPointsForLevel(rank: number, level: number): number {
  if (level <= 0) return 0;
  return Math.round(250 * rank * Math.sqrt(32) ** (level - 1));
}

export function emptySkillState(): SkillState {
  const levels: Record<string, number> = {};
  for (const skill of SKILL_CATALOG) levels[skill.id] = 0;
  return { manuals: [], injectedTrees: [], levels, queue: [] };
}

export function manualName(treeId: SkillTreeId): string {
  return `Sunken Manual / Etched Shell-Tablet: ${TREE_LABELS[treeId]}`;
}

export function isTreeInjected(state: SkillState, treeId: SkillTreeId): boolean {
  return state.injectedTrees.includes(treeId);
}

export function currentLevel(state: SkillState, skillId: string): number {
  return state.levels[skillId] ?? 0;
}

export function queuedLevel(state: SkillState, skillId: string): number {
  let level = currentLevel(state, skillId);
  for (const entry of state.queue) {
    if (entry.skillId === skillId) level = Math.max(level, entry.targetLevel);
  }
  return level;
}

export function canInjectManual(state: SkillState, manual: SunkenManual): string | null {
  if (manual.injected) return "Manual already injected";
  if (isTreeInjected(state, manual.treeId)) return "Skill tree already unlocked";
  return null;
}

export function canQueueSkill(state: SkillState, skillId: string, targetLevel: number): string | null {
  const skill = skillById(skillId);
  if (!skill) return "Unknown skill";
  if (!isTreeInjected(state, skill.treeId)) return "Inject the Sunken Manual for this tree first";
  if (targetLevel < 1 || targetLevel > 5) return "Levels are I–V";
  const next = queuedLevel(state, skillId) + 1;
  if (targetLevel !== next) return `Next trainable level is ${next}`;
  return null;
}

export function injectManual(state: SkillState, manualId: string): SkillState {
  const manuals = state.manuals.map((m) => ({ ...m }));
  const manual = manuals.find((m) => m.id === manualId);
  if (!manual) throw new Error("Manual not found");
  const reason = canInjectManual(state, manual);
  if (reason) throw new Error(reason);
  manual.injected = true;
  const injectedTrees = SKILL_TREES.filter(
    (tree) => tree === manual.treeId || state.injectedTrees.includes(tree),
  );
  return { ...state, manuals, injectedTrees: [...injectedTrees] };
}

export function enqueueSkill(state: SkillState, skillId: string, targetLevel: number, now: number): SkillState {
  const reason = canQueueSkill(state, skillId, targetLevel);
  if (reason) throw new Error(reason);
  const skill = skillById(skillId)!;
  const entry: SkillQueueEntry = {
    skillId,
    treeId: skill.treeId,
    targetLevel,
    startedAt: state.queue.length === 0 ? now : null,
    durationMs: trainingDurationMs(skillId, targetLevel),
  };
  return { ...state, queue: [...state.queue, entry] };
}

export function cancelQueueIndex(state: SkillState, index: number, now: number): SkillState {
  if (index < 0 || index >= state.queue.length) throw new Error("Invalid queue index");
  const queue = state.queue.filter((_, i) => i !== index).map((e) => ({ ...e }));
  if (queue[0] && queue[0].startedAt == null) queue[0].startedAt = now;
  if (index === 0 && queue[0]) queue[0].startedAt = now;
  return { ...state, queue };
}

/**
 * Advance training from server timestamps. Offline elapsed time completes
 * as many queued levels as the wall clock allows.
 */
export function advanceSkillQueue(state: SkillState, now: number): SkillState {
  const levels = { ...state.levels };
  const queue = state.queue.map((e) => ({ ...e }));
  if (queue.length === 0) return { ...state, levels, queue };

  if (queue[0]!.startedAt == null) queue[0]!.startedAt = now;

  while (queue.length > 0) {
    const active = queue[0]!;
    const startedAt = active.startedAt ?? now;
    active.startedAt = startedAt;
    const completesAt = startedAt + active.durationMs;
    if (now < completesAt) break;
    levels[active.skillId] = active.targetLevel;
    queue.shift();
    if (queue[0]) queue[0].startedAt = completesAt;
  }

  return { ...state, levels, queue };
}

export function activeTraining(state: SkillState, now: number): SkillProgress | null {
  const advanced = advanceSkillQueue(state, now);
  const active = advanced.queue[0];
  if (!active || active.startedAt == null) return null;
  const elapsedMs = Math.max(0, Math.min(active.durationMs, now - active.startedAt));
  return {
    skillId: active.skillId,
    treeId: active.treeId,
    targetLevel: active.targetLevel,
    startedAt: active.startedAt,
    completesAt: active.startedAt + active.durationMs,
    elapsedMs,
    remainingMs: Math.max(0, active.durationMs - elapsedMs),
    progress: active.durationMs === 0 ? 1 : elapsedMs / active.durationMs,
  };
}

export function treeLevelSum(state: SkillState, treeId: SkillTreeId): number {
  return skillsForTree(treeId).reduce((sum, skill) => sum + currentLevel(state, skill.id), 0);
}
