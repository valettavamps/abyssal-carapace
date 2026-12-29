import type { BreedOdds, GameAction, PlayerSnapshot } from "@abyssal/shared";

const STORAGE_KEY = "coratide-player-id";

export function getOrCreatePlayerId(): string {
  const params = new URLSearchParams(location.search);
  const forced = params.get("player");
  if (forced && /^[a-zA-Z0-9_-]{3,80}$/.test(forced)) return forced;
  const existing = localStorage.getItem(STORAGE_KEY);
  if (existing) return existing;
  const id = `guest-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  localStorage.setItem(STORAGE_KEY, id);
  return id;
}

let nextSeq = 1;

export function syncSeq(lastSeq: number | undefined): void {
  nextSeq = Math.max(nextSeq, (lastSeq ?? 0) + 1);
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

export async function fetchBreedOdds(playerId: string, parentA: string, parentB: string): Promise<BreedOdds> {
  const params = new URLSearchParams({ parentA, parentB });
  const res = await fetch(`/api/player/${playerId}/breed-odds?${params.toString()}`);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as BreedOdds;
}

export async function sendAction(playerId: string, action: GameAction): Promise<PlayerSnapshot> {
  const seq = nextSeq;
  nextSeq += 1;
  try {
    const res = await fetch(`/api/player/${playerId}/action`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...action, seq }),
    });
    const snap = await parse(res);
    syncSeq(snap.combat?.lastSeq);
    return snap;
  } catch (err) {
    nextSeq = seq;
    throw err;
  }
}
