import { assertDevnetOnly, SOLANA_CLUSTER_LOCAL } from "@abyssal/shared";

export const DEVNET_BUSY_MESSAGE = "devnet busy, try again";
export const READ_CACHE_TTL_MS = 60_000;

export const DEVNET_RPC_FALLBACKS = [
  "https://docs-demo.solana-devnet.quiknode.pro",
  "https://solana-devnet.api.onfinality.io/public",
  "https://solana-devnet.g.alchemy.com/v2/demo",
  "https://devnet.rpcpool.com",
  "https://solana-devnet.gateway.tatum.io",
] as const;

const CACHEABLE_READS = new Set(["getAccountInfo", "getTokenAccountsByOwner", "getMultipleAccounts"]);
const TATUM_UNSUPPORTED = new Set(["getTokenAccountsByOwner", "getProgramAccounts", "getBalance"]);

interface CacheEntry {
  expiresAt: number;
  result: unknown;
}

const memoryCache = new Map<string, CacheEntry>();

export function rpcCandidates(rpcUrl: string, cluster: string, method?: string): string[] {
  const primary = rpcUrl.trim();
  if (cluster.trim().toLowerCase() === SOLANA_CLUSTER_LOCAL) return [primary];
  const urls = [primary];
  for (const fallback of DEVNET_RPC_FALLBACKS) {
    if (!urls.includes(fallback)) urls.push(fallback);
  }
  if (method && TATUM_UNSUPPORTED.has(method)) {
    return urls.filter((url) => !url.includes("tatum.io"));
  }
  return urls;
}

function retryableStatus(status: number): boolean {
  return status === 403 || status === 404 || status === 408 || status === 425 || status === 429 || status >= 500;
}

function busyError(detail?: string): Error {
  return Object.assign(new Error(DEVNET_BUSY_MESSAGE), {
    code: "devnet_busy",
    detail: detail ?? DEVNET_BUSY_MESSAGE,
  });
}

function cacheKey(method: string, params: unknown[]): string {
  return `${method}:${JSON.stringify(params)}`;
}

async function readCached<T>(method: string, params: unknown[]): Promise<T | undefined> {
  if (!CACHEABLE_READS.has(method)) return undefined;
  const key = cacheKey(method, params);
  const now = Date.now();
  const memory = memoryCache.get(key);
  if (memory && memory.expiresAt > now) return memory.result as T;
  if (memory) memoryCache.delete(key);
  try {
    const cache = caches.default;
    const hit = await cache.match(new Request(`https://coratide-rpc-cache.invalid/${encodeURIComponent(key)}`));
    if (!hit) return undefined;
    const body = (await hit.json()) as CacheEntry;
    if (!body || body.expiresAt <= now) return undefined;
    memoryCache.set(key, body);
    return body.result as T;
  } catch {
    return undefined;
  }
}

async function writeCached(method: string, params: unknown[], result: unknown): Promise<void> {
  if (!CACHEABLE_READS.has(method)) return;
  const key = cacheKey(method, params);
  const entry: CacheEntry = { expiresAt: Date.now() + READ_CACHE_TTL_MS, result };
  memoryCache.set(key, entry);
  try {
    const cache = caches.default;
    await cache.put(
      new Request(`https://coratide-rpc-cache.invalid/${encodeURIComponent(key)}`),
      new Response(JSON.stringify(entry), {
        headers: { "content-type": "application/json", "cache-control": "max-age=60" },
      }),
    );
  } catch {
    // Cache API is optional; memory cache still covers the isolate.
  }
}

export function clearRpcReadCache(): void {
  memoryCache.clear();
}

async function solanaRpcOnce<T>(rpcUrl: string, method: string, params: unknown[]): Promise<T> {
  let response: Response;
  try {
    response = await fetch(rpcUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "coratide-devnet-reader",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  } catch (err) {
    throw Object.assign(new Error(err instanceof Error ? err.message : "Solana RPC network error"), {
      code: "rpc_error",
      retryable: true,
    });
  }
  const detail = await response.text();
  if (retryableStatus(response.status) || !response.ok) {
    throw Object.assign(new Error(`Solana RPC HTTP ${response.status}: ${detail.slice(0, 180)}`), {
      code: "rpc_error",
      status: response.status,
      retryable: true,
    });
  }
  let body: { result?: T; error?: { message?: string; code?: number } };
  try {
    body = JSON.parse(detail) as { result?: T; error?: { message?: string; code?: number } };
  } catch {
    throw Object.assign(new Error("Solana RPC returned a non-JSON response"), { code: "rpc_error", retryable: true });
  }
  if (body.error) {
    throw Object.assign(new Error(body.error.message ?? "Solana RPC error"), {
      code: "rpc_error",
      retryable: true,
    });
  }
  return body.result as T;
}

export async function solanaRpc<T>(
  rpcUrl: string,
  cluster: string,
  method: string,
  params: unknown[],
  options?: { bypassCache?: boolean },
): Promise<T> {
  assertDevnetOnly(cluster, rpcUrl);
  if (!options?.bypassCache) {
    const cached = await readCached<T>(method, params);
    if (cached !== undefined) return cached;
  }
  const candidates = rpcCandidates(rpcUrl, cluster, method);
  let lastError: Error | null = null;
  for (let pass = 0; pass < 2; pass += 1) {
    for (const candidate of candidates) {
      assertDevnetOnly(cluster, candidate);
      try {
        const result = await solanaRpcOnce<T>(candidate, method, params);
        if (!options?.bypassCache) await writeCached(method, params, result);
        return result;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        await new Promise((resolve) => setTimeout(resolve, 120 * (pass + 1)));
      }
    }
  }
  throw busyError(lastError?.message);
}

export function decodeAccountData(value: { data: unknown } | null): Uint8Array | null {
  if (!value) return null;
  const data = value.data;
  if (Array.isArray(data) && typeof data[0] === "string") {
    const binary = atob(data[0]);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  }
  return null;
}

export function isDevnetBusyError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as Error & { code?: string }).code;
  return code === "devnet_busy" || code === "rpc_error" || /devnet busy|Solana RPC|rate limited/i.test(err.message);
}
