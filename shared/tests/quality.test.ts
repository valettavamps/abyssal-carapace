import { describe, expect, it } from "vitest";
import {
  PHONE_QUALITY_PRESETS,
  QUALITY_PRESETS,
  antialiasForRenderer,
  detectQuality,
  isPhoneLikeDevice,
  qualityPresetsFor,
  resolveQuality,
} from "../src/index.js";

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

  it("turns antialias off for software renderers and on for typical GPUs", () => {
    expect(antialiasForRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 16.0.0)), SwiftShader driver)")).toBe(false);
    expect(antialiasForRenderer("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(false);
    expect(antialiasForRenderer("ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)")).toBe(true);
    expect(antialiasForRenderer("ANGLE (AMD, AMD Radeon RX 6800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(true);
    expect(antialiasForRenderer("ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(true);
    expect(antialiasForRenderer("ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)")).toBe(true);
    expect(antialiasForRenderer("Microsoft Basic Render Driver")).toBe(false);
    expect(antialiasForRenderer("ANGLE (NVIDIA, NVIDIA GeForce RTX 3080)", { majorPerformanceCaveat: true })).toBe(false);
  });

  it("defaults phones to Low and still honors a saved quality choice", () => {
    expect(isPhoneLikeDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", width: 390, height: 844 })).toBe(true);
    expect(isPhoneLikeDevice({ userAgent: "Mozilla/5.0 (Linux; Android 14)", maxTouchPoints: 5, width: 412, height: 915 })).toBe(true);
    expect(isPhoneLikeDevice({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 0, width: 1440, height: 900 })).toBe(false);
    expect(isPhoneLikeDevice({ forcePhone: true })).toBe(true);
    expect(detectQuality({ phoneLike: true, hardwareConcurrency: 8, renderer: "Apple GPU", probeFps: 60 })).toBe("low");
    expect(resolveQuality("medium", "low")).toBe("medium");
    expect(resolveQuality(null, detectQuality({ phoneLike: true }))).toBe("low");
  });

  it("caps phone High below desktop High so AO, bloom, and 2x pixel ratio stay off", () => {
    const phoneHigh = qualityPresetsFor(true).high;
    expect(phoneHigh.ambientOcclusion).toBe(false);
    expect(phoneHigh.bloom).toBe(false);
    expect(phoneHigh.pixelRatioCap).toBeLessThanOrEqual(1.25);
    expect(phoneHigh.shadowMapSize).toBeLessThan(QUALITY_PRESETS.high.shadowMapSize);
    expect(phoneHigh.coralInstances).toBeLessThan(QUALITY_PRESETS.high.coralInstances);
    expect(PHONE_QUALITY_PRESETS.low.pixelRatioCap).toBe(QUALITY_PRESETS.low.pixelRatioCap);
    expect(qualityPresetsFor(false).high.ambientOcclusion).toBe(true);
  });
});
