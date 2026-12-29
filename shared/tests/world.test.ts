import { describe, expect, it } from "vitest";
import {
  CURRENTS,
  ZONES,
  beaches,
  securityOrderedByDepth,
  travelTicks,
  zoneMap,
} from "../src/index.js";

describe("shore-to-depth 9-zone map", () => {
  it("lays out 3 tiers of 3 zones with rising depth and danger", () => {
    expect(ZONES).toHaveLength(9);
    expect(securityOrderedByDepth()).toBe(true);
    expect(ZONES.filter((zone) => zone.band === "sunlit_shallows")).toHaveLength(3);
    expect(ZONES.filter((zone) => zone.guildAnchor)).toHaveLength(3);
    expect(beaches().every((beach) => beach.lightColor.startsWith("#") && beach.runwayColor.startsWith("#"))).toBe(true);
    expect(new Set(beaches().map((beach) => beach.lightColor)).size).toBe(beaches().length);
    expect(new Set(beaches().map((beach) => beach.runwayColor)).size).toBe(beaches().length);
    expect(zoneMap().zones.flatMap((zone) => (zone.beach ? [zone.beach.runwayColor] : []))).toEqual(
      beaches().map((beach) => beach.runwayColor),
    );
    expect(CURRENTS.length).toBeGreaterThanOrEqual(8);
    expect(zoneMap().tiers).toHaveLength(3);
  });

  it("makes a loaded current hop take more ticks than an empty hop", () => {
    expect(travelTicks(120, 8)).toBeGreaterThan(travelTicks(120, 14));
  });
});
