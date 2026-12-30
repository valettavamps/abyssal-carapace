import { describe, expect, it } from "vitest";
import { DEFAULT_PAINT_BAY_TREASURY, isSolanaPubkey } from "../src/index.js";

describe("AC-7 public config shapes", () => {
  it("keeps the treasury as a public key only", () => {
    expect(isSolanaPubkey(DEFAULT_PAINT_BAY_TREASURY)).toBe(true);
    expect(DEFAULT_PAINT_BAY_TREASURY.length).toBeLessThan(50);
  });
});
