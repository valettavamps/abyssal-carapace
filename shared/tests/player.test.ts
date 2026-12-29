import { describe, expect, it } from "vitest";
import { applyAction, createPlayer, snapshotPlayer } from "../src/index.js";

describe("authoritative player loop", () => {
  it("claims starter manuals, injects, queues training, and snapshots JSON", () => {
    let player = createPlayer("guest-1", 10);
    player = applyAction(player, { type: "claimStarter" }, 20);
    expect(player.skills.manuals).toHaveLength(6);
    const weapons = player.skills.manuals.find((m) => m.treeId === "weapons")!;
    player = applyAction(player, { type: "injectManual", manualId: weapons.id }, 30);
    player = applyAction(player, { type: "queueSkill", skillId: "torpedo_gunnery", targetLevel: 1 }, 40);
    const snap = snapshotPlayer(player, 40);
    expect(snap.training?.skillId).toBe("torpedo_gunnery");
    expect(snap.skills.injectedTrees).toContain("weapons");
    expect(snap.derived.cargoCapacity).toBeGreaterThan(0);
  });
});
