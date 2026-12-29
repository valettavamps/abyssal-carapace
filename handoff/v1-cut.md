Decision needed: none. This cut is ACTIVE / LOCKED (captain's approval and Decisions 1–7 relayed by Chief · Chief of Staff on Mon 2026-12-28, 7:35 PM ET).

# Abyssal Carapace — V1 Binding Cut (2026-12-28)

**Status: ACTIVE / LOCKED (together with Addenda A, B and D; Addendum C is PROPOSED and not binding). Title is now Coratide (Addendum B1); "Abyssal Carapace" below is the former title.** Captain approval and Locked Decisions 1–7 were relayed by Chief · Chief of Staff on Mon 2026-12-28 (7:35 PM ET); Addendum A (EVE-style in-zone navigation & active exploration) added 7:53 PM ET. Gate 1 engineering (`AC-1` → `AC-2`) is unlocked to begin.
**Product instance:** *Abyssal Carapace* — PvP-heavy, browser-hosted 3D underwater *EVE Online*–style game, deployed on **Cloudflare** (WebGL2/WebGPU + `.glb` 3D models) with optional **Solana** cosmetic skins.
**Repo / Deploy surface:** Cloudflare Pages/Workers + Durable Objects (authoritative 1-second server ticks).
**Art on disk:** `/workspace/sea-eve/concepts/` (`turtle_carrier_hero.png`, `turtle_carrier_white.png`, `drone_shell_miner.png`, `drone_shell_missile.png`, `drone_shell_ewar.png`, `drone_shell_scanner.png`). *New V1 art assets needed for Gate 1:* 5th shell drone (**Guard / Tank Drone** — armored clam/barnacle-shell screen) and **bolted-on external cargo pods** for the Sea Turtle carapace.

---

## 1. Title & Elevator Pitch

**Locked Title:** **Abyssal Carapace**

**Elevator Pitch:**
Command a colossal Sea Turtle Carrier bolted with modular drone bays and external cargo pods, launching swarms of bred snail, crab, and nautilus pilots across a ruthless underwater frontier. Ride glowing ocean currents from safe sunlit reefs into lawless abyssal dark water to mine coral, escort slow hauler convoys, win drone-first PvP battles, and hold guild stations—zero download in your browser, zero pay-to-win, with optional on-chain Solana skins you truly own.

---

## 2. Outcome (One Sentence)

A player opens a Cloudflare web link on an everyday laptop, commands a 3D Sea Turtle Carrier with bred shelled-creature drones and classic EVE real-time skillbook training across 3 ocean security tiers, fights drone-first PvP/PvE battles with cracked-shell full-loot stakes over coral reefs, hauler convoys, and dark-water guild stations, and optionally equips on-chain Solana cosmetic skins with zero pay-to-win advantage.

---

## 3. Locked Captain Decisions (2026-12-28)

1. **Title:** **Abyssal Carapace**.
2. **Combat Style:** **EVE-style tactical real-time** — 1-second authoritative server ticks; lock targets, orbit, command drone wings, smooth 60 FPS target browser 3D (≥30 FPS minimum on integrated-GPU laptops).
3. **Drone-First Combat & Cracked-Shell Defeat:**
   - **No one-shotting carriers:** Combine a trainable **Carapace Shield** (with damage-gate/buffer) and **Guard / Tank Drones** (5th physical drone role — armored clam/barnacle-shell screens that intercept and soak damage aimed at the Sea Turtle) so attackers **must win the drone battle first** before damaging the carrier shell.
   - **Cracked-Shell defeat (full-loot PvP):** When defeated, the turtle does not die — its shell becomes **cracked/unusable**, dropping everything inside the shell (cargo, fitted bays, onboard and deployed drones). The player respawns at their **Home Reef / Home Station** and can either **pay an in-game repair bill** or **swap immediately into a pre-fitted backup shell** parked in their home dock.
4. **Classic EVE Skillbook / Manual Training:**
   - Players buy (at stations) or loot/salvage **Sunken Manuals / Etched Shell-Tablets** and inject them to unlock prerequisite skill trees, then queue **Levels I–V** training in **real time (including offline)**.
   - 6 skill trees in V1: **Weapons**, **Carapace Shield & Armor**, **Drone Handling & Guard Screens**, **Scanning & EWAR**, **Snail/Crab/Nautilus Husbandry**, and **Hauling / Cargo Bays**.
5. **Hauling & External Cargo Bays (Core Pillar):**
   - Trainable **Cargo / Loading Bay** skillbooks unlock larger internal loading bays and/or **bolted-on external cargo pods** on the Sea Turtle's shell.
   - Loaded hauler builds move **slower** through ocean currents and trade combat bay slots for cargo capacity, encouraging **guild escort squadrons and convoy PvP** across Twilight Drop-Off and Abyssal Dark Water.
6. **Guild Stations:** **3 simple Dark-Water outpost anchors in V1** (1 per Abyssal Dark Water zone).
7. **Paint-Bay Skin Fee Payment in V1:** **SOL & USDC only in V1** (no custom token, no custody/KYC, Magic Eden enforced royalties, full core game playable without a wallet).

---

## 4. Core Playable Loop

### Minute-to-minute loop
1. **Undock & scan:** Leave safe reef waters and launch Recon Scanner drones to spot coral nodes, deep-sea NPCs, and rival carriers or hauler convoys along nearby ocean currents.
2. **Harvest, haul, or hunt:** Deploy Coral-Reef Miners and load external cargo pods (moving slower with heavier hauls), or ambush rival carriers/convoys using Missile/Torpedo Boats, EWAR Jammers, and Guard/Tank Drone screens.
3. **Win the drone screen first:** Protect your carrier with Carapace Shield buffers and Guard/Tank Drones; break the enemy's drone wing before cracking their shell, then loot the wreck and ride a glowing current home.

### Day-to-day loop
1. **Inject manuals & train offline:** Buy or loot Sunken Manuals / Etched Shell-Tablets, inject them to unlock prerequisites, and queue Levels I–V training across all 6 trees in real time (continuing while logged out).
2. **Breed pilots & prep backup shells:** Breed shelled pilots in your carrier hatchery for stronger traits, refit your carapace bays (combat carrier vs. heavy hauler), and keep a pre-fitted backup shell parked at your Home Reef/Station for instant re-entry after a cracked-shell defeat.
3. **Escort convoys & hold guild turf:** Run guild-escorted hauler convoys across Twilight Drop-Off and Abyssal Dark Water, and deploy, supply, defend, or raid the 3 Dark-Water Guild Outpost Stations.

---

## 5. Scope: What's IN V1 vs. What's OUT / V2+

### IN V1 (Locked Vertical Slice)
- **Browser 3D on Cloudflare:** Zero-download WebGL2 (WebGPU optional) client using `.glb` models, targeting 60 FPS (≥30 FPS minimum on integrated-GPU laptops). Authoritative 1-second-tick multiplayer zones on Cloudflare Workers + Durable Objects.
- **1 Carrier Hull + 4 Modular Carapace Bays + External Cargo Pods:** The Sea Turtle Carrier with 4 customizable bay slots (swap between drone launch bays and bolted-on external cargo pods), plus Home Dock storage for backup pre-fitted shells.
- **5 Physical Shell Drones** launching from and returning to visible carapace bays:
  1. **Coral-Reef Miner** (snail pilot) — harvests coral ore.
  2. **Missile/Torpedo Boat** (auger shell) — main offensive damage dealer.
  3. **EWAR Jammer** (nautilus shell) — disrupts enemy target locks and drone control.
  4. **Recon Scanner** (scallop shell) — widens detection range and reveals current ambushes.
  5. **Guard / Tank Drone** (armored clam/barnacle shell) — intercepts and soaks incoming damage aimed at the Sea Turtle carrier.
- **Drone-First Combat & Cracked-Shell Defeat:** Trainable Carapace Shield with damage-gate/buffer (no one-shotting carriers), Guard Drone interception, cracked-shell full-loot drop (cargo, fitted bays, onboard/deployed drones), Home Reef/Station respawn, in-game repair bill, and instant swap to a parked backup shell.
- **Classic EVE Skillbooks & Pilot Breeding:** Buy/loot **Sunken Manuals / Etched Shell-Tablets**, inject to unlock prerequisites, queue Levels I–V in real time (including offline) across all 6 skill trees; plus carrier hatchery (up to 12 bred shelled pilots, 4 species, 3 inheritable traits, 2-parent breeding with odds preview).
- **Hauling & Convoy Trade-Offs:** Trainable Cargo/Loading Bay skillbooks unlocking larger internal bays and bolted-on external cargo pods; loaded haulers sacrifice combat bay slots and travel slower through ocean currents.
- **9-Zone Ocean Map Across 3 Security Tiers** (connected by glowing **ocean currents**):
  - **Sunlit Shallows (3 zones, High-Sec):** Starter reefs, Home Reef/Station docking, tutorial, instant NPC Reef Warden punishment for PvP aggression.
  - **Twilight Drop-Off (3 zones, Low-Sec):** Richer reefs, hostile deep-sea NPCs, open PvP with no automatic NPC rescue.
  - **Abyssal Dark Water (3 zones, Null-Sec):** Highest-value coral/salvage, abyssal NPCs, unrestricted PvP, and **3 contestable Guild Outpost Station anchors** (1 per zone).
- **Guilds & Dark-Water Outpost Stations:** Guilds up to 25 members, shared roster & chat, deployable Outpost Stations at the 3 Dark-Water anchors (forward repair/re-arm dock + local harvest bonus, vulnerable during a daily window).
- **Clean, Zero-P2W Solana Cosmetics (No Custom Token):** Full core game playable with guest/email login and **no crypto wallet**. Optional Phantom/Solflare connect reads on-chain cosmetic NFTs (carapace, bay, drone, cargo pod, station skins — 0 stat effect), tradable off-platform on **Magic Eden** with enforced royalties (zero custody/KYC on our servers). In-game **Paint-Bay Skin Activation fee** paid in **SOL or USDC only in V1**.
- **Basic Audio & Settings:** UI clicks, underwater ambience, volley/sonar SFX, and a persistent volume/mute slider in Settings.

### OUT / V2+ (Explicitly Parked — Do Not Sneak Into V1)
- **No custom governance, utility, or fundraiser token** (permanently out).
- **No in-game secondary marketplace, wallet custody, or escrow** (Magic Eden handles trading).
- **No USD/fiat card checkout for Paint-Bay fees in V1** (SOL & USDC only in V1; USD optional in V1.1).
- **No additional carrier hull classes** (e.g., giant crab battleships, whale dreadnoughts) — V1 has 1 Sea Turtle Carrier hull.
- **No 100-zone MMO sprawl, procedural dungeons, or multi-guild alliance sovereignty politics** — V1 is 9 hand-tuned zones.
- **No regional EVE order-book auction house** — V1 uses a simple NPC coral exchange + direct loot/guild bank.
- **No artist UGC skin minting portal** — parked for V1.1.
- **No multi-stage (3-timer) station sieges or walkable station interiors** — V1 stations use 1 anchor and 1 daily vulnerability window.
- **No mobile touch client, native desktop/Steam builds, or in-game voice chat.**

---

## 6. Measurable V1 Acceptance Criteria

| ID | Requirement | Proof Type | QA Pass Rule |
|---|---|---|---|
| **AC-1** | **Browser 3D Carrier, 5 Physical Drone Roles & External Cargo Pod.** Game loads via Cloudflare URL with zero download; player steers the 3D Sea Turtle Carrier in Sunlit Shallows, physically launches/recalls all **5 shell drone types** (Miner, Missile/Torpedo, EWAR Jammer, Recon Scanner, **Guard/Tank**), and visibly mounts an **external cargo pod** on a carapace bay at 60 FPS target (≥30 FPS min on integrated-GPU laptops). | `logged-out share URL` + `screenshot` | **QA: pass if** guest client opens URL with 0 load errors, ≥30 FPS measured over 60s, and screenshots show all 5 distinct `.glb` shell drones launching/docking plus a bolted-on external cargo pod on the turtle carapace. |
| **AC-2** | **Mining, Breeding, Classic EVE Skillbooks (Offline Queue) & Hauler Fitting.** Player mines coral, breeds 2 shelled pilots into 1 offspring with inherited traits, buys/loots and injects a **Sunken Manual / Etched Shell-Tablet**, queues a skill (Levels I–V) that advances in **real time while offline**, and fits an external cargo pod trading off a combat bay; all state persists across reload/offline gap. | `API JSON` + `screenshot` | **QA: pass if** server state JSON confirms manual injection unlocks the tree, skill timer advances accurately across an offline disconnect/reconnect, ore + offspring traits + cargo bay capacity persist identically across reload, and UI reflects all updates. |
| **AC-3** | **Ocean Currents, 3 Security Tiers, In-Zone Right-Click Fast-Travel & Active Exploration (Addendum A).** Player rides ocean currents across Sunlit Shallows (high-sec), Twilight Drop-Off (low-sec), and Abyssal Dark Water (null-sec), with loaded hauler builds traveling slower. In-zone Sonar Overview & 3D markers support right-click Approach / Orbit / Slipstream-to-range to known landmarks. Hidden anomalies (uncharted reefs, sunken wrecks with Sunken Manuals, hunting pockets) stay hidden until revealed by **Recon / Scanner Drone** sweeps, and can be saved as personal or **guild-shared bookmarks**. Shallows PvP triggers immediate NPC Warden response; Twilight/Abyssal allows free PvP. | `fixture id` + `API JSON` + `screenshot` | **QA: pass if** zone-traversal fixture visits all 3 tiers via currents with loaded hauler strictly slower; right-click slipstream reaches a known landmark; a hidden anomaly is absent from default Overview JSON, appears after a Recon Drone sweep, saves as a personal and guild-shared bookmark, and a guildmate slipstreams to it; Shallows aggression triggers Warden response within 5s and Twilight/Abyssal logs 0 Warden intervention. |
| **AC-4** | **1s-Tick Drone-First PvP/PvE & Cracked-Shell Defeat.** Two live browser clients in Twilight or Abyssal fight on authoritative 1-second server ticks. **Guard/Tank Drones** intercept/soak damage and the **Carapace Shield damage-gate** prevents one-shotting the carrier before the drone screen is broken. On defeat, the carrier becomes **Cracked Shell** (dropping cargo, fitted bays & drones as full loot), respawns at Home Reef/Station, and supports both **in-game repair bill** and **instant swap into a pre-fitted backup shell**. | `API JSON` + `screenshot` | **QA: pass if** combat log proves Guard Drones absorb carrier-targeted hits and Carapace Shield blocks one-shot kills; defeat drops exact full-loot items and marks shell cracked; player can both pay repair to restore a cracked shell and instantly undock in a pre-fitted backup shell; tampered client packets are rejected. |
| **AC-5** | **Guilds & 3 Dark-Water Outpost Stations.** A guild of ≥2 players deploys an Outpost Station on one of the 3 Abyssal Dark Water anchors (1 per zone), docks to repair/re-arm, and a rival player damages/destroys it during its vulnerability window. | `API JSON` + `screenshot` | **QA: pass if** station JSON confirms deployment on a Dark Water anchor, guild docking/repair succeeds, attacks outside the vulnerability window deal 0 damage, and attacks inside the window destroy the station and clear the anchor. |
| **AC-6** | **Zero-P2W & Wallet-Free Core Game.** A fresh account with no Solana wallet completes AC-1 through AC-5 with zero paywalls, and server balance checks prove equipped cosmetic skins apply 0 combat, shield, speed, training, or mining modifiers. | `API JSON` + `fixture id` | **QA: pass if** full loop succeeds without connecting any wallet, and stat-comparison fixture between skinned and unskinned identical carriers returns 0 numeric differences across all gameplay fields. |
| **AC-7** | **Solana Cosmetic Skins & SOL/USDC Paint-Bay Fee.** Linking Phantom/Solflare reads an on-chain cosmetic NFT, completes the Paint-Bay activation fee in **SOL or USDC**, renders the skin on the 3D carrier/drone/station, and verifies Magic Eden enforced-royalty metadata with zero key/asset custody on our servers. | `API JSON` + `screenshot` + `SHA` | **QA: pass if** Solana tx signature verifies, Paint-Bay receipt JSON logs the SOL/USDC fee, screenshot shows the applied 3D skin, royalty metadata passes Magic Eden spec, and server audit confirms 0 stored private keys or custodied NFTs. |
| **AC-8** | **Cloudflare Production Deploy, Audio & Stability.** Live production deploy on Cloudflare from one merged `main` SHA passes all checks with 0 uncaught console errors, clean reconnect on refresh, and working audio volume/mute persistence. | `logged-out share URL` + `SHA` + `screenshot` | **QA: pass if** all AC-1..AC-8 pass on the same merged `main` SHA deployed live on Cloudflare, Settings volume/mute persists after reload, and browser console shows 0 uncaught errors. |

---

## 7. Unlock Order (Locked)

1. **Gate 1 — Playable 3D Core & Progression:** `AC-1` → `AC-2` *(UNLOCKED NOW — must PASS before multiplayer PvP or economy work unlocks)*.
2. **Gate 2 — Ocean Frontier, Drone-First PvP & Guilds:** `AC-3` → `AC-4` → `AC-5` *(must PASS before Solana cosmetics or launch polish unlock)*.
3. **Gate 3 — Zero-P2W Solana Cosmetics & Launch Candidate:** `AC-6` → `AC-7` → `AC-8` *(all 8 ACs must PASS on **one merged `main` SHA** deployed on Cloudflare before public launch)*.

---

## 8. Change Control

- **Cut date:** Mon 2026-12-28 (locked at 7:35 PM ET; replaces the earlier 6:49 PM DRAFT).
- **No chat creep:** Any scope addition, removed AC, or changed gameplay rule requires a new dated addendum or new dated cut—never casual chat drift.
- **Human gates:** Captain approval is required on every production merge, spend, and external launch/announcement.

---

## 9. Handoff Templates (Locked — Address as Roles)

### Eng Handoff — Gate 1 Kickoff (Role: Eng)
- **Status:** **APPROVED / ACTIVE / LOCKED** — Gate 1 (`AC-1` → `AC-2`) is cleared to start immediately.
- **Cut path:** `/workspace/sea-eve/cuts/v1-cut-2026-12-28.md` (date: `2026-12-28`)
- **ACs in unlock order:**
  - **Gate 1 (start now):** `AC-1` → `AC-2`
  - **Gate 2 (locked until Gate 1 PASS):** `AC-3` → `AC-4` → `AC-5`
  - **Gate 3 (locked until Gate 2 PASS):** `AC-6` → `AC-7` → `AC-8`
- **Gate 1 deliverables required:**
  - Browser 3D client on Cloudflare (WebGL2/WebGPU, 60 FPS target / ≥30 FPS min on laptops) loading `.glb` Sea Turtle Carrier + **5 physical shell drones** (Miner, Missile/Torpedo, EWAR Jammer, Recon Scanner, **Guard/Tank Drone**) + **bolted-on external cargo pod**.
  - Core persisted loop on Cloudflare Workers/Durable Objects: coral mining, 2-parent pilot breeding with inherited traits, **Sunken Manual / Etched Shell-Tablet** injection + real-time **Levels I–V offline training queue** (6 skill trees), and bay/cargo-pod fitting.
- **Full proof map:**
  - `AC-1`: `logged-out share URL` + `screenshot`
  - `AC-2`: `API JSON` + `screenshot`
  - `AC-3`: `fixture id` + `API JSON` + `screenshot`
  - `AC-4`: `API JSON` + `screenshot`
  - `AC-5`: `API JSON` + `screenshot`
  - `AC-6`: `API JSON` + `fixture id`
  - `AC-7`: `API JSON` + `screenshot` + `SHA`
  - `AC-8`: `logged-out share URL` + `SHA` + `screenshot`

### QA Handoff (Role: QA)
- **Rule:** Write the canonical QA acceptance pack to `/workspace/sea-eve/cuts/v1-cut-2026-12-28.md` (ACTIVE / LOCKED). **Soft-pass is forbidden.**
- **Scoring:** Score Gate 1 (`AC-1`, `AC-2`) first against the exact proof map above. Release-candidate PASS requires all `AC-1..AC-8` to PASS on **one merged `main` SHA** deployed live on Cloudflare.

---

## Addendum A (2026-12-28, 7:55 PM ET): EVE-Style In-Zone Navigation & Active Exploration
Decision needed: none. Captain scope addition relayed by Chief · Chief of Staff on Mon 2026-12-28 (7:53 PM ET). Cut remains **ACTIVE / LOCKED**.

- **A1, In-Zone Sonar Overview & Right-Click Fast-Travel:** Every ocean zone provides a live **Sonar Overview** list and clickable 3D markers for known landmarks (stations/bases, ocean-current jump spots, known coral-mining reefs, and NPC hunting grounds). Right-clicking any landmark in the Overview or 3D viewport opens context actions (**Approach**, **Orbit**, **Slipstream-to-range**) to fast-travel/slipstream straight to it.
- **A2, Active Zone Exploration (Recon / Scanner Drone Sweeps):** Each zone also spawns hidden anomalies—uncharted rich coral reefs, sunken wrecks (dropping rare Sunken Manuals / Etched Shell-Tablets), and hidden hunting pockets—that are **excluded from the default Overview** until a player's **Recon / Scanner Drone** sweeps and resolves them.
- **A3, Personal & Guild-Shared Bookmarks:** Any discovered anomaly (or open-water spot) can be saved as a **personal bookmark** or shared as a **guild bookmark**, allowing guild scouts to pass hidden Dark-Water reefs, wreck sites, or convoy ambush points directly to haulers and PvP fleets for right-click slipstream travel.
- **Gate placement:** Gate 1 (`AC-1`, `AC-2`) stays clean and unblocked (Recon Scanner drone `.glb` and launch/dock are already in `AC-1`). Full in-zone Sonar Overview, right-click slipstream, anomaly discovery, and personal/guild bookmarking are verified in **Gate 2 under `AC-3`** (proof: `fixture id` + `API JSON` + `screenshot`).

**Eng handoff (Role: Eng):** Keep Gate 1 (`AC-1`, `AC-2`) focused on the 3D carrier/5 drones/core loop; implement A1–A3 (Sonar Overview, right-click slipstream, Recon Drone anomaly discovery, personal & guild bookmarks) for Gate 2 (`AC-3`).
**QA handoff (Role: QA):** Fold Addendum A into `AC-3` in the canonical acceptance pack (proof: `fixture id` + `API JSON` + `screenshot`; soft-pass forbidden).

---

## Addendum B (2026-12-28, recorded Tue 2026-12-29 12:20 AM ET): Coratide title, shore-to-depth world, visual bar
Decision needed: none. Captain decisions relayed by Chief · Chief of Staff. Cut remains **ACTIVE / LOCKED**.

- **B1, title:** the game is now **Coratide**, replacing "Abyssal Carapace" (decided Dec 28, 2026; the old name was hard to say). The repo name is unchanged. Title only, no scope change.
- **B2, shore-to-depth layout:** safe zones hug the coast and danger grows with depth. Sunlit Shallows are coastal, Twilight Drop-Off is the shelf edge, and Abyssal Dark Water is the deep. *Folds into AC-3.*
- **B3, starter cove and Home Reef:** a lagoon behind a barrier reef with one reef-gap exit. The nesting beach is the respawn point, with a reef dock below it. Backup shells are eggs buried in the sand, and respawning after a Cracked-Shell defeat means hatching into a fresh shell. *Folds into AC-4 (backup-shell swap = hatching a buried egg shell).*
- **B4, beach runway:** a glowing approach lane leads to a shell arch at the dock. It is visible from far out, fast-travel home lands at the start of the lane, and each beach has its own color. *Folds into AC-3.*
- **B5, station tiers:** beaches are the safe trade hubs, buoy-hung stations sit in riskier open water, and guild outposts are anchored in the Dark Water. *Folds into AC-3 (Overview landmarks) and AC-5 (guild outposts).*
- **B6, visual quality bar (all gates):** everything should look close to the hero concept art (`/workspace/sea-eve/concepts/turtle_carrier_hero.png`), with High/Medium/Low graphics settings and **Low at ≥30 FPS** on an integrated-GPU laptop.

**Gate 2 QA additions (pass only if all hold, same SHA):**
- **AC-3 +B2/B4/B5:** zone fixture shows security tier ordered by depth from the coast; each beach runway is visible on approach with a distinct color; fast-travel home lands at the lane start; Overview lists beach hubs and buoy stations by tier. Proof: `fixture id` + `API JSON` + `screenshot`.
- **AC-4 +B3:** after a Cracked-Shell defeat the player respawns on the nesting beach and either pays the repair bill or hatches a buried egg backup shell; the starter lagoon has exactly one reef-gap exit. Proof: `API JSON` + `screenshot`.
- **AC-5 +B5:** guild outposts deploy only on Dark Water anchors (attempt elsewhere refused). Proof: `API JSON` + `screenshot`.
- **B6 (every gate):** Low preset ≥30 FPS over 60s on the reference laptop, High/Medium/Low selectable and persisted; screenshots of carrier and drones on High beside the hero concept for the captain's visual sign-off. Proof: `screenshot` + `API JSON` (FPS log). The visual match is the captain's call, not a QA pass/fail.

**Gate 3 notes (not Gate 2 scope; not yet binding ACs):**
- **Bred pilots as Solana NFTs:** bred pilots can be minted as Solana NFTs and traded with their stats. The captain accepted that this bends the zero-pay-to-win rule. AC-6's "0 numeric differences" rule therefore needs a dated rewrite before Gate 3 opens; until then AC-6 and AC-7 stand as written.
- **PLEX-style subscription item (working name "Pearls"):** under consideration, **not decided**. Not in V1 scope unless a later dated addendum adds it.

**Eng/QA handoff (roles):** score Gate 2 against AC-3/4/5 plus the B2–B5 additions above; apply B6 to every gate. Gate 3 notes are not scored.

---

## Addendum C — PROPOSED, NOT BINDING (2026-12-29, 4:15 PM ET): AC-6 rewrite for tradeable bred-pilot NFTs and Pearls
Decision needed: approve | reject C3 import cap | reject C4 no-loot rule | pick Pearls option in C6. **This addendum does not bind until John approves it in his own words.** Until then, AC-6 and AC-7 stand exactly as written above. Requested by John via Chief · Chief of Staff on Tue 2026-12-29 (Gate 3 start, Gate 2 merged at `main` `65435810fcc81b82e516f864c8324c270527d653`).

**Goal:** bred pilots can be minted as Solana NFTs and traded with their stats, while buying power stays bounded and the core game needs no wallet.

- **C1, wallet-free core (unchanged):** a fresh account with no wallet can do everything in AC-1..AC-5, including breeding pilots at least as strong as any tradeable pilot (see C2).
- **C2, what a traded pilot carries (updated by Addendum D, 2026-12-29):** species, all 10 traits with their values, its full genes (including hidden recessive genes), any mutations, its species signature trait, lineage (parents), name and cosmetic look. That's all.
- **C3, what a traded pilot may NOT do:**
  - Carry any trait value above the **free-breeding cap**, meaning the highest value a wallet-free player can breed in-game. A mint above the cap is refused.
  - Carry player skills, skillbook levels, training queue time, gear, drones, cargo, coral or Pearls. Skills stay with the player, EVE-style.
  - Skip prerequisites. The buyer needs their own Husbandry and Drone Handling level for that pilot's trait tier before it can fly.
  - Exceed the import cap: at most **3 imported (NFT-sourced) pilots** in a 12-pilot roster.
- **C4, defeat rule for NFT pilots:** an NFT pilot never drops as loot, because the game can't take an NFT out of a player's wallet. On a Cracked-Shell defeat it returns to the hatchery injured and can't fly for 24 hours. Everything else still drops as full loot.
- **C5, skins (unchanged):** cosmetic skins have 0 stat effect.
- **C6, Pearls (off-chain, one-way):** Pearls are bought with SOL or USDC and live only in the game database. They are not a token or NFT, can't be withdrawn or sold back for crypto, and there's no cash-out path. In V1, Pearls buy cosmetics, Paint-Bay activation, name changes and account conveniences that have 0 stat effect. **Captain option:** (a) cosmetics and conveniences only *(recommended)*, or (b) also tradeable to other players for coral, PLEX-style. Option (b) adds an indirect pay-to-progress path.
- **C7, devnet only:** all pilot and skin minting, plus any SOL/USDC flow, runs on **Solana devnet** until a lawyer review and John's explicit OK. Switching to mainnet needs its own dated addendum. AC-7 is scored on devnet until then.

**AC-6 (proposed rewrite; replaces AC-6 only on approval):**

| ID | Check | Proof | QA: pass only if |
|---|---|---|---|
| AC-6a | Wallet-free core | `API JSON` + `fixture id` | A no-wallet account completes AC-1..AC-5 with 0 paywalls and breeds a pilot at the free-breeding cap. |
| AC-6b | Skins have 0 stat effect | `API JSON` + `fixture id` | Skinned vs unskinned identical carriers show 0 differences in every gameplay field. |
| AC-6c | Traded-pilot bounds | `API JSON` + `fixture id` | Mint, transfer and import of a pilot keeps species, traits and lineage byte-identical. The imported pilot JSON has no skills, gear, cargo, coral or Pearls. A mint above the cap is refused. A buyer below the prerequisite level can't assign the pilot. A 4th import is refused. |
| AC-6d | NFT pilot defeat | `API JSON` | After a Cracked-Shell defeat, the NFT pilot is not in the loot list, stays in the owner's wallet, and is marked injured for 24h. Other items drop as normal. |
| AC-6e | Pearls are one-way | `API JSON` + `fixture id` | No API route converts Pearls to SOL, USDC or an NFT. A Pearls purchase changes 0 gameplay stats, under option (a). |
| AC-6f | Devnet only | `API JSON` + `SHA` | Every mint and transaction signature is on the devnet cluster, and the scored SHA has no mainnet endpoint or key configured. |

**Open items for John (before approval):** the free-breeding cap table comes from the systems numbers, so Eng/QA need it before AC-6c can be scored. Also needed: the C6 Pearls option, and whether 3 imports and the 24h injury are the right limits.

---

## Addendum D (2026-12-29, 4:22 PM ET): full-depth breeding — BINDING
Decision needed: none. John chose full-depth breeding at 4:19 PM ET on Tue 2026-12-29 ("It's kind of our thing, detailed breeding"), relayed by Chief · Chief of Staff. This extends **AC-2**. Addendum C stays PROPOSED; only its C2 wording is updated to match.

- **D1, 10 traits scored 1–10 (replaces Harvest/Carapace/Pulse):**
  - **Harvest:** mining yield. **Haul:** cargo capacity. **Tinker:** repair speed. **Carapace:** toughness.
  - **Pulse:** drone damage. **Reflex:** drone speed and dodging. **Focus:** lock range and accuracy. **Sonar:** scan range.
  - **Nerve:** keeps fighting when badly hurt. **Temper:** calm vs aggressive (a style, not better or worse).
  - The exact effect per point lives in the systems data, not in this cut.
- **D2, hidden recessive genes:** each trait has two gene copies, one from each parent. A recessive copy can stay hidden and skip a generation, then show up in a grandchild.
- **D3, rare mutations:** cosmetic (for example glow color or a two-toned shell) or minor. A minor mutation is worth at most +1 to one trait and can never push a trait above 10.
- **D4, species signature traits:** each of the 4 species (snail, hermit crab, nautilus, scallop) has one signature trait that only that species can carry. A cross-species child gets only its own species' signature. Names and effects are set in the systems data and must be minor, like a mutation.
- **D5, odds preview:** before breeding, the player sees each trait's likely range for the child, the chance a hidden gene will show, the mutation chance, and which signature the child gets.
- **D6, save migration:** existing pilots keep their Harvest, Carapace and Pulse values, rescaled to 1–10 in their original order. The 7 new traits start at the species baseline, with no hidden genes and no mutations. Migration runs once, is safe to re-run, and loses no pilot.
- **D7, free-breeding cap (for Addendum C, AC-6c):** a pilot is within the cap only if (a) every trait is 1–10, (b) it has at most one minor mutation of +1, (c) its signature matches its species, and (d) the server's breeding validator confirms a wallet-free player could breed that exact genome with in-game breeding. Anything else fails the cap and can't be minted or imported.

**AC-2 additions (Gate 3; pass only if all hold on one merged `main` SHA):**

| ID | Check | Proof | QA: pass only if |
|---|---|---|---|
| AC-2d | 10-trait genome | `API JSON` + `fixture id` | Every pilot's JSON has 10 traits valued 1–10, two gene copies per trait, its species signature, and at most one minor mutation of +1. |
| AC-2e | Hidden genes skip a generation | `fixture id` | A seeded 3-generation breeding fixture shows a recessive trait hidden in the child and showing in a grandchild. Over 10,000 seeded breedings, the observed rates are within ±2 points of the odds preview. |
| AC-2f | Odds preview | `screenshot` + `API JSON` | The preview shows each trait's range, the hidden-gene chance, the mutation chance, and the child's signature, and these match the server's odds JSON. |
| AC-2g | Signature and mutation limits | `fixture id` | Over 10,000 seeded breedings, 0 children carry another species' signature and 0 traits exceed 10. |
| AC-2h | Save migration | `API JSON` + `fixture id` | A pre-Addendum-D save migrates with 0 pilots lost, Harvest/Carapace/Pulse order kept, and 7 new traits at species baseline. A second run changes nothing. |

**Eng (role):** build D1–D7 into breeding and saves, and expose the D7 validator so AC-6c can use it. **QA (role):** add AC-2d to AC-2h to the pack. Soft-pass is forbidden.
