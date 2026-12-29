import { decodeBase58, encodeBase58 } from "./base58.js";
import { catalogSkin, type CosmeticSkin, type SkinSlot, isSkinSlot } from "./cosmetics.js";
import { CORATIDE_SKIN_SYMBOL } from "./solana.js";

export interface MetadataCreator {
  address: string;
  verified: boolean;
  share: number;
}

export interface ParsedNftMetadata {
  mint: string;
  updateAuthority: string;
  name: string;
  symbol: string;
  uri: string;
  sellerFeeBasisPoints: number;
  creators: MetadataCreator[];
  primarySaleHappened: boolean;
  isMutable: boolean;
  tokenStandard: number | null;
  collection: { verified: boolean; key: string } | null;
  ruleSet: string | null;
}

export interface OffchainSkinJson {
  name?: string;
  symbol?: string;
  attributes?: Array<{ trait_type?: string; value?: string }>;
  properties?: { category?: string };
}

const TOKEN_STANDARD_PROGRAMMABLE = 4;

export function parseMetadataAccount(mint: string, data: Uint8Array): ParsedNftMetadata {
  if (data.length < 1 + 32 + 32 + 4) {
    throw Object.assign(new Error("Metadata account too small"), { code: "invalid_metadata" });
  }
  let offset = 0;
  const key = data[offset]!;
  offset += 1;
  if (key !== 4) {
    throw Object.assign(new Error("Account is not Metaplex metadata"), { code: "invalid_metadata" });
  }
  const updateAuthority = encodeBase58(data.slice(offset, offset + 32));
  offset += 32;
  const accountMint = encodeBase58(data.slice(offset, offset + 32));
  offset += 32;
  if (accountMint !== mint) {
    throw Object.assign(new Error("Metadata mint mismatch"), { code: "invalid_metadata" });
  }
  const name = readPaddedString(data, offset, 32);
  offset += 4 + 32;
  const symbol = readPaddedString(data, offset, 10);
  offset += 4 + 10;
  const uri = readPaddedString(data, offset, 200);
  offset += 4 + 200;
  const sellerFeeBasisPoints = data[offset]! | (data[offset + 1]! << 8);
  offset += 2;
  const creators: MetadataCreator[] = [];
  const creatorsOption = data[offset]!;
  offset += 1;
  if (creatorsOption === 1) {
    const count = readU32(data, offset);
    offset += 4;
    for (let i = 0; i < count; i += 1) {
      creators.push({
        address: encodeBase58(data.slice(offset, offset + 32)),
        verified: data[offset + 32] === 1,
        share: data[offset + 33]!,
      });
      offset += 34;
    }
  }
  const primarySaleHappened = data[offset] === 1;
  offset += 1;
  const isMutable = data[offset] === 1;
  offset += 1;
  offset = skipOptionByte(data, offset);
  let tokenStandard: number | null = null;
  if (offset < data.length) {
    const option = data[offset]!;
    offset += 1;
    if (option === 1) {
      tokenStandard = data[offset]!;
      offset += 1;
    }
  }
  let collection: { verified: boolean; key: string } | null = null;
  if (offset < data.length) {
    const option = data[offset]!;
    offset += 1;
    if (option === 1) {
      collection = {
        verified: data[offset] === 1,
        key: encodeBase58(data.slice(offset + 1, offset + 33)),
      };
      offset += 33;
    }
  }
  offset = skipUses(data, offset);
  offset = skipCollectionDetails(data, offset);
  let ruleSet: string | null = null;
  if (offset < data.length) {
    const option = data[offset]!;
    offset += 1;
    if (option === 1) {
      const variant = data[offset]!;
      offset += 1;
      if (variant === 0 && offset < data.length) {
        const ruleOption = data[offset]!;
        offset += 1;
        if (ruleOption === 1) {
          ruleSet = encodeBase58(data.slice(offset, offset + 32));
        }
      }
    }
  }
  return {
    mint,
    updateAuthority,
    name: name.replace(/\0/g, "").trim(),
    symbol: symbol.replace(/\0/g, "").trim(),
    uri: uri.replace(/\0/g, "").trim(),
    sellerFeeBasisPoints,
    creators,
    primarySaleHappened,
    isMutable,
    tokenStandard,
    collection,
    ruleSet,
  };
}

export function mapMetadataToSkin(metadata: ParsedNftMetadata, offchain?: OffchainSkinJson | null): CosmeticSkin {
  const attrs = new Map(
    (offchain?.attributes ?? [])
      .filter((entry) => entry.trait_type && entry.value)
      .map((entry) => [entry.trait_type!.toLowerCase(), entry.value!]),
  );
  const slotRaw = attrs.get("slot") ?? inferSlotFromName(metadata.name);
  const skinId = attrs.get("skinid") ?? attrs.get("skin_id") ?? inferSkinId(metadata.name);
  if (!isSkinSlot(slotRaw)) {
    throw Object.assign(new Error("NFT metadata is missing a Coratide skin slot"), { code: "unmapped_skin" });
  }
  const catalog = catalogSkin(skinId, slotRaw);
  if (!catalog) {
    throw Object.assign(new Error("NFT does not map to a catalog cosmetic"), { code: "unmapped_skin" });
  }
  return { ...catalog };
}

export function isCoratideCosmetic(metadata: ParsedNftMetadata, collectionMint: string | null | undefined): boolean {
  if (collectionMint && metadata.collection?.key === collectionMint && metadata.collection.verified) return true;
  return metadata.symbol === CORATIDE_SKIN_SYMBOL;
}

export function isProgrammableNft(metadata: ParsedNftMetadata): boolean {
  return metadata.tokenStandard === TOKEN_STANDARD_PROGRAMMABLE;
}

function inferSlotFromName(name: string): SkinSlot | string {
  const lower = name.toLowerCase();
  if (lower.includes("drone bay") || lower.includes("drone_bay")) return "drone_bay";
  if (lower.includes("cargo")) return "cargo_pod";
  if (lower.includes("station")) return "station";
  if (lower.includes("drone")) return "drone";
  return "carapace";
}

function inferSkinId(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("ember")) return "abyss-ember";
  if (lower.includes("jade")) return "reef-jade";
  if (lower.includes("violet") || lower.includes("pulse")) return "violet-pulse";
  if (lower.includes("amber")) return "amber-hold";
  if (lower.includes("lantern")) return "trench-lantern";
  if (lower.includes("cyan")) return "standard-cyan";
  return "abyss-ember";
}

function readPaddedString(data: Uint8Array, offset: number, max: number): string {
  const len = Math.min(readU32(data, offset), max);
  return new TextDecoder().decode(data.slice(offset + 4, offset + 4 + len));
}

function readU32(data: Uint8Array, offset: number): number {
  return data[offset]! | (data[offset + 1]! << 8) | (data[offset + 2]! << 16) | (data[offset + 3]! << 24);
}

function skipOptionByte(data: Uint8Array, offset: number): number {
  if (offset >= data.length) return offset;
  const option = data[offset]!;
  return option === 1 ? offset + 2 : offset + 1;
}

function skipUses(data: Uint8Array, offset: number): number {
  if (offset >= data.length) return offset;
  const option = data[offset]!;
  offset += 1;
  return option === 1 ? offset + 17 : offset;
}

function skipCollectionDetails(data: Uint8Array, offset: number): number {
  if (offset >= data.length) return offset;
  const option = data[offset]!;
  offset += 1;
  if (option !== 1) return offset;
  const variant = data[offset]!;
  offset += 1;
  return variant === 0 ? offset + 8 : offset;
}

export function pubkeyBytes(value: string): Uint8Array {
  return decodeBase58(value);
}
