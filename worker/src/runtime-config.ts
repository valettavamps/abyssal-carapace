import { isLocalGrantHost } from "@abyssal/shared";
import type { Env } from "./env.js";

export interface Ac7RuntimeConfig {
  rpcUrl?: string;
  cluster?: string;
  collectionMint?: string;
  usdcMint?: string;
}

const KEY = "ac7-runtime-config";

export async function loadRuntimeConfig(storage: DurableObjectStorage): Promise<Ac7RuntimeConfig> {
  return (await storage.get<Ac7RuntimeConfig>(KEY)) ?? {};
}

export async function saveRuntimeConfig(
  storage: DurableObjectStorage,
  hostname: string,
  config: Ac7RuntimeConfig,
): Promise<Ac7RuntimeConfig> {
  if (!isLocalGrantHost(hostname)) {
    throw Object.assign(new Error("Runtime Solana config is local/dev only"), { code: "local_only" });
  }
  const next = { ...(await loadRuntimeConfig(storage)), ...config };
  await storage.put(KEY, next);
  return next;
}

export function collectionMintFor(env: Env, runtime: Ac7RuntimeConfig): string | null {
  const value = (runtime.collectionMint ?? env.CORATIDE_COLLECTION_MINT ?? "").trim();
  return value || null;
}

export function applyRuntimeEnv(env: Env, runtime: Ac7RuntimeConfig): Env {
  return {
    ...env,
    SOLANA_RPC_URL: runtime.rpcUrl ?? env.SOLANA_RPC_URL,
    SOLANA_CLUSTER: runtime.cluster ?? env.SOLANA_CLUSTER,
    CORATIDE_COLLECTION_MINT: runtime.collectionMint ?? env.CORATIDE_COLLECTION_MINT,
    USDC_MINT_DEVNET: runtime.usdcMint ?? env.USDC_MINT_DEVNET,
  };
}
