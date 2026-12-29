export interface Guild {
  id: string;
  name: string;
  memberIds: string[];
  createdAt: number;
}

export interface WorldSocialState {
  guilds: Guild[];
  guildBookmarks: import("./exploration.js").Bookmark[];
  wardenLog: WardenEvent[];
  combatants: Record<string, import("./combat.js").Combatant>;
  combatLog: import("./combat.js").CombatLogEntry[];
  wrecks: import("./combat.js").LootWreck[];
  lastCombatTickAt: number;
  combatTick: number;
}

export interface WardenEvent {
  at: number;
  zoneId: string;
  security: "high" | "low" | "null";
  aggressorId: string;
  intervened: boolean;
  delayMs: number | null;
}

export function emptyWorldSocial(): WorldSocialState {
  return {
    guilds: [],
    guildBookmarks: [],
    wardenLog: [],
    combatants: {},
    combatLog: [],
    wrecks: [],
    lastCombatTickAt: 0,
    combatTick: 0,
  };
}

export function normalizeWorld(state: WorldSocialState | null | undefined): WorldSocialState {
  const base = emptyWorldSocial();
  if (!state) return base;
  return {
    ...base,
    ...state,
    guilds: state.guilds ?? [],
    guildBookmarks: state.guildBookmarks ?? [],
    wardenLog: state.wardenLog ?? [],
    combatants: state.combatants ?? {},
    combatLog: state.combatLog ?? [],
    wrecks: state.wrecks ?? [],
    lastCombatTickAt: state.lastCombatTickAt ?? 0,
    combatTick: state.combatTick ?? 0,
  };
}

export function createGuild(state: WorldSocialState, guildId: string, name: string, founderId: string, now: number): WorldSocialState {
  const existing = state.guilds.find((guild) => guild.id === guildId);
  if (existing) {
    if (existing.memberIds.includes(founderId)) return state;
    throw new Error("Guild already exists");
  }
  if (state.guilds.some((guild) => guild.memberIds.includes(founderId))) throw new Error("Already in a guild");
  return {
    ...state,
    guilds: [...state.guilds, { id: guildId, name, memberIds: [founderId], createdAt: now }],
  };
}

export function joinGuild(state: WorldSocialState, guildId: string, playerId: string): WorldSocialState {
  const guild = state.guilds.find((entry) => entry.id === guildId);
  if (!guild) throw new Error("Unknown guild");
  if (state.guilds.some((entry) => entry.memberIds.includes(playerId))) throw new Error("Already in a guild");
  if (guild.memberIds.length >= 25) throw new Error("Guild is full");
  return {
    ...state,
    guilds: state.guilds.map((entry) =>
      entry.id === guildId ? { ...entry, memberIds: [...entry.memberIds, playerId] } : entry,
    ),
  };
}

export function guildForPlayer(state: WorldSocialState, playerId: string): Guild | undefined {
  return state.guilds.find((guild) => guild.memberIds.includes(playerId));
}

export function sameGuild(state: WorldSocialState, a: string, b: string): boolean {
  const guild = guildForPlayer(state, a);
  return Boolean(guild && guild.memberIds.includes(b));
}
