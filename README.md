# Coratide

Browser-hosted 3D underwater carrier game. Gate 1 (`AC-1` + `AC-2`) shipped the carrier scene and persisted core loop. Gate 2 PR A (`AC-3`) adds the shore-to-depth 9-zone ocean, Home Reef, currents, stations, sonar overview, recon exploration, and bookmarks. Gate 2 PR B (`AC-4`) adds 1-second combat, cracked-shell defeat, loot, repair, and packet validation. Gate 2 PR C (`AC-5`) adds guilds and Dark Water outpost stations. Gate 2 PR B (`AC-4`) adds 1-second authoritative drone-first PvP/PvE, Carapace Shield gating, Cracked-Shell full loot, repair bills, and buried-egg backup hatches.

## Layout

- `shared/` — deterministic rules: 6 skill trees, Sunken Manuals, Levels I–V training math, 12-pilot hatchery, 2-parent traits, coral mining, 4 carapace bays, cargo pods, loaded-hauler speed.
- `client/` — Vite + TypeScript + Three.js WebGL2 client.
- `worker/` — Cloudflare Workers + `PlayerCarrierDO` Durable Object.
- `client/public/models/` — sculpted Gate 1 PBR `.glb` pack plus `manifest.json`.

## Local run

```bash
npm install
npm run dev:worker
npm run dev:client
```

Open `http://127.0.0.1:5173`. Guest play needs no wallet or login. State is keyed by a local guest id and restored from Durable Object storage after reload.

## Gate 1 models

`client/public/models/`:

1. `sea_turtle_carrier.glb`
2. `drone_shell_miner.glb`
3. `drone_shell_missile.glb`
4. `drone_shell_ewar.glb`
5. `drone_shell_scanner.glb`
6. `drone_shell_guard.glb`
7. `module_cargo_pod.glb`

These are the committed sculpted PBR assets. Do not regenerate placeholder meshes over them.

## Tests and builds

```bash
npm run typecheck
npm test
npm run build
npm run fixture:ac4-combat
```

Training times are real-time and server-timestamp driven. Gate 1 uses accelerated Level I–V durations so offline queue progress is observable in a short session.
