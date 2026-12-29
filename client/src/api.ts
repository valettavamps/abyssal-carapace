import type { GameAction, PlayerSnapshot } from "@abyssal/shared";

const STORAGE_KEY = "abyssal-carapace-player-id";

export function getOrCreatePlayerId(): string {
  const existing = localStorage.getItem(STORAGE_KEY);
  if (existing) return existing;
  const id = `guest-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  localStorage.setItem(STORAGE_KEY, id);
  return id;
}

async function parse(res: Response): Promise<PlayerSnapshot> {
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as PlayerSnapshot;
}

export async function fetchState(playerId: string): Promise<PlayerSnapshot> {
  const res = await fetch(`/api/player/${playerId}/state`);
  return parse(res);
}

export async function sendAction(playerId: string, action: GameAction): Promise<PlayerSnapshot> {
  const res = await fetch(`/api/player/${playerId}/action`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(action),
  });
  return parse(res);
}
