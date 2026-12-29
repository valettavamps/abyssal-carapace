import { describe, expect, it } from "vitest";
import { trainingDurationMs } from "@abyssal/shared";
import { MemoryStorage, PlayerCarrierEngine } from "../src/engine.js";

describe("PlayerCarrierEngine persistence and offline training", () => {
  it("persists mining, breeding, manuals, bays, and restores after reload", async () => {
    const storage = new MemoryStorage();
    let now = 1_000_000;
    const engine = new PlayerCarrierEngine(storage, () => now, storage);

    await engine.act("guest-persist", { type: "claimStarter" });
    let snap = await engine.snapshot("guest-persist");
    const weapons = snap.skills.manuals.find((m) => m.treeId === "weapons")!;
    const hauling = snap.skills.manuals.find((m) => m.treeId === "hauling_cargo")!;
    await engine.act("guest-persist", { type: "injectManual", manualId: weapons.id });
    await engine.act("guest-persist", { type: "injectManual", manualId: hauling.id });
    await engine.act("guest-persist", { type: "queueSkill", skillId: "torpedo_gunnery", targetLevel: 1 });
    await engine.act("guest-persist", { type: "launchDrone", role: "miner" });
    await engine.act("guest-persist", { type: "assignMiner" });
    snap = await engine.snapshot("guest-persist");
    const parentA = snap.hatchery.pilots[0]!.id;
    const parentB = snap.hatchery.pilots[1]!.id;
    await engine.act("guest-persist", { type: "breed", parentA, parentB, seed: 7 });
    await engine.act("guest-persist", { type: "fitBay", bayIndex: 3, fitting: "cargo_pod" });

    now += 3500;
    const beforeReload = await engine.snapshot("guest-persist");
    expect(beforeReload.coralOre).toBeGreaterThan(5);
    expect(beforeReload.hatchery.pilots.length).toBe(7);
    expect(beforeReload.derived.cargoPodCount).toBe(1);
    expect(beforeReload.training?.progress).toBeGreaterThan(0.3);

    const reloaded = new PlayerCarrierEngine(storage, () => now + 2000, storage);
    const after = await reloaded.snapshot("guest-persist");
    expect(after.coralOre).toBeGreaterThanOrEqual(beforeReload.coralOre);
    expect(after.hatchery.pilots.map((p) => p.id)).toEqual(beforeReload.hatchery.pilots.map((p) => p.id));
    expect(after.hatchery.pilots.at(-1)?.parentIds).toEqual([parentA, parentB]);
    expect(after.skills.injectedTrees).toEqual(expect.arrayContaining(["weapons", "hauling_cargo"]));
    expect(after.bays[3]?.fitting).toBe("cargo_pod");
    expect(after.derived.cargoCapacity).toBe(beforeReload.derived.cargoCapacity);
    expect(after.derived.speed).toBeLessThan(14);
    expect(after.training?.elapsedMs ?? 0).toBeGreaterThan(beforeReload.training?.elapsedMs ?? 0);
  });

  it("completes Level I from offline elapsed server time", async () => {
    const storage = new MemoryStorage();
    let now = 5_000_000;
    const engine = new PlayerCarrierEngine(storage, () => now, storage);
    await engine.act("guest-train", { type: "claimStarter" });
    const snap = await engine.snapshot("guest-train");
    const weapons = snap.skills.manuals.find((m) => m.treeId === "weapons")!;
    await engine.act("guest-train", { type: "injectManual", manualId: weapons.id });
    await engine.act("guest-train", { type: "queueSkill", skillId: "torpedo_gunnery", targetLevel: 1 });
    now += trainingDurationMs("torpedo_gunnery", 1) + 25;
    const after = await engine.snapshot("guest-train");
    expect(after.skills.levels.torpedo_gunnery).toBe(1);
    expect(after.training).toBeNull();
  });
});
