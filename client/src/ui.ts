import {
  DRONE_LABELS,
  DRONE_ROLES,
  SKILL_CATALOG,
  SKILL_TREES,
  SPECIES_LABELS,
  TREE_LABELS,
  previewBreedOdds,
  skillsForTree,
  type BayFitting,
  type DroneRole,
  type GameAction,
  type PlayerSnapshot,
  type SkillTreeId,
} from "@abyssal/shared";

export interface UiHandlers {
  act: (action: GameAction) => Promise<void>;
}

export function renderHud(el: HTMLElement, snapshot: PlayerSnapshot | null, fps: number): void {
  if (!snapshot) {
    el.innerHTML = `<span>FPS <b>${fps}</b></span>`;
    return;
  }
  const d = snapshot.derived;
  el.innerHTML = `
    <span>FPS <b id="fps-meter">${fps}</b></span>
    <span>Speed <b id="hud-speed">${d.speed.toFixed(2)}</b></span>
    <span>Cargo <b id="hud-cargo">${d.cargoUsed.toFixed(1)} / ${d.cargoCapacity}</b></span>
    <span>Bays <b>${d.droneBayCount} drone · ${d.cargoPodCount} pod</b></span>
    <span>Drones <b>${DRONE_ROLES.filter((r) => snapshot.drones[r].status !== "docked").length}/5</b></span>
  `;
}

export function renderLeft(el: HTMLElement, snapshot: PlayerSnapshot | null, handlers: UiHandlers): void {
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
    <h2>Shell Drone Wing</h2>
    <p class="muted">Launch from carapace bays, patrol/orbit/mine, then recall to dock.</p>
    ${drones}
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
}

export function renderRight(el: HTMLElement, snapshot: PlayerSnapshot | null, handlers: UiHandlers, selected: { a: string; b: string }): void {
  if (!snapshot) {
    el.innerHTML = `<h2>Hatchery & Skills</h2>`;
    return;
  }

  const offspring = [...snapshot.hatchery.pilots].reverse().find((p) => p.parentIds);
  const pilots = snapshot.hatchery.pilots
    .map(
      (p) => `<div class="row">
        <span>${p.name}${p.parentIds ? " · offspring" : ""} <span class="muted">H${p.traits.harvest} C${p.traits.carapace} P${p.traits.pulse}</span></span>
        <span><button data-parent="a" data-id="${p.id}">A</button> <button data-parent="b" data-id="${p.id}">B</button></span>
      </div>`,
    )
    .join("");

  const parentA = snapshot.hatchery.pilots.find((p) => p.id === selected.a);
  const parentB = snapshot.hatchery.pilots.find((p) => p.id === selected.b);
  let oddsHtml = `<p class="muted">Select two parents to preview inheritance odds.</p>`;
  if (parentA && parentB && parentA.id !== parentB.id) {
    const odds = previewBreedOdds(parentA, parentB);
    oddsHtml = `<div class="card">
      <div class="row"><span>Harvest</span><span>A ${(odds.traits.harvest.parentA * 100).toFixed(0)}% · B ${(odds.traits.harvest.parentB * 100).toFixed(0)}% · mut ${(odds.traits.harvest.mutation * 100).toFixed(0)}%</span></div>
      <div class="row"><span>Carapace / Pulse</span><span>same 45/45/10 split</span></div>
      <button class="amber" id="breed-btn">Breed Offspring</button>
    </div>`;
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
    ${
      offspring
        ? `<div class="card"><div class="row"><strong>${offspring.name}</strong><span class="pill">bred offspring</span></div>
        <div class="muted">${SPECIES_LABELS[offspring.species]} · parents ${offspring.parentIds?.[0]} + ${offspring.parentIds?.[1]}</div>
        <div class="traits"><span>Harvest ${offspring.traits.harvest}</span><span>Carapace ${offspring.traits.carapace}</span><span>Pulse ${offspring.traits.pulse}</span></div></div>`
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

export { SKILL_CATALOG };
