import { describe, expect, it } from "vitest";
import {
  AC5_FIXTURE_ID,
  applyWorldAction,
  assertAc5Fixture,
  createPlayer,
  emptyWorldSocial,
  isOutpostVulnerable,
  runAc5Fixture,
  validateClientPacket,
  zoneById,
} from "../src/index.js";

describe("AC-5 guild outpost fixture", () => {
  it("runs fixture:ac5-guild-outpost across roster, deploy, dock, window, and destroy rules", () => {
    const result = runAc5Fixture();
    expect(result.fixtureId).toBe(AC5_FIXTURE_ID);
    expect(result.rosterShared).toBe(true);
    expect(result.deploy.anchorId).toBe("anchor-trench");
    expect(result.refusedOutsideDarkWater.rejected).toBe(true);
    expect(result.dockRepair.memberDocked).toBe(true);
    expect(result.dockRepair.repaired).toBe(true);
    expect(result.dockRepair.shieldAfterDamage).toBeLessThan(result.dockRepair.shieldBeforeDamage);
    expect(result.dockRepair.hullAfterRepair).toBe(result.dockRepair.maxHull);
    expect(result.dockRepair.shieldAfterRepair).toBe(result.dockRepair.maxShield);
    expect(result.refusedNonMemberDock.rejected).toBe(true);
    expect(result.outsideWindow.damage).toBe(0);
    expect(result.insideWindow.destroyed).toBe(true);
    expect(result.insideWindow.anchorCleared).toBe(true);
    expect(result.guildBookmarkUsesMembership).toBe(true);
    expect(result.wardenHighsecStillWorks).toBe(true);
    expect(isOutpostVulnerable(Date.UTC(2026, 5, 15, 17, 50, 0))).toBe(false);
    expect(isOutpostVulnerable(Date.UTC(2026, 5, 15, 18, 10, 0))).toBe(true);
    assertAc5Fixture(result);
  });

  it("rejects forged guild and anchor ids", () => {
    const player = createPlayer("ac5-forge", 100);
    const guild = validateClientPacket(player, { type: "joinGuild", guildId: "??guild", seq: 1 }, 100, { requireSeq: true });
    expect(guild.ok).toBe(false);
    const anchor = validateClientPacket(player, { type: "deployOutpost", anchorId: "??anchor", seq: 1 }, 100, { requireSeq: true });
    expect(anchor.ok).toBe(false);
  });

  it("locks an outpost after the injectable clock jumps into the window", () => {
    const outside = Date.UTC(2026, 5, 15, 12, 0, 0);
    const inside = Date.UTC(2026, 5, 15, 18, 30, 0);
    let world = emptyWorldSocial();
    let founder = createPlayer("jump-founder", outside);
    let mate = createPlayer("jump-mate", outside);
    let rival = createPlayer("jump-rival", outside);
    founder = applyWorldAction(founder, world, { type: "createGuild", guildId: "guild-jump", guildName: "Jump" }, outside).player;
    world = applyWorldAction(founder, world, { type: "createGuild", guildId: "guild-jump", guildName: "Jump" }, outside).world;
    mate = applyWorldAction(mate, world, { type: "joinGuild", guildId: "guild-jump" }, outside).player;
    world = applyWorldAction(mate, world, { type: "joinGuild", guildId: "guild-jump" }, outside).world;
    founder = { ...founder, zoneId: "abyss-trench", position: { ...zoneById("abyss-trench").guildAnchor!.position } };
    rival = { ...rival, zoneId: "abyss-trench", position: { ...zoneById("abyss-trench").guildAnchor!.position } };
    const deployed = applyWorldAction(founder, world, { type: "deployOutpost", anchorId: "anchor-trench" }, outside);
    world = deployed.world;
    const locked = applyWorldAction(rival, world, { type: "lockTarget", targetId: "outpost-anchor-trench" }, inside);
    expect(locked.player.combat.lockTargetId).toBe("outpost-anchor-trench");
  });

  it("restores a damaged docked guild member on the next snapshot after outpost repair", () => {
    const result = runAc5Fixture();
    expect(result.dockRepair.shieldAfterDamage).toBeLessThan(result.dockRepair.shieldBeforeDamage);
    expect(result.dockRepair.hullAfterRepair).toBe(result.dockRepair.maxHull);
    expect(result.dockRepair.shieldAfterRepair).toBe(result.dockRepair.maxShield);
    expect(result.dockRepair.repaired).toBe(true);
  });

  it("refuses a solo guild deploy", () => {
    let world = emptyWorldSocial();
    let player = createPlayer("solo-founder", 10);
    const created = applyWorldAction(player, world, { type: "createGuild", guildId: "guild-solo", guildName: "Solo" }, 10);
    player = { ...created.player, zoneId: "abyss-trench", position: { ...zoneById("abyss-trench").guildAnchor!.position } };
    expect(() => applyWorldAction(player, created.world, { type: "deployOutpost", anchorId: "anchor-trench" }, 20)).toThrow(/at least 2/);
  });
});
