# Abyssal Carapace

Browser-hosted 3D underwater carrier game. This repository currently implements **Gate 1 (`AC-1` + `AC-2`)**: the Sunlit Shallows WebGL2 scene, seven local `.glb` models, and the Durable Object persisted core loop.

## Layout

- `shared/` — deterministic rules: 6 skill trees, Sunken Manuals, Levels I–V training math, 12-pilot hatchery, 2-parent traits, coral mining, 4 carapace bays, cargo pods, loaded-hauler speed.
- `client/` — Vite + TypeScript + Three.js WebGL2 client.
- `worker/` — Cloudflare Workers + `PlayerCarrierDO` Durable Object.
- `scripts/generate-glb-assets.mjs` — reproducible local `.glb` generator (no Replicate).

## Local run

```bash
npm install
npm run generate:models
npm run dev:worker
npm run dev:client
```

Open `http://127.0.0.1:5173`. Guest play needs no wallet or login. State is keyed by a local guest id and restored from Durable Object storage after reload.

## Gate 1 models

`client/public/models/`:

1. `turtle_carrier.glb`
2. `drone_miner.glb`
3. `drone_missile.glb`
4. `drone_ewar.glb`
5. `drone_scanner.glb`
6. `drone_guard.glb`
7. `module_cargo_pod.glb`

Replace these files with sculpted meshes later; the loader paths stay the same.

## Tests and builds

```bash
npm run typecheck
npm test
npm run build
```

Training times are real-time and server-timestamp driven. Gate 1 uses accelerated Level I–V durations so offline queue progress is observable in a short session.
