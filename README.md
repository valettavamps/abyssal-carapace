# Coratide

Browser-hosted 3D underwater carrier game. Gate 1 (`AC-1` + `AC-2`) shipped the carrier scene and persisted core loop. Gate 2 (`AC-3`–`AC-5`) adds the 9-zone ocean, combat, guilds, and Dark Water outposts. Gate 3 (`AC-6`) keeps the core loop wallet-free: cosmetic skins are visual-only and stored apart from gameplay stats. Addendum D extends AC-2 with 10-trait genomes, hidden recessive genes, odds preview, species signatures, and save migration. `AC-7` adds optional Solana devnet wallet linking, cosmetic NFT reads, Magic Eden royalty checks, and a Paint-Bay SOL/USDC fee. The server never holds keys or NFTs. `AC-8` adds procedural Web Audio (UI click, underwater ambience, volley, sonar), persistent Settings volume/mute, Durable Object websocket reconnect with backoff, and visible cosmetic tints on every skin slot.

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
npm run fixture:ac5-guild-outpost
npm run fixture:ac6-zero-p2w
npm run fixture:breeding-depth
npm run fixture:ac7-devnet-skins
npm run fixture:ac8-audio-stability
```

Training times are real-time and server-timestamp driven. Gate 1 uses accelerated Level I–V durations so offline queue progress is observable in a short session.
