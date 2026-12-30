import {
  DRONE_LABELS,
  DRONE_ROLES,
  SKILL_CATALOG,
  SKILL_TREES,
  SPECIES_LABELS,
  TRAIT_KEYS,
  TRAIT_LABELS,
  TREE_LABELS,
  skillsForTree,
  type BayFitting,
  type BreedOdds,
  type DroneRole,
  type GameAction,
  type Pilot,
  type PlayerSnapshot,
  type SkillTreeId,
  SKIN_CATALOG,
  equippedSkinCount,
  zoneById,
  zoneMap,
} from "@abyssal/shared";
import { fetchBreedOdds } from "./api.js";

export interface UiHandlers {
  act: (action: GameAction) => Promise<void>;
  onLandmarkMenu?: (landmarkId: string, x: number, y: number) => void;
  onLandmarkSelect?: (landmarkId: string) => void;
  onConnectWallet?: (preferred: "phantom" | "solflare") => Promise<void>;
  onLoadNfts?: () => Promise<void>;
  onActivateNft?: (mint: string, currency: "SOL" | "USDC") => Promise<void>;
  nftError?: string;
}

export interface OwnedNftView {
  mint: string;
  skin: { skinId: string; slot: string };
  royalty: { pass: boolean };
}

export interface WalletHudState {
  linked: boolean;
  pubkey: string | null;
}

export function renderHud(el: HTMLElement, snapshot: PlayerSnapshot | null, fps: number, wallet?: WalletHudState): void {
  if (!snapshot) {
    el.innerHTML = `<span>FPS <b>${fps}</b></span>`;
    return;
  }
  const d = snapshot.derived;
  const walletLabel = wallet?.linked && wallet.pubkey ? `${wallet.pubkey.slice(0, 4)}…${wallet.pubkey.slice(-4)}` : "none";
  el.innerHTML = `
    <span>FPS <b id="fps-meter">${fps}</b></span>
    <span>Speed <b id="hud-speed">${d.speed.toFixed(2)}</b></span>
    <span>Cargo <b id="hud-cargo">${d.cargoUsed.toFixed(1)} / ${d.cargoCapacity}</b></span>
    <span>Bays <b>${d.droneBayCount} drone · ${d.cargoPodCount} pod</b></span>
    <span>Drones <b>${d.activeDroneCount}/${d.droneWingCap}</b></span>
    <span>Zone <b>${snapshot.zone?.name ?? "Home Reef"}</b></span>
    <span>Depth <b>${Math.max(0, 7.05 - snapshot.position.y).toFixed(1)} m</b></span>
    <span>Hull <b>${Math.round(snapshot.combat?.hull ?? 0)}</b></span>
    <span>Shield <b>${Math.round(snapshot.combat?.shield ?? 0)}</b></span>
    <span>Guard <b>${Math.round(snapshot.combat?.guardHp ?? 0)}</b></span>
    <span>Wallet <b id="hud-wallet">${walletLabel}</b></span>
  `;
}

