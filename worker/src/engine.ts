import {
  applyWorldAction,
  createPlayer,
  emptyWorldSocial,
  normalizePlayer,
  normalizeWorld,
  snapshotPlayer,
  tickPlayer,
  validateClientPacket,
  zoneMap,
  runAc3Fixture,
  runAc4Fixture,
  runAc5Fixture,
  runAc6Fixture,
  previewBreedOdds,
  runBreedingDepthFixture,
  injectWorldClock,
  resolveWorldNow,
  vulnerabilityWindow,
  type GameAction,
  type PlayerSnapshot,
  type PlayerState,
  type WorldSocialState,
} from "@abyssal/shared";

export interface StorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

const STATE_KEY = "player-state";
const WORLD_KEY = "world-social";

export class PlayerCarrierEngine {
  constructor(
    private readonly storage: StorageLike,
    private readonly now: () => number = () => Date.now(),
    private readonly worldStorage: StorageLike = storage,
  ) {}

  async loadOrCreate(playerId: string): Promise<PlayerState> {
    const existing = await this.storage.get<PlayerState>(STATE_KEY);
    if (existing) return normalizePlayer(existing, this.now());
    const created = createPlayer(playerId, this.now());
    await this.storage.put(STATE_KEY, created);
    return created;
  }

  async loadWorld(): Promise<WorldSocialState> {
    return normalizeWorld((await this.worldStorage.get<WorldSocialState>(WORLD_KEY)) ?? emptyWorldSocial());
  }

  async snapshot(playerId: string): Promise<PlayerSnapshot> {
    const loaded = await this.loadOrCreate(playerId);
    const world = await this.loadWorld();
    const now = resolveWorldNow(world, this.now());
    const ticked = tickPlayer(loaded, now, world);
    await this.storage.put(STATE_KEY, ticked.player);
    await this.worldStorage.put(WORLD_KEY, ticked.world);
    return snapshotPlayer(ticked.player, now, ticked.world);
  }

  async act(playerId: string, action: GameAction, options: { allowCosmeticGrant?: boolean } = {}): Promise<PlayerSnapshot> {
    const loaded = await this.loadOrCreate(playerId);
    const world = await this.loadWorld();
    const now = resolveWorldNow(world, this.now());
    const packet = validateClientPacket(loaded, action, now);
    if (!packet.ok) {
      const err = new Error(packet.reason) as Error & { code?: string };
      err.code = packet.code;
      throw err;
    }
    if ((action.type === "grantSkin" || action.type === "unequipSkin") && !options.allowCosmeticGrant) {
      const err = new Error("Cosmetic grants are local/dev only") as Error & { code?: string };
      err.code = "local_grant_only";
      throw err;
    }
    const next = applyWorldAction(loaded, world, action, now);
    await this.storage.put(STATE_KEY, next.player);
    await this.worldStorage.put(WORLD_KEY, next.world);
    return snapshotPlayer(next.player, now, next.world);
  }

  async activatePaidSkin(playerId: string, skin: unknown): Promise<PlayerSnapshot> {
    return this.act(playerId, { type: "grantSkin", skin }, { allowCosmeticGrant: true });
  }

  async breedOdds(playerId: string, parentA: string, parentB: string) {
    const player = await this.loadOrCreate(playerId);
    const a = player.hatchery.pilots.find((pilot) => pilot.id === parentA);
    const b = player.hatchery.pilots.find((pilot) => pilot.id === parentB);
    if (!a || !b) throw new Error("Parent pilot not found");
    return previewBreedOdds(a, b);
  }

  async defaultOverview(playerId: string) {
    const snap = await this.snapshot(playerId);
    const player = await this.loadOrCreate(playerId);
    return {
      zoneId: snap.zoneId,
      overview: snap.overview,
      discoveredAnomalyIds: player.discoveredAnomalyIds,
    };
  }
}

export class WorldEngine {
  constructor(
    private readonly storage: StorageLike,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async load(): Promise<WorldSocialState> {
    return normalizeWorld((await this.storage.get<WorldSocialState>(WORLD_KEY)) ?? emptyWorldSocial());
  }

  async save(world: WorldSocialState): Promise<void> {
    await this.storage.put(WORLD_KEY, world);
  }

  async snapshot() {
    const world = await this.load();
    const now = resolveWorldNow(world, this.now());
    return {
      serverNow: now,
      map: zoneMap(),
      guilds: world.guilds,
      guildBookmarks: world.guildBookmarks,
      wardenLog: world.wardenLog,
      combatLog: world.combatLog,
      wrecks: world.wrecks,
      combatants: world.combatants,
      outposts: world.outposts,
      vulnerability: vulnerabilityWindow(now),
      clock: world.clock,
    };
  }

  fixture() {
    return runAc3Fixture(this.now());
  }

  fixtureAc4() {
    return runAc4Fixture(this.now());
  }

  fixtureAc5() {
    return runAc5Fixture();
  }

  fixtureAc6() {
    return runAc6Fixture();
  }

  fixtureBreedingDepth() {
    return runBreedingDepthFixture();
  }

  async setClock(desiredNow: number | null) {
    const wall = this.now();
    const loaded = await this.load();
    const world = injectWorldClock(loaded, desiredNow, wall);
    const resolved = desiredNow == null ? wall : desiredNow;
    await this.save({ ...world, lastCombatTickAt: resolved });
    return this.snapshot();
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
