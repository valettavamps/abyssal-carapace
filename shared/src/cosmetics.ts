export const SKIN_SLOTS = ["carapace", "drone_bay", "drone", "cargo_pod", "station"] as const;
export type SkinSlot = (typeof SKIN_SLOTS)[number];

export interface CosmeticSkin {
  skinId: string;
  slot: SkinSlot;
  color: string;
  patternId: string;
}

export interface CosmeticLoadout {
  carapace: CosmeticSkin | null;
  droneBay: CosmeticSkin | null;
  drone: CosmeticSkin | null;
  cargoPod: CosmeticSkin | null;
  station: CosmeticSkin | null;
}

export const COSMETIC_SKIN_KEYS = ["skinId", "slot", "color", "patternId"] as const;

export const FORBIDDEN_SKIN_FIELDS = [
  "damage",
  "shield",
  "shieldGate",
  "guard",
  "guardAbsorb",
  "speed",
  "currentSpeed",
  "training",
  "trainingRate",
  "mining",
  "miningRate",
  "miningYield",
  "cargo",
  "cargoCapacity",
  "harvest",
  "harvestBonus",
  "repair",
  "repairCost",
  "hull",
  "credits",
  "stats",
  "modifier",
  "bonus",
  "wallet",
  "signature",
  "payment",
] as const;

export const SKIN_CATALOG: CosmeticSkin[] = [
  { skinId: "abyss-ember", slot: "carapace", color: "#ff6a3d", patternId: "ember-scale" },
  { skinId: "reef-jade", slot: "drone_bay", color: "#3f8f78", patternId: "jade-plate" },
  { skinId: "violet-pulse", slot: "drone", color: "#b56bff", patternId: "pulse-ring" },
  { skinId: "amber-hold", slot: "cargo_pod", color: "#f0a43a", patternId: "amber-band" },
  { skinId: "trench-lantern", slot: "station", color: "#7af6ff", patternId: "lantern-grid" },
  { skinId: "standard-cyan", slot: "carapace", color: "#3ad4e6", patternId: "standard-cyan" },
];

const SLOT_TO_LOADOUT: Record<SkinSlot, keyof CosmeticLoadout> = {
  carapace: "carapace",
  drone_bay: "droneBay",
  drone: "drone",
  cargo_pod: "cargoPod",
  station: "station",
};

export function emptyCosmetics(): CosmeticLoadout {
  return {
    carapace: null,
    droneBay: null,
    drone: null,
    cargoPod: null,
    station: null,
  };
}

export function catalogSkin(skinId: string, slot?: SkinSlot): CosmeticSkin | undefined {
  return SKIN_CATALOG.find((skin) => skin.skinId === skinId && (slot == null || skin.slot === slot));
}

export function fullCosmeticLoadout(): CosmeticLoadout {
  return {
    carapace: { ...catalogSkin("abyss-ember", "carapace")! },
    droneBay: { ...catalogSkin("reef-jade", "drone_bay")! },
    drone: { ...catalogSkin("violet-pulse", "drone")! },
    cargoPod: { ...catalogSkin("amber-hold", "cargo_pod")! },
    station: { ...catalogSkin("trench-lantern", "station")! },
  };
}

export function normalizeCosmetics(loadout?: Partial<CosmeticLoadout> | null): CosmeticLoadout {
  const base = emptyCosmetics();
  if (!loadout) return base;
  return {
    carapace: sanitizeStoredSkin(loadout.carapace, "carapace"),
    droneBay: sanitizeStoredSkin(loadout.droneBay, "drone_bay"),
    drone: sanitizeStoredSkin(loadout.drone, "drone"),
    cargoPod: sanitizeStoredSkin(loadout.cargoPod, "cargo_pod"),
    station: sanitizeStoredSkin(loadout.station, "station"),
  };
}

export function parseCosmeticSkinPayload(payload: unknown): CosmeticSkin {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw Object.assign(new Error("Skin payload must be an object"), { code: "invalid_skin" });
  }
  const record = payload as Record<string, unknown>;
  const extra = Object.keys(record).filter((key) => !(COSMETIC_SKIN_KEYS as readonly string[]).includes(key));
  if (extra.length > 0) {
    const smuggled = extra.filter((key) =>
      (FORBIDDEN_SKIN_FIELDS as readonly string[]).includes(key) || /stat|modif|bonus|wallet|sign|pay/i.test(key),
    );
    const reason =
      smuggled.length > 0
        ? `Skin payload smuggled gameplay fields: ${smuggled.join(", ")}`
        : `Skin payload has unknown fields: ${extra.join(", ")}`;
    throw Object.assign(new Error(reason), { code: "smuggled_skin_stats" });
  }
  const skinId = typeof record.skinId === "string" ? record.skinId : "";
  const slot = record.slot;
  if (!skinId || !isSkinSlot(slot)) {
    throw Object.assign(new Error("skinId and slot are required"), { code: "invalid_skin" });
  }
  const catalog = catalogSkin(skinId, slot);
  const color = typeof record.color === "string" && record.color.length > 0 ? record.color : catalog?.color;
  const patternId =
    typeof record.patternId === "string" && record.patternId.length > 0 ? record.patternId : catalog?.patternId;
  if (!color || !patternId) {
    throw Object.assign(new Error("Unknown cosmetic skin"), { code: "invalid_skin" });
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
    throw Object.assign(new Error("Skin color must be a hex tint"), { code: "invalid_skin" });
  }
  return { skinId, slot, color, patternId };
}

export function applyCosmeticSkin(loadout: CosmeticLoadout, skin: CosmeticSkin): CosmeticLoadout {
  const next = normalizeCosmetics(loadout);
  next[SLOT_TO_LOADOUT[skin.slot]] = { ...skin };
  return next;
}

export function clearCosmeticSlot(loadout: CosmeticLoadout, slot: SkinSlot): CosmeticLoadout {
  const next = normalizeCosmetics(loadout);
  next[SLOT_TO_LOADOUT[slot]] = null;
  return next;
}

export function equippedSkinCount(loadout: CosmeticLoadout | null | undefined): number {
  const skins = normalizeCosmetics(loadout);
  return SKIN_SLOTS.filter((slot) => skins[SLOT_TO_LOADOUT[slot]] != null).length;
}

export function isSkinSlot(value: unknown): value is SkinSlot {
  return typeof value === "string" && (SKIN_SLOTS as readonly string[]).includes(value);
}

function sanitizeStoredSkin(value: CosmeticSkin | null | undefined, slot: SkinSlot): CosmeticSkin | null {
  if (!value) return null;
  try {
    return parseCosmeticSkinPayload({
      skinId: value.skinId,
      slot: value.slot ?? slot,
      color: value.color,
      patternId: value.patternId,
    });
  } catch {
    return null;
  }
}

export function isLocalGrantHost(hostname: string | null | undefined): boolean {
  const host = (hostname ?? "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "coratide.test" || host.endsWith(".local");
}