export function renderLeft(
  el: HTMLElement,
  snapshot: PlayerSnapshot | null,
  handlers: UiHandlers,
  wallet?: WalletHudState,
  nfts: OwnedNftView[] = [],
  receiptNote = "",
): void {
  if (!snapshot) {
    el.innerHTML = `<h2>Carrier Link</h2><p class="muted">Awaiting Durable Object state…</p>`;
    return;
  }
  const drones = DRONE_ROLES.map((role) => {
    const drone = snapshot.drones[role];
    return `<div class="row"><strong>${DRONE_LABELS[role]}</strong><span class="pill">${drone.status}</span>
        <button data-launch="${role}">Launch</button>
        <button data-recall="${role}">Recall</button></div>`;
  }).join("");

  el.innerHTML = `
    ${
      snapshot.combat?.awaitingChoice
        ? `<div class="card" id="defeat-choice">
            <div class="row"><strong>Cracked Shell</strong><span class="pill">nesting beach</span></div>
            <p class="muted">Pay the in-game repair bill or hatch a buried-egg backup shell.</p>
            <div class="row">
              <button class="amber" data-repair="1">Pay repair 320</button>
              <button data-hatch="1">Hatch backup egg</button>
            </div>
          </div>`
        : ""
    }
    <h3>Combat Log</h3>
    <div class="card combat-log" id="combat-log">
      ${(snapshot.combatLog ?? [])
        .slice(-8)
        .map((entry) => `<div class="row combat-row" data-kind="${entry.kind}"><span>${entry.note}</span><span class="pill">${entry.kind}</span></div>`)
        .join("") || `<p class="muted">No combat ticks yet. Twilight and Abyssal allow PvP.</p>`}
    </div>
    <div class="row">
      <button data-lock="1">Lock nearest</button>
      <button class="amber" data-fire="standard">Fire</button>
      <button data-fire="heavy">Heavy volley</button>
      <button data-stopfire="1">Hold fire</button>
    </div>
    <h2>Guild Compact</h2>
    <div class="card" id="guild-panel">
      ${
        snapshot.guild
          ? `<div class="row"><strong>${snapshot.guild.name}</strong><span class="pill">${snapshot.guild.memberIds.length}/25</span></div>
            <div id="guild-roster">${snapshot.guild.memberIds.map((id) => `<div class="row"><span>${id}</span><span class="pill">member</span></div>`).join("")}</div>
            <div class="row"><button data-leave-guild="1">Leave guild</button></div>
            <div class="row"><input id="guild-invitee" placeholder="Invite player id" /><button data-invite="1">Invite</button></div>
            <div class="guild-chat" id="guild-chat">${(snapshot.guild.chat ?? []).slice(-6).map((msg) => `<div class="row"><span>${msg.fromId}: ${msg.text}</span></div>`).join("") || `<p class="muted">No guild chat yet.</p>`}</div>
            <div class="row"><input id="guild-chat-input" placeholder="Guild chat" /><button data-chat="1">Send</button></div>`
          : `<p class="muted">No guild yet. Create a compact, then invite a mate.</p>
            <div class="row"><input id="guild-name" placeholder="Guild name" value="Trench Compact" /><button class="amber" data-create-guild="1">Create guild</button></div>
            <div class="row"><input id="guild-join-id" placeholder="Guild id" /><button data-join-guild="1">Join</button></div>`
      }
    </div>
    <h3>Dark Water Outpost</h3>
    <div class="card" id="outpost-panel">
      <div class="row"><span>Window</span><span class="pill">${snapshot.vulnerability?.open ? "vulnerable" : "shielded"}</span></div>
      <div class="row"><span>Harvest bonus</span><span>${(snapshot.harvestBonus ?? 1).toFixed(2)}x</span></div>
      <div class="row"><span>Dock</span><span class="pill">${snapshot.docked ? snapshot.dockedAt ?? "docked" : "undocked"}</span></div>
      <div class="row"><span>Hull / Shield</span><span>${Math.round(snapshot.combat?.hull ?? 0)} / ${Math.round(snapshot.combat?.shield ?? 0)}</span></div>
      ${(snapshot.outposts ?? [])
        .filter((outpost) => outpost.zoneId === snapshot.zoneId)
        .map((outpost) => `<div class="row"><span>${outpost.name}</span><span class="pill">hull ${Math.round(outpost.hull)}</span></div>`)
        .join("") || `<p class="muted">No outpost on this zone's Dark Water anchor.</p>`}
      <div class="row">
        <button class="amber" data-deploy="1">Deploy outpost</button>
        <button data-outpost-repair="1">Repair</button>
        <button data-outpost-rearm="1">Re-arm</button>
        <button data-attack-outpost="1">Attack outpost</button>
      </div>
    </div>
    <h2>Cosmetic Skins</h2>
    <div class="card" id="skin-panel">
      <p class="muted">Visual only. No combat, shield, speed, training, or mining change. Guest play needs no wallet.</p>
      <div class="row"><span>Wallet</span><span class="pill" id="skin-wallet">${wallet?.linked && wallet.pubkey ? wallet.pubkey : "optional · unlinked"}</span></div>
      <div class="row">
        <button data-connect-wallet="phantom">Connect Phantom</button>
        <button data-connect-wallet="solflare">Connect Solflare</button>
      </div>
      <p class="muted">Devnet only. Linking signs a message. The server never holds keys or NFTs.</p>
      <div class="row">
        <button data-load-nfts="1">Read cosmetic NFTs</button>
        ${handlers.nftError ? `<button class="amber" data-retry-nfts="1">Retry</button>` : ""}
      </div>
      ${handlers.nftError ? `<p class="error" id="nft-read-error">${handlers.nftError}</p>` : ""}
      ${
        nfts
          .map(
            (nft) => `<div class="row"><span>${nft.skin.slot} · ${nft.skin.skinId}</span><span class="pill">${nft.royalty.pass ? "royalty ok" : "royalty fail"}</span></div>
        <div class="row"><button class="amber" data-activate-nft="${nft.mint}" data-currency="SOL">Paint-Bay SOL</button><button data-activate-nft="${nft.mint}" data-currency="USDC">Paint-Bay USDC</button></div>`,
          )
          .join("") || `<p class="muted">No Coratide cosmetic NFTs loaded.</p>`
      }
      ${receiptNote ? `<p class="muted" id="paint-bay-receipt">${receiptNote}</p>` : ""}
      <div class="row"><span>Equipped</span><span class="pill">${equippedSkinCount(snapshot.cosmetics)} / 5</span></div>
      ${SKIN_CATALOG.filter((skin) => skin.skinId !== "standard-cyan")
        .map((skin) => `<div class="row"><span>${skin.slot}</span><span class="pill">${snapshot.cosmetics?.[slotKey(skin.slot)]?.skinId ?? "unskinned"}</span></div>`)
        .join("")}
      ${
        isLocalHost()
          ? `<div class="row"><button class="amber" data-grant-skins="1">Local grant all slots</button><button data-clear-skins="1">Clear skins</button></div>`
          : `<p class="muted">Core play stays free. NFT skins activate in the Paint-Bay after a verified devnet fee.</p>`
      }
    </div>
    <h2>Sonar Overview</h2>
    <p class="muted">${snapshot.zone.name} · ${snapshot.zone.security}-sec · depth ${snapshot.zone.depth} m</p>
    <div class="card" id="overview-list">
      ${(snapshot.overview ?? [])
        .map(
          (entry) => `<div class="row overview-row" data-landmark="${entry.id}">
            <span>${entry.name}</span><span class="pill">${entry.kind}</span></div>`,
        )
        .join("")}
    </div>
    <div class="row">
      <button data-sweep="1">Recon Sweep</button>
      <button data-home="1">Fast-Travel Home</button>
      <button data-dock="1">${snapshot.docked ? "Undock" : "Dock"}</button>
    </div>
    <h2>Shell Drone Wing</h2>
    <p class="muted">Launch from carapace bays, patrol/orbit/mine, then recall to dock.</p>
    ${drones}
    <h3>Hauling Contracts</h3>
    <div class="card">
      <div class="row"><span>${zoneById(snapshot.zoneId).buoyStation?.name ?? "No buoy board in this zone"}</span><span class="pill">placeholder</span></div>
      <p class="muted">Open-water buoy stations post hauling contracts. Full contract gameplay lands after this gate.</p>
    </div>
    <h3>Nesting Beach Eggs</h3>
    <div class="card">
      ${(snapshot.eggSlots ?? [])
        .map((egg) => `<div class="row"><span>${egg.label}</span><span class="pill">${egg.buried ? "buried" : "hatched"}</span></div>`)
        .join("")}
    </div>
    ${(snapshot.wrecks ?? [])
      .map((wreck) => `<div class="row"><span>Loot wreck</span><button data-loot="${wreck.id}">Loot</button></div>`)
      .join("")}
    <h3>Coral Mining</h3>
    <div class="card">
      <div class="row"><span>Hold</span><b>${snapshot.coralOre.toFixed(1)} ore</b></div>
      <div class="row"><span>Rate</span><span>${snapshot.derived.miningRate.toFixed(2)} / s</span></div>
      <div class="row"><span>Miner</span><span>${snapshot.mining.active ? "harvesting" : "idle"}</span></div>
      <div class="row">
        <button class="amber" data-mine="start">Assign Miner</button>
        <button data-mine="stop">Stop</button>
        <button data-sell="1">Sell Ore</button>
      </div>
    </div>
    <h3>Carapace Bays</h3>
    ${snapshot.bays
      .map(
        (bay) => `<div class="row"><strong>Bay ${bay.index + 1}</strong><span class="pill">${bay.fitting}</span>
          <button data-fit="${bay.index}" data-fitting="drone">Drone</button>
          <button data-fit="${bay.index}" data-fitting="cargo_pod">Pod</button></div>`,
      )
      .join("")}
    <p class="muted">Pods raise capacity and slow a loaded hauler. Speed now ${snapshot.derived.speed.toFixed(2)}.</p>
  `;

  el.querySelectorAll<HTMLButtonElement>("[data-launch]").forEach((btn) => {
    btn.onclick = () => handlers.act({ type: "launchDrone", role: btn.dataset.launch as DroneRole });
  });
  el.querySelectorAll<HTMLButtonElement>("[data-recall]").forEach((btn) => {
    btn.onclick = () => handlers.act({ type: "recallDrone", role: btn.dataset.recall as DroneRole });
  });
  el.querySelector<HTMLButtonElement>("[data-mine=start]")!.onclick = () => handlers.act({ type: "assignMiner" });
  el.querySelector<HTMLButtonElement>("[data-mine=stop]")!.onclick = () => handlers.act({ type: "stopMining" });
  el.querySelector<HTMLButtonElement>("[data-sell]")!.onclick = () => handlers.act({ type: "sellOre" });
  el.querySelectorAll<HTMLButtonElement>("[data-fit]").forEach((btn) => {
    btn.onclick = () =>
      handlers.act({
        type: "fitBay",
        bayIndex: Number(btn.dataset.fit),
        fitting: btn.dataset.fitting as BayFitting,
      });
  });
  el.querySelectorAll<HTMLButtonElement>("[data-connect-wallet]").forEach((btn) => {
    btn.onclick = () => {
      const preferred = btn.dataset.connectWallet === "solflare" ? "solflare" : "phantom";
      void handlers.onConnectWallet?.(preferred);
    };
  });
  el.querySelector<HTMLButtonElement>("[data-load-nfts]")?.addEventListener("click", () => {
    void handlers.onLoadNfts?.();
  });
  el.querySelector<HTMLButtonElement>("[data-retry-nfts]")?.addEventListener("click", () => {
    void handlers.onLoadNfts?.();
  });
  el.querySelectorAll<HTMLButtonElement>("[data-activate-nft]").forEach((btn) => {
    btn.onclick = () => {
      const mint = btn.dataset.activateNft ?? "";
      const currency = btn.dataset.currency === "USDC" ? "USDC" : "SOL";
      void handlers.onActivateNft?.(mint, currency);
    };
  });
  el.querySelector<HTMLButtonElement>("[data-grant-skins]")?.addEventListener("click", () => {
    void grantAllLocalSkins(snapshot.playerId).then(() => handlers.act({ type: "tick", ticks: 1 }));
  });
  el.querySelector<HTMLButtonElement>("[data-clear-skins]")?.addEventListener("click", () => {
    void handlers.act({ type: "unequipSkin", slot: "carapace" });
  });
  el.querySelector<HTMLButtonElement>("[data-sweep]")!.onclick = () => handlers.act({ type: "sweep" });
  el.querySelector<HTMLButtonElement>("[data-home]")!.onclick = () => handlers.act({ type: "fastTravelHome" });
  el.querySelector<HTMLButtonElement>("[data-dock]")!.onclick = () =>
    handlers.act({ type: snapshot.docked ? "undock" : "dock" });
  el.querySelector<HTMLButtonElement>("[data-create-guild]")?.addEventListener("click", () => {
    const name = el.querySelector<HTMLInputElement>("#guild-name")?.value || "Trench Compact";
    void handlers.act({ type: "createGuild", guildName: name });
  });
  el.querySelector<HTMLButtonElement>("[data-join-guild]")?.addEventListener("click", () => {
    const guildId = el.querySelector<HTMLInputElement>("#guild-join-id")?.value ?? "";
    void handlers.act({ type: "joinGuild", guildId });
  });
  el.querySelector<HTMLButtonElement>("[data-leave-guild]")?.addEventListener("click", () => handlers.act({ type: "leaveGuild" }));
  el.querySelector<HTMLButtonElement>("[data-invite]")?.addEventListener("click", () => {
    const inviteeId = el.querySelector<HTMLInputElement>("#guild-invitee")?.value ?? "";
    void handlers.act({ type: "inviteGuild", inviteeId });
  });
  el.querySelector<HTMLButtonElement>("[data-chat]")?.addEventListener("click", () => {
    const message = el.querySelector<HTMLInputElement>("#guild-chat-input")?.value ?? "";
    void handlers.act({ type: "guildChat", message });
  });
  el.querySelector<HTMLButtonElement>("[data-deploy]")?.addEventListener("click", () => {
    const anchorId = snapshot.overview.find((entry) => entry.kind === "guild_anchor")?.id;
    void handlers.act({ type: "deployOutpost", anchorId, landmarkId: anchorId });
  });
  el.querySelector<HTMLButtonElement>("[data-outpost-repair]")?.addEventListener("click", () => handlers.act({ type: "outpostRepair" }));
  el.querySelector<HTMLButtonElement>("[data-outpost-rearm]")?.addEventListener("click", () => handlers.act({ type: "outpostRearm" }));
  el.querySelector<HTMLButtonElement>("[data-attack-outpost]")?.addEventListener("click", () => {
    const outpost = (snapshot.outposts ?? []).find((entry) => entry.zoneId === snapshot.zoneId);
    if (!outpost) return;
    void handlers.act({ type: "lockTarget", targetId: outpost.id }).then(() => handlers.act({ type: "fire", volley: "heavy" }));
  });
  const nearest = snapshot.nearby?.[0];
  el.querySelector<HTMLButtonElement>("[data-lock]")!.onclick = () => {
    if (nearest) void handlers.act({ type: "lockTarget", targetId: nearest.id });
  };
  el.querySelectorAll<HTMLButtonElement>("[data-fire]").forEach((btn) => {
    btn.onclick = () => handlers.act({ type: "fire", volley: btn.dataset.fire as "standard" | "heavy" });
  });
  el.querySelector<HTMLButtonElement>("[data-stopfire]")!.onclick = () => handlers.act({ type: "stopFire" });
  el.querySelector<HTMLButtonElement>("[data-repair]")?.addEventListener("click", () => handlers.act({ type: "repairShell" }));
  el.querySelector<HTMLButtonElement>("[data-hatch]")?.addEventListener("click", () => handlers.act({ type: "hatchBackup" }));
  el.querySelectorAll<HTMLButtonElement>("[data-loot]").forEach((btn) => {
    btn.onclick = () => handlers.act({ type: "lootWreck", wreckId: btn.dataset.loot, targetId: btn.dataset.loot });
  });
  el.querySelectorAll<HTMLElement>("[data-landmark]").forEach((row) => {
    row.oncontextmenu = (event) => {
      event.preventDefault();
      handlers.onLandmarkMenu?.(row.dataset.landmark ?? "", event.clientX, event.clientY);
    };
    row.onclick = () => handlers.onLandmarkSelect?.(row.dataset.landmark ?? "");
  });
}

export function renderZoneMap(el: HTMLElement, snapshot: PlayerSnapshot | null): void {
  const map = zoneMap();
  const tierLabel: Record<string, string> = {
    sunlit_shallows: "Sunlit Shallows",
    twilight_dropoff: "Twilight Drop-Off",
    abyssal_dark_water: "Abyssal Dark Water",
  };
  el.innerHTML = `
    <h2>Ocean Map · 9 Zones</h2>
    <p class="muted">Shore to depth. Currents jump between neighboring zones.</p>
    <div class="zone-map-tiers">
    ${map.tiers
      .map((tier) => {
        const zones = tier.zones
          .map((id) => {
            const zone = map.zones.find((entry) => entry.id === id)!;
            const here = snapshot?.zoneId === id;
            return `<div class="zone-node${here ? " here" : ""}"><strong>${zone.name}</strong><span>depth ${zone.depth} m · shore ${zone.shoreDistance.toFixed(2)}</span></div>`;
          })
          .join("");
        return `<section class="zone-tier ${tier.security}"><header><strong>${tierLabel[tier.band] ?? tier.band}</strong><span class="pill">${tier.security}-sec</span></header>${zones}</section>`;
      })
      .join("")}
    </div>
    <p class="muted">Sunlit beaches hug the coast. Twilight holds buoy stations. Abyssal zones reserve guild outpost anchors.</p>
  `;
}

export function renderContextMenu(
  el: HTMLElement,
  landmarkId: string,
  x: number,
  y: number,
  handlers: UiHandlers,
): void {
  el.style.display = "block";
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.innerHTML = `
    <button data-nav="approach">Approach</button>
    <button data-nav="orbit">Orbit</button>
    <button data-nav="slipstream">Slipstream-to-range</button>
    <button data-nav="lock">Lock target</button>
    <button data-nav="bookmark">Save Bookmark</button>
    <button data-nav="guild">Share Guild Bookmark</button>
  `;
  el.querySelectorAll<HTMLButtonElement>("[data-nav]").forEach((btn) => {
    btn.onclick = () => {
      const kind = btn.dataset.nav;
      if (kind === "bookmark") {
        void handlers.act({ type: "saveBookmark", bookmarkScope: "personal", anomalyId: landmarkId, targetId: landmarkId });
      } else if (kind === "guild") {
        void handlers.act({ type: "saveBookmark", bookmarkScope: "guild", anomalyId: landmarkId, targetId: landmarkId });
      } else if (kind === "lock") {
        void handlers.act({ type: "lockTarget", targetId: landmarkId });
      } else if (kind === "approach" || kind === "orbit" || kind === "slipstream") {
        void handlers.act({ type: kind, targetId: landmarkId });
      }
      el.style.display = "none";
    };
  });
}

const oddsCache: { key: string; odds: BreedOdds | null; error: string } = { key: "", odds: null, error: "" };

function traitGrid(pilot: Pilot): string {
  return `<div class="trait-grid">${TRAIT_KEYS.map((key) => `<span>${TRAIT_LABELS[key]} <b>${pilot.traits[key]}</b></span>`).join("")}</div>
    <div class="muted">Signature ${pilot.genome?.signatureId ?? "—"} · genes ${TRAIT_KEYS.map((key) => pilot.genome?.traits[key]?.copies.map((copy) => `${copy.value}${copy.recessive ? "r" : ""}`).join("/")).join(" ")}</div>`;
}

function oddsCard(odds: BreedOdds): string {
  const signature = odds.childSignature
    ? `${odds.childSignature.name}`
    : Object.values(odds.signature)
        .filter((entry) => entry.chance > 0)
        .map((entry) => `${entry.name} ${(entry.chance * 100).toFixed(0)}%`)
        .join(" · ");
  return `<div class="card" id="odds-preview">
      <div class="row"><span>Mutation chance</span><span>${(odds.mutationChance * 100).toFixed(0)}%</span></div>
      <div class="row"><span>Child signature</span><span>${signature}</span></div>
      ${TRAIT_KEYS.map((key) => {
        const trait = odds.traits[key];
        return `<div class="row"><span>${TRAIT_LABELS[key]}</span><span>${trait.min}–${trait.max} · hide ${(trait.hiddenGeneChance * 100).toFixed(0)}%</span></div>`;
      }).join("")}
      <button class="amber" id="breed-btn">Breed Offspring</button>
    </div>`;
}

export function renderRight(el: HTMLElement, snapshot: PlayerSnapshot | null, handlers: UiHandlers, selected: { a: string; b: string }): void {
  if (!snapshot) {
    el.innerHTML = `<h2>Hatchery & Skills</h2>`;
    return;
  }

  const offspring = [...snapshot.hatchery.pilots].reverse().find((p) => p.parentIds);
  const featured = snapshot.hatchery.pilots.find((p) => p.id === selected.a) ?? snapshot.hatchery.pilots[0]!;
  const pilots = snapshot.hatchery.pilots
    .map(
      (p) => `<div class="row">
        <span>${p.name}${p.parentIds ? " · offspring" : ""} <span class="muted">${p.species} · H${p.traits.harvest}</span></span>
        <span><button data-parent="a" data-id="${p.id}">A</button> <button data-parent="b" data-id="${p.id}">B</button></span>
      </div>`,
    )
    .join("");

  const parentA = snapshot.hatchery.pilots.find((p) => p.id === selected.a);
  const parentB = snapshot.hatchery.pilots.find((p) => p.id === selected.b);
  let oddsHtml = `<p class="muted">Select two parents to preview inheritance odds.</p>`;
  if (parentA && parentB && parentA.id !== parentB.id) {
    const key = `${snapshot.playerId}:${parentA.id}:${parentB.id}:${snapshot.hatchery.pilots.length}`;
    if (oddsCache.key === key && oddsCache.odds) {
      oddsHtml = oddsCard(oddsCache.odds);
    } else if (oddsCache.key === key && oddsCache.error) {
      oddsHtml = `<p class="error">${oddsCache.error}</p>`;
    } else {
      oddsHtml = `<p class="muted" id="odds-preview">Loading server odds…</p><button class="amber" id="breed-btn">Breed Offspring</button>`;
      oddsCache.key = key;
      oddsCache.odds = null;
      oddsCache.error = "";
      void fetchBreedOdds(snapshot.playerId, parentA.id, parentB.id)
        .then((odds) => {
          oddsCache.odds = odds;
          renderRight(el, snapshot, handlers, selected);
        })
        .catch((err) => {
          oddsCache.error = err instanceof Error ? err.message : String(err);
          renderRight(el, snapshot, handlers, selected);
        });
    }
  }

  const manuals = snapshot.skills.manuals
    .map(
      (m) => `<div class="row"><span>${TREE_LABELS[m.treeId]}</span>
        ${m.injected ? `<span class="pill">injected</span>` : `<button data-inject="${m.id}">Inject</button>`}</div>`,
    )
    .join("");

  const trees = SKILL_TREES.map((tree) => {
    const skills = skillsForTree(tree)
      .map((skill) => {
        const level = snapshot.skills.levels[skill.id] ?? 0;
        return `<div class="row"><span>${skill.name}</span><span>Lv ${roman(level)}</span>
          <button data-queue="${skill.id}" data-level="${Math.min(5, level + 1)}" ${level >= 5 ? "disabled" : ""}>Queue ${roman(Math.min(5, level + 1))}</button></div>`;
      })
      .join("");
    const unlocked = snapshot.skills.injectedTrees.includes(tree);
    return `<div class="card"><div class="row"><strong>${TREE_LABELS[tree]}</strong><span class="pill">${unlocked ? "unlocked" : "locked"}</span></div>${skills}</div>`;
  }).join("");

  const training = snapshot.training
    ? `<div class="card">
        <div class="row"><strong>${snapshot.training.skillId}</strong><span>Level ${roman(snapshot.training.targetLevel)}</span></div>
        <div class="progress"><span style="width:${Math.round(snapshot.training.progress * 100)}%"></span></div>
        <div class="row muted"><span>${(snapshot.training.elapsedMs / 1000).toFixed(1)}s elapsed</span><span>${(snapshot.training.remainingMs / 1000).toFixed(1)}s left</span></div>
      </div>`
    : `<p class="muted">No active training.</p>`;

  const queue = snapshot.skills.queue
    .map((q, i) => `<div class="row"><span>${i + 1}. ${q.skillId} → ${roman(q.targetLevel)}</span></div>`)
    .join("");

  el.innerHTML = `
    <h2>Hatchery · ${snapshot.hatchery.pilots.length}/12</h2>
    <div class="card" id="pilot-traits">
      <div class="row"><strong>${featured.name}</strong><span class="pill">${SPECIES_LABELS[featured.species]}</span></div>
      ${traitGrid(featured)}
    </div>
    ${
      offspring
        ? `<div class="card"><div class="row"><strong>${offspring.name}</strong><span class="pill">bred offspring</span></div>
        <div class="muted">${SPECIES_LABELS[offspring.species]} · parents ${offspring.parentIds?.[0]} + ${offspring.parentIds?.[1]}</div>
        ${traitGrid(offspring)}</div>`
        : `<p class="muted">No bred offspring yet.</p>`
    }
    <h2>Sunken Manuals</h2>
    <div class="card">
      <div class="row"><span>Credits</span><b>${snapshot.credits}</b></div>
      <div class="row">
        <button data-claim="1">Claim Starter Salvage</button>
      </div>
      <div class="grid-2">
        ${SKILL_TREES.map((tree) => `<button data-buy="${tree}">Buy ${TREE_LABELS[tree]}</button>`).join("")}
      </div>
      ${manuals || `<p class="muted">No manuals yet.</p>`}
    </div>
    <h3>Real-Time Queue · Levels I–V</h3>
    ${training}
    ${queue}
    <h3>Six Skill Trees</h3>
    <div class="card">${SKILL_TREES.map((tree) => `<div class="row"><span>${TREE_LABELS[tree]}</span><span class="pill">${snapshot.skills.injectedTrees.includes(tree) ? "unlocked" : "locked"}</span></div>`).join("")}</div>
    ${trees}
    <h3>Pilot Roster</h3>
    ${pilots}
    <h3>2-Parent Breeding</h3>
    <div class="row muted"><span>A: ${parentA?.name ?? "—"}</span><span>B: ${parentB?.name ?? "—"}</span></div>
    ${oddsHtml}
  `;

  el.querySelectorAll<HTMLButtonElement>("[data-parent]").forEach((btn) => {
    btn.onclick = () => {
      if (btn.dataset.parent === "a") selected.a = btn.dataset.id ?? "";
      else selected.b = btn.dataset.id ?? "";
      renderRight(el, snapshot, handlers, selected);
    };
  });
  const breedBtn = el.querySelector<HTMLButtonElement>("#breed-btn");
  if (breedBtn) breedBtn.onclick = () => handlers.act({ type: "breed", parentA: selected.a, parentB: selected.b });
  el.querySelector<HTMLButtonElement>("[data-claim]")!.onclick = () => handlers.act({ type: "claimStarter" });
  el.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((btn) => {
    btn.onclick = () => handlers.act({ type: "buyManual", treeId: btn.dataset.buy as SkillTreeId });
  });
  el.querySelectorAll<HTMLButtonElement>("[data-inject]").forEach((btn) => {
    btn.onclick = () => handlers.act({ type: "injectManual", manualId: btn.dataset.inject });
  });
  el.querySelectorAll<HTMLButtonElement>("[data-queue]").forEach((btn) => {
    btn.onclick = () =>
      handlers.act({
        type: "queueSkill",
        skillId: btn.dataset.queue,
        targetLevel: Number(btn.dataset.level),
      });
  });
}

function roman(level: number): string {
  return ["0", "I", "II", "III", "IV", "V"][level] ?? String(level);
}

function slotKey(slot: string): "carapace" | "droneBay" | "drone" | "cargoPod" | "station" {
  if (slot === "drone_bay") return "droneBay";
  if (slot === "cargo_pod") return "cargoPod";
  if (slot === "station") return "station";
  if (slot === "drone") return "drone";
  return "carapace";
}

function isLocalHost(): boolean {
  return location.hostname === "127.0.0.1" || location.hostname === "localhost";
}

async function grantAllLocalSkins(playerId: string): Promise<void> {
  await fetch("/api/fixtures/grant-skin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      playerId,
      skins: SKIN_CATALOG.filter((skin) => skin.skinId !== "standard-cyan"),
    }),
  });
}

export { SKILL_CATALOG };
