import { describe, expect, it } from "vitest";
import { QUALITY_PRESETS, detectQuality, resolveQuality } from "../src/index.js";

describe("graphics quality presets and auto-detect", () => {
  it("defines Low / Medium / High with increasing visual cost", () => {
    expect(QUALITY_PRESETS.low.pixelRatioCap).toBeGreaterThanOrEqual(1);
    expect(QUALITY_PRESETS.low.pixelRatioCap).toBeLessThan(QUALITY_PRESETS.medium.pixelRatioCap);
    expect(QUALITY_PRESETS.medium.pixelRatioCap).toBeLessThan(QUALITY_PRESETS.high.pixelRatioCap);
    expect(QUALITY_PRESETS.low.shadowMapSize).toBeLessThan(QUALITY_PRESETS.medium.shadowMapSize);
    expect(QUALITY_PRESETS.medium.shadowMapSize).toBeLessThan(QUALITY_PRESETS.high.shadowMapSize);
    expect(QUALITY_PRESETS.low.marineSnow).toBeLessThan(QUALITY_PRESETS.medium.marineSnow);
    expect(QUALITY_PRESETS.medium.marineSnow).toBeLessThan(QUALITY_PRESETS.high.marineSnow);
    expect(QUALITY_PRESETS.low.bloom).toBe(false);
    expect(QUALITY_PRESETS.low.caustics).toBe(false);
    expect(QUALITY_PRESETS.medium.caustics).toBe(true);
    expect(QUALITY_PRESETS.high.bloom).toBe(true);
    expect(QUALITY_PRESETS.high.ambientOcclusion).toBe(true);
    expect(QUALITY_PRESETS.high.shadows).toBe(true);
    expect(QUALITY_PRESETS.low.bubbleParticles).toBeLessThanOrEqual(QUALITY_PRESETS.high.bubbleParticles);
    expect(QUALITY_PRESETS.low.bubbleParticles).toBeGreaterThan(0);
    expect(QUALITY_PRESETS.low.bubbleParticles).toBeLessThan(QUALITY_PRESETS.medium.bubbleParticles);
    expect(QUALITY_PRESETS.high.bubbleParticles).toBeGreaterThanOrEqual(96);
    expect(QUALITY_PRESETS.high.trailSegments).toBeLessThanOrEqual(16);
  });

  it("falls back to Low on software renderers and Medium when detection data is missing", () => {
    expect(detectQuality({ renderer: "ANGLE (Google, Vulkan SwiftShader)" })).toBe("low");
    expect(detectQuality({})).toBe("medium");
    expect(detectQuality({ hardwareConcurrency: 4, renderer: "Intel UHD" })).toBe("low");
    expect(detectQuality({ hardwareConcurrency: 16, renderer: "NVIDIA GeForce", probeFps: 60 })).toBe("high");
    expect(detectQuality({ hardwareConcurrency: 16, renderer: "NVIDIA GeForce", probeFps: 22 })).toBe("low");
    expect(resolveQuality("high", "low")).toBe("high");
    expect(resolveQuality(null, "low")).toBe("low");
  });
});
