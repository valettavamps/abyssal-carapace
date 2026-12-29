# Coratide handoff (Dec 29, 2026)

This folder lets John's second Grok account pick up Coratide work while the main crew is out of weekly usage. The main crew resumes after Saturday, Jan 2, 2027 and reads `main` to see what changed.

## What Coratide is
A browser 3D "underwater EVE Online" MMO. You command a sea-turtle carrier, launch shell-drone swarms, breed pilots, and fight over reefs. Three.js client, Cloudflare Workers + Durable Objects server with a 1-second tick. The repo is still named `abyssal-carapace` (the old name), but all player-facing text says **Coratide**.

## Files here
- `v1-cut.md`: the binding plan. Gates, acceptance checks (AC-1 to AC-8), and Addenda A to D. Addendum C (pilot NFT rules) is **PROPOSED, not approved**. Addendum D (deep breeding) is binding.
- `DEV-BOT-CHARTER.md`: paste this as the description when creating the developer bot on the other account.

## Where things stand (main = 51bc925)
- Gate 1 (AC-1, AC-2): built. QA passed everything except the 30 FPS check, which needs John's laptop.
- Gate 2 (AC-3 ocean world, AC-4 drone combat, AC-5 guilds and outposts): built and merged. QA bugs (outpost repair, runway colors) fixed in PR #9. Only the laptop FPS check is open.
- Gate 3:
  - AC-6 (no paywalls, skins give 0 stats): merged (PR #6).
  - Deep breeding (Addendum D, 10 traits, hidden genes, mutations, species signatures): merged (PR #7).
  - AC-7 (Solana devnet wallet + skins + Paint-Bay fee): **PR #8, open, CI green, not merged.**
  - AC-8 (audio, stability, production deploy): not started.

## What's left on PR #8 (AC-7)
1. Re-run `fixture:ac7-devnet-skins` on real devnet (the last run fell back to a local validator because the devnet faucet ran dry; the test wallet needs at least 0.02 devnet SOL).
2. Hand-test with a real Phantom wallet on devnet (John or QA).
3. Live devnet test of the USDC fee path.
4. Test NFT skins on slots beyond the carapace (bay, drones, cargo pod, station).

## Known polish items (after Gate 3 or when John says)
- Phone thumb-joystick for steering, plus big fire / lock / drone buttons.
- Side panels cover too much of the screen; cleaner, collapsible layout.
- Breeding preview shows hidden-gene chance as only 0% or 100%; compute the real odds.
- Nicer coral, arches and lanterns (still crude). High graphics is heavy (~660k triangles).

## John's rules (must follow)
- Free assets only (CC0 or procedural). No paid image or 3D generation without John's OK.
- Solana **devnet only**. No mainnet, no real SOL/USDC, no stored keys, no custody of NFTs.
- **Never merge, deploy, or change Cloudflare** without John saying so in his own words. The live site (coratide.simforge-tick.workers.dev) stays on Gate 1 until he OKs a redeploy.
- One normal pull request against `main` per piece of work, never stacked. CI green, tests, and screenshots in the same pass.
- Keep jobs lean; John is cost-sensitive. Tell him roughly how big a job is before starting.
- Never commit secrets or print environment variables.
