import {
  TOKEN_METADATA_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  checkMagicEdenRoyalties,
  decodeBase58,
  isCoratideCosmetic,
  mapMetadataToSkin,
  parseMetadataAccount,
  type CosmeticSkin,
  type ParsedNftMetadata,
  type RoyaltyCheckResult,
} from "@abyssal/shared";
import { decodeAccountData, READ_CACHE_TTL_MS, solanaRpc } from "./solana-rpc.js";
import type { Env } from "./env.js";
import { walletCluster, walletRpcUrl } from "./wallet.js";
import { findProgramAddress } from "./pda.js";

export interface OwnedCosmeticNft {
  mint: string;
  metadata: ParsedNftMetadata;
  skin: CosmeticSkin;
  royalty: RoyaltyCheckResult;
}

interface TokenAccountsResult {
  value: Array<{
    account: {
      data: {
        parsed?: {
          info?: {
            mint?: string;
            tokenAmount?: { amount?: string; decimals?: number };
          };
        };
      };
    };
  }>;
}

export async function metadataPda(mint: string): Promise<string> {
  return findProgramAddress(
    [new TextEncoder().encode("metadata"), decodeBase58(TOKEN_METADATA_PROGRAM_ID), decodeBase58(mint)],
    TOKEN_METADATA_PROGRAM_ID,
  );
}

const nftListCache = new Map<string, { expiresAt: number; nfts: OwnedCosmeticNft[] }>();

export function clearOwnedNftCache(): void {
  nftListCache.clear();
}

export async function readOwnedCosmeticNfts(
  env: Env,
  owner: string,
  collectionMint: string | null,
): Promise<OwnedCosmeticNft[]> {
  const cacheId = `${owner}:${collectionMint ?? ""}`;
  const cached = nftListCache.get(cacheId);
  if (cached && cached.expiresAt > Date.now()) return cached.nfts;
  const rpcUrl = walletRpcUrl(env);
  const cluster = walletCluster(env);
  const accounts = await solanaRpc<TokenAccountsResult>(rpcUrl, cluster, "getTokenAccountsByOwner", [
    owner,
    { programId: TOKEN_PROGRAM_ID },
    { encoding: "jsonParsed", commitment: "confirmed" },
  ]);
  const owned: OwnedCosmeticNft[] = [];
  for (const entry of accounts.value ?? []) {
    const info = entry.account.data.parsed?.info;
    const mint = info?.mint;
    const amount = info?.tokenAmount?.amount;
    const decimals = info?.tokenAmount?.decimals;
    if (!mint || amount !== "1" || decimals !== 0) continue;
    const pda = await metadataPda(mint);
    const account = await solanaRpc<{ value: { data: unknown } | null }>(rpcUrl, cluster, "getAccountInfo", [
      pda,
      { encoding: "base64", commitment: "confirmed" },
    ]);
    const bytes = decodeAccountData(account.value);
    if (!bytes) continue;
    let metadata: ParsedNftMetadata;
    try {
      metadata = parseMetadataAccount(mint, bytes);
    } catch {
      continue;
    }
    if (!isCoratideCosmetic(metadata, collectionMint)) continue;
    let offchain: import("@abyssal/shared").OffchainSkinJson | null = null;
    if (metadata.uri.startsWith("http")) {
      try {
        const response = await fetch(metadata.uri);
        if (response.ok) offchain = (await response.json()) as import("@abyssal/shared").OffchainSkinJson;
      } catch {
        offchain = null;
      }
    }
    try {
      const skin = mapMetadataToSkin(metadata, offchain);
      owned.push({
        mint,
        metadata,
        skin,
        royalty: checkMagicEdenRoyalties(metadata, collectionMint),
      });
    } catch {
      continue;
    }
  }
  nftListCache.set(cacheId, { expiresAt: Date.now() + READ_CACHE_TTL_MS, nfts: owned });
  return owned;
}
