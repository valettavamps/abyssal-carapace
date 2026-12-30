export const SOLANA_CLUSTER_DEVNET = "devnet" as const;
export const SOLANA_CLUSTER_LOCAL = "local-validator" as const;
export type SolanaCluster = typeof SOLANA_CLUSTER_DEVNET | typeof SOLANA_CLUSTER_LOCAL;

export const DEFAULT_DEVNET_RPC_URL = "https://api.devnet.solana.com";
export const DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const TOKEN_METADATA_PROGRAM_ID = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";
export const MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

/** Public receive-only Paint-Bay treasury. The matching secret is discarded and never stored. */
export const DEFAULT_PAINT_BAY_TREASURY = "6Am6191pMpDF3VqsXCrtg2bLBdmeeGfWFs1wXEZH3stU";
export const DEFAULT_PAINT_BAY_FEE_LAMPORTS = 1_000_000;
export const DEFAULT_PAINT_BAY_FEE_USDC_UNITS = 10_000;
export const SIWS_NONCE_TTL_MS = 5 * 60 * 1000;
export const CORATIDE_SKIN_SYMBOL = "CORASKIN";

const MAINNET_MARKERS = [
  "api.mainnet-beta.solana.com",
  "mainnet-beta",
  "mainnet.solana.com",
  "solana-mainnet",
];

export function assertDevnetOnly(cluster: string, rpcUrl: string): void {
  const normalized = cluster.trim().toLowerCase();
  if (normalized !== SOLANA_CLUSTER_DEVNET && normalized !== SOLANA_CLUSTER_LOCAL) {
    throw Object.assign(new Error("Coratide Solana flows are devnet-only"), { code: "mainnet_forbidden" });
  }
  const rpc = rpcUrl.trim().toLowerCase();
  if (MAINNET_MARKERS.some((marker) => rpc.includes(marker))) {
    throw Object.assign(new Error("Mainnet RPC is forbidden"), { code: "mainnet_forbidden" });
  }
}

export function explorerTxUrl(signature: string, cluster: SolanaCluster): string {
  if (cluster === SOLANA_CLUSTER_LOCAL) {
    return `local-validator:${signature}`;
  }
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

export function explorerAddressUrl(address: string, cluster: SolanaCluster): string {
  if (cluster === SOLANA_CLUSTER_LOCAL) {
    return `local-validator:${address}`;
  }
  return `https://explorer.solana.com/address/${address}?cluster=devnet`;
}
