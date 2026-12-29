import {
  applyAction,
  createPlayer,
  snapshotPlayer,
  tickPlayer,
  type GameAction,
  type PlayerSnapshot,
  type PlayerState,
} from "@abyssal/shared";

export interface StorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

const STATE_KEY = "player-state";

export class PlayerCarrierEngine {
  constructor(
    private readonly storage: StorageLike,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async loadOrCreate(playerId: string): Promise<PlayerState> {
    const existing = await this.storage.get<PlayerState>(STATE_KEY);
    if (existing) return existing;
    const created = createPlayer(playerId, this.now());
    await this.storage.put(STATE_KEY, created);
    return created;
  }

  async snapshot(playerId: string): Promise<PlayerSnapshot> {
    const now = this.now();
    const loaded = await this.loadOrCreate(playerId);
    const ticked = tickPlayer(loaded, now);
    await this.storage.put(STATE_KEY, ticked);
    return snapshotPlayer(ticked, now);
  }

  async act(playerId: string, action: GameAction): Promise<PlayerSnapshot> {
    const now = this.now();
    const loaded = await this.loadOrCreate(playerId);
    const next = applyAction(loaded, action, now);
    await this.storage.put(STATE_KEY, next);
    return snapshotPlayer(next, now);
  }
}

export class MemoryStorage implements StorageLike {
  private readonly data = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    return this.data.get(key) as T | undefined;
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.data.set(key, structuredClone(value));
  }
}
