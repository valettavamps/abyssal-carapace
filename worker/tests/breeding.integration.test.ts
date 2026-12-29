import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { TRAIT_KEYS, type BreedOdds, type BreedingDepthFixtureResult, type PlayerSnapshot } from "@abyssal/shared";

async function api<T>(path: string, init?: RequestInit) {
  const res = await SELF.fetch(`https://carapace.test${path}`, init);
  const body = (await res.json()) as T;
  return { res, body };
}

describe("breeding depth API", () => {
  it("returns 10-trait genomes and server odds JSON", async () => {
    const playerId = "guest-breed-depth";
    const state = await api<PlayerSnapshot>(`/api/player/${playerId}/state`);
    const snap = state.body;
    expect(snap.hatchery.pilots.length).toBeGreaterThan(0);
    for (const pilot of snap.hatchery.pilots) {
      expect(Object.keys(pilot.traits)).toHaveLength(10);
      for (const key of TRAIT_KEYS) {
        expect(pilot.traits[key]).toBeGreaterThanOrEqual(1);
        expect(pilot.traits[key]).toBeLessThanOrEqual(10);
        expect(pilot.genome.traits[key].copies).toHaveLength(2);
      }
      expect(pilot.genome.signatureId).toBeTruthy();
    }
    const parentA = snap.hatchery.pilots[0]!.id;
    const parentB = snap.hatchery.pilots[1]!.id;
    const odds = await api<BreedOdds>(`/api/player/${playerId}/breed-odds?parentA=${parentA}&parentB=${parentB}`);
    expect(odds.res.ok).toBe(true);
    expect(odds.body.mutationChance).toBeGreaterThan(0);
    expect(odds.body.traits.harvest.min).toBeGreaterThanOrEqual(1);
    expect(odds.body.traits.harvest.hiddenGeneChance).toBeGreaterThanOrEqual(0);
    expect(odds.body.childSignature?.id || odds.body.signature.snail.id).toBeTruthy();
  });

  it("runs fixture:breeding-depth", async () => {
    const fixture = await api<BreedingDepthFixtureResult>("/api/fixtures/breeding-depth");
    expect(fixture.res.ok).toBe(true);
    expect(fixture.body.fixtureId).toBe("fixture:breeding-depth");
    expect(fixture.body.ac2d.allTenTraits).toBe(true);
    expect(fixture.body.ac2e.withinTolerance).toBe(true);
    expect(fixture.body.ac2g.crossSpeciesSignatures).toBe(0);
    expect(fixture.body.ac2h.lost).toBe(0);
  });
});
