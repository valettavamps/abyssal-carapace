import { decodeBase58 } from "./base58.js";
import type { MetadataCreator } from "./metadata.js";

export interface MetadataEncodeInput {
  updateAuthority: string;
  mint: string;
  name: string;
  symbol: string;
  uri: string;
  sellerFeeBasisPoints: number;
  creators: MetadataCreator[];
  collection: { verified: boolean; key: string } | null;
  tokenStandard?: number | null;
  ruleSet?: string | null;
}

export function encodeMetadataAccount(input: MetadataEncodeInput): Uint8Array {
  const parts: number[] = [];
  parts.push(4);
  pushBytes(parts, decodeBase58(input.updateAuthority));
  pushBytes(parts, decodeBase58(input.mint));
  pushPadded(parts, input.name, 32);
  pushPadded(parts, input.symbol, 10);
  pushPadded(parts, input.uri, 200);
  parts.push(input.sellerFeeBasisPoints & 0xff, (input.sellerFeeBasisPoints >> 8) & 0xff);
  parts.push(1);
  pushU32(parts, input.creators.length);
  for (const creator of input.creators) {
    pushBytes(parts, decodeBase58(creator.address));
    parts.push(creator.verified ? 1 : 0, creator.share);
  }
  parts.push(0, 1); // primary sale false, mutable true
  parts.push(0); // edition nonce none
  if (input.tokenStandard == null) {
    parts.push(0);
  } else {
    parts.push(1, input.tokenStandard);
  }
  if (!input.collection) {
    parts.push(0);
  } else {
    parts.push(1, input.collection.verified ? 1 : 0);
    pushBytes(parts, decodeBase58(input.collection.key));
  }
  parts.push(0); // uses none
  parts.push(0); // collection details none
  if (input.tokenStandard === 4) {
    parts.push(1, 0); // programmable config V1
    if (input.ruleSet) {
      parts.push(1);
      pushBytes(parts, decodeBase58(input.ruleSet));
    } else {
      parts.push(0);
    }
  } else {
    parts.push(0);
  }
  return Uint8Array.from(parts);
}

function pushPadded(parts: number[], value: string, max: number): void {
  const bytes = new TextEncoder().encode(value).slice(0, max);
  pushU32(parts, bytes.length);
  for (let i = 0; i < max; i += 1) parts.push(bytes[i] ?? 0);
}

function pushU32(parts: number[], value: number): void {
  parts.push(value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff);
}

function pushBytes(parts: number[], bytes: Uint8Array): void {
  for (const byte of bytes) parts.push(byte);
}
