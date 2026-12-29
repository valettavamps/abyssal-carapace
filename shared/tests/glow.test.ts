import { describe, expect, it } from "vitest";
import { STANDARD_CYAN_GLOW, defaultDroneGlow, resolveDroneGlow } from "../src/index.js";

describe("drone bioluminescent glow defaults", () => {
  it("resolves missing glow config to standard cyan", () => {
    expect(resolveDroneGlow()).toEqual(STANDARD_CYAN_GLOW);
    expect(resolveDroneGlow({})).toEqual({ color: "#3ad4e6", patternId: "standard-cyan" });
    expect(defaultDroneGlow("miner").color).toBe("#3ad4e6");
  });
});
