import { describe, expect, it } from "vitest";
import {
  SKILL_CATALOG,
  SKILL_TREES,
  TREE_LABELS,
  activeTraining,
  advanceSkillQueue,
  canQueueSkill,
  emptySkillState,
  enqueueSkill,
  injectManual,
  trainingDurationMs,
} from "../src/index.js";

describe("Sunken Manuals and Levels I–V training", () => {
  it("defines all 6 locked skill trees", () => {
    expect(SKILL_TREES).toHaveLength(6);
    expect(Object.values(TREE_LABELS)).toEqual([
      "Weapons",
      "Carapace Shield & Armor",
      "Drone Handling & Guard Screens",
      "Scanning & EWAR",
      "Snail/Crab/Nautilus Husbandry",
      "Hauling / Cargo Bays",
    ]);
    for (const tree of SKILL_TREES) {
      expect(SKILL_CATALOG.some((s) => s.treeId === tree)).toBe(true);
    }
  });

  it("blocks training until the tree manual is injected", () => {
    const state = emptySkillState();
    expect(canQueueSkill(state, "torpedo_gunnery", 1)).toMatch(/Inject/);
  });

  it("injects a manual and unlocks the tree", () => {
    let state = emptySkillState();
    state = {
      ...state,
      manuals: [
        {
          id: "m1",
          treeId: "weapons",
          name: "Sunken Manual / Etched Shell-Tablet: Weapons",
          source: "starter",
          injected: false,
        },
      ],
    };
    state = injectManual(state, "m1");
    expect(state.injectedTrees).toContain("weapons");
    expect(state.manuals[0]?.injected).toBe(true);
    expect(canQueueSkill(state, "torpedo_gunnery", 1)).toBeNull();
  });

  it("advances queued levels from server timestamps including offline gaps", () => {
    let state = emptySkillState();
    state = {
      ...state,
      manuals: [
        {
          id: "m1",
          treeId: "weapons",
          name: "Weapons",
          source: "starter",
          injected: false,
        },
      ],
    };
    state = injectManual(state, "m1");
    const t0 = 1_000_000;
    state = enqueueSkill(state, "torpedo_gunnery", 1, t0);
    state = enqueueSkill(state, "torpedo_gunnery", 2, t0);
    const d1 = trainingDurationMs("torpedo_gunnery", 1);
    const mid = t0 + Math.floor(d1 / 2);
    const midProgress = activeTraining(state, mid);
    expect(midProgress?.progress).toBeGreaterThan(0.4);
    expect(midProgress?.progress).toBeLessThan(0.6);

    const afterOffline = t0 + d1 + 50;
    state = advanceSkillQueue(state, afterOffline);
    expect(state.levels.torpedo_gunnery).toBe(1);
    expect(state.queue[0]?.targetLevel).toBe(2);
    expect(state.queue[0]?.startedAt).toBe(t0 + d1);

    const d2 = trainingDurationMs("torpedo_gunnery", 2);
    state = advanceSkillQueue(state, t0 + d1 + d2 + 10);
    expect(state.levels.torpedo_gunnery).toBe(2);
    expect(state.queue).toHaveLength(0);
  });
});
