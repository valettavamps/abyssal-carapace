import { DEPTH_VERSION, migratePosition } from "./depth.js";
import { zoneById } from "./world.js";

export interface GuildChatMessage {
  id: string;
  guildId: string;
  fromId: string;
  text: string;
  at: number;
}

export interface Guild {
  id: string;
  name: string;
  memberIds: string[];
  inviteIds: string[];
  chat: GuildChatMessage[];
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
  outposts: import("./outpost.js").OutpostStation[];
  clock: import("./outpost.js").WorldClock | null;
  depthVersion: number;
}

export interface WardenEvent {
  at: number;
  zoneId: string;
  security: "high" | "low" | "null";
  aggressorId: string;
  intervened: boolean;
  delayMs: number | null;
}

const CHAT_CAP = 40;
const GUILD_CAP = 25;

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
    outposts: [],
    clock: null,
    depthVersion: DEPTH_VERSION,
  };
}

export function normalizeWorld(state: WorldSocialState | null | undefined): WorldSocialState {
  const base = emptyWorldSocial();
  if (!state) return base;
  return {
    ...base,
    ...state,
    guilds: (state.guilds ?? []).map((guild) => ({
      ...guild,
      memberIds: guild.memberIds ?? [],
      inviteIds: guild.inviteIds ?? [],
      chat: guild.chat ?? [],
    })),
    guildBookmarks: (state.guildBookmarks ?? []).map((bookmark) => ({
      ...bookmark,
      position: migratePosition(zoneById(bookmark.zoneId), bookmark.position, bookmark.position),
    })),
    wardenLog: state.wardenLog ?? [],
    combatants: Object.fromEntries(
      Object.entries(state.combatants ?? {}).map(([id, combatant]) => [
        id,
        {
          ...combatant,
          position: migratePosition(zoneById(combatant.zoneId), combatant.position, combatant.position),
        },
      ]),
    ),
    combatLog: state.combatLog ?? [],
    wrecks: (state.wrecks ?? []).map((wreck) => ({
      ...wreck,
      position: migratePosition(zoneById(wreck.zoneId), wreck.position, wreck.position),
    })),
    lastCombatTickAt: state.lastCombatTickAt ?? 0,
    combatTick: state.combatTick ?? 0,
    outposts: (state.outposts ?? []).map((outpost) => ({
      ...outpost,
      position: migratePosition(zoneById(outpost.zoneId), outpost.position, outpost.position),
    })),
    clock: state.clock ?? null,
    depthVersion: DEPTH_VERSION,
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
    guilds: [...state.guilds, { id: guildId, name, memberIds: [founderId], inviteIds: [], chat: [], createdAt: now }],
  };
}

export function inviteToGuild(state: WorldSocialState, guildId: string, fromId: string, targetId: string): WorldSocialState {
  const guild = state.guilds.find((entry) => entry.id === guildId);
  if (!guild) throw new Error("Unknown guild");
  if (!guild.memberIds.includes(fromId)) throw new Error("Only guild members can invite");
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(targetId)) throw new Error("Forged player id");
  if (guild.memberIds.includes(targetId)) return state;
  if (guild.memberIds.length >= GUILD_CAP) throw new Error("Guild is full");
  if (guild.inviteIds.includes(targetId)) return state;
  return {
    ...state,
    guilds: state.guilds.map((entry) =>
      entry.id === guildId ? { ...entry, inviteIds: [...entry.inviteIds, targetId] } : entry,
    ),
  };
}

export function joinGuild(state: WorldSocialState, guildId: string, playerId: string): WorldSocialState {
  const guild = state.guilds.find((entry) => entry.id === guildId);
  if (!guild) throw new Error("Unknown guild");
  if (state.guilds.some((entry) => entry.memberIds.includes(playerId))) throw new Error("Already in a guild");
  if (guild.memberIds.length >= GUILD_CAP) throw new Error("Guild is full");
  return {
    ...state,
    guilds: state.guilds.map((entry) =>
      entry.id === guildId
        ? { ...entry, memberIds: [...entry.memberIds, playerId], inviteIds: entry.inviteIds.filter((id) => id !== playerId) }
        : entry,
    ),
  };
}

export function leaveGuild(state: WorldSocialState, playerId: string): WorldSocialState {
  const guild = guildForPlayer(state, playerId);
  if (!guild) throw new Error("Not in a guild");
  const remaining = guild.memberIds.filter((id) => id !== playerId);
  if (remaining.length === 0) {
    return {
      ...state,
      guilds: state.guilds.filter((entry) => entry.id !== guild.id),
      guildBookmarks: state.guildBookmarks.filter((bookmark) => bookmark.guildId !== guild.id),
      outposts: (state.outposts ?? []).filter((outpost) => outpost.guildId !== guild.id),
    };
  }
  return {
    ...state,
    guilds: state.guilds.map((entry) =>
      entry.id === guild.id ? { ...entry, memberIds: remaining, inviteIds: entry.inviteIds.filter((id) => id !== playerId) } : entry,
    ),
  };
}

export function postGuildChat(state: WorldSocialState, playerId: string, text: string, now: number): WorldSocialState {
  const guild = guildForPlayer(state, playerId);
  if (!guild) throw new Error("Join a guild before using guild chat");
  const trimmed = text.trim().slice(0, 240);
  if (!trimmed) throw new Error("Chat message required");
  const message: GuildChatMessage = {
    id: `chat-${guild.id}-${now}-${guild.chat.length + 1}`,
    guildId: guild.id,
    fromId: playerId,
    text: trimmed,
    at: now,
  };
  return {
    ...state,
    guilds: state.guilds.map((entry) =>
      entry.id === guild.id ? { ...entry, chat: [...entry.chat, message].slice(-CHAT_CAP) } : entry,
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
