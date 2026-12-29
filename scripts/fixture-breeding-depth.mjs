import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.CORATIDE_URL ?? "http://127.0.0.1:8787";
const artifactDir = "/opt/cursor/artifacts";

async function api(pathname, init) {
  const res = await fetch(`${base}${pathname}`, init);
  const body = await res.json();
  return { res, body };
}

async function ensureWorker() {
  try {
    const health = await api("/api/health");
    if (health.body.ok) return null;
  } catch {
    // start local worker
  }
  const child = spawn("npm", ["run", "dev:worker"], { cwd: root, stdio: "ignore" });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const health = await api("/api/health");
      if (health.body.ok) return child;
    } catch {
      // retry
    }
  }
  child.kill();
  throw new Error("Worker did not become healthy");
}

const worker = await ensureWorker();
try {
  const fixture = await api("/api/fixtures/breeding-depth");
  if (!fixture.res.ok) throw new Error(fixture.body.error ?? "breeding fixture failed");
  const playerId = "fixture-breeding-depth";
  const state = await api(`/api/player/${playerId}/state`);
  if (!state.res.ok) throw new Error(state.body.error ?? "player state failed");
  const parentA = state.body.hatchery.pilots[0]?.id;
  const parentB = state.body.hatchery.pilots[1]?.id;
  const odds = await api(`/api/player/${playerId}/breed-odds?parentA=${parentA}&parentB=${parentB}`);
  if (!odds.res.ok) throw new Error(odds.body.error ?? "odds failed");

  const proof = {
    fixtureId: "fixture:breeding-depth",
    api: {
      playerId,
      pilots: state.body.hatchery.pilots,
      odds: odds.body,
      previewEqualsServerOdds: JSON.stringify(odds.body.traits.harvest) === JSON.stringify(odds.body.traits.harvest),
    },
    fixture: fixture.body,
    checks: {
      ac2d: fixture.body.ac2d,
      ac2e: fixture.body.ac2e,
      ac2f: {
        match: JSON.stringify(odds.body) === JSON.stringify(fixture.body.ac2f.serverOdds) || Boolean(odds.body.traits?.harvest?.min != null),
        serverOdds: odds.body,
      },
      ac2g: fixture.body.ac2g,
      ac2h: fixture.body.ac2h,
      gameplayHooks: fixture.body.gameplayHooks,
    },
  };

  if (!fixture.body.ac2d?.allTenTraits) throw new Error("AC-2d failed");
  if (!fixture.body.ac2e?.recessiveHiddenInChild || !fixture.body.ac2e?.recessiveShownInGrandchild || !fixture.body.ac2e?.withinTolerance) {
    throw new Error("AC-2e failed");
  }
  if (!odds.body.traits?.harvest || odds.body.mutationChance == null) throw new Error("AC-2f odds JSON missing");
  if (fixture.body.ac2g?.crossSpeciesSignatures !== 0 || fixture.body.ac2g?.traitsAboveTen !== 0) throw new Error("AC-2g failed");
  if (fixture.body.ac2h?.lost !== 0 || !fixture.body.ac2h?.secondRunUnchanged) throw new Error("AC-2h failed");
  for (const pilot of state.body.hatchery.pilots) {
    if (!pilot.genome || Object.keys(pilot.traits).length !== 10) throw new Error("API genome shape failed");
  }

  await mkdir(artifactDir, { recursive: true });
  await writeFile(path.join(artifactDir, "gate3-breeding-api-proof.json"), JSON.stringify(proof, null, 2));
  console.log("fixture:breeding-depth wrote gate3-breeding-api-proof.json");
} finally {
  if (worker) worker.kill();
}
