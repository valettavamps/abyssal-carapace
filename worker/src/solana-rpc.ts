import { assertDevnetOnly, SOLANA_CLUSTER_LOCAL } from "@abyssal/shared";

const DEVNET_RPC_FALLBACKS = ["https://solana-devnet.api.onfinality.io/public"];

function rpcCandidates(rpcUrl: string, cluster: string): string[] {
  const primary = rpcUrl.trim();
  if (cluster.trim().toLowerCase() === SOLANA_CLUSTER_LOCAL) return [primary];
  const urls = [primary];
  for (const fallback of DEVNET_RPC_FALLBACKS) {
    if (!urls.includes(fallback)) urls.push(fallback);
  }
  return urls;
}

function retryableStatus(status: number): boolean {
  return status === 403 || status === 404 || status === 429 || status === 502 || status === 503;
}

async function solanaRpcOnce<T>(rpcUrl: string, method: string, params: unknown[]): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "coratide-devnet-reader",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (retryableStatus(response.status)) {
      const detail = await response.text();
      lastError = Object.assign(new Error(`Solana RPC HTTP ${response.status}: ${detail.slice(0, 180)}`), {
        code: "rpc_error",
        status: response.status,
      });
      if (response.status === 429) {
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        continue;
      }
      throw lastError;
    }
    if (!response.ok) {
      const detail = await response.text();
      throw Object.assign(new Error(`Solana RPC HTTP ${response.status}: ${detail.slice(0, 180)}`), { code: "rpc_error" });
    }
    const body = (await response.json()) as { result?: T; error?: { message?: string } };
    if (body.error) {
      throw Object.assign(new Error(body.error.message ?? "Solana RPC error"), { code: "rpc_error" });
    }
    return body.result as T;
  }
  throw lastError ?? Object.assign(new Error("Solana RPC rate limited"), { code: "rpc_error" });
}

export async function solanaRpc<T>(rpcUrl: string, cluster: string, method: string, params: unknown[]): Promise<T> {
  assertDevnetOnly(cluster, rpcUrl);
  let lastError: Error | null = null;
  for (const candidate of rpcCandidates(rpcUrl, cluster)) {
    assertDevnetOnly(cluster, candidate);
    try {
      return await solanaRpcOnce<T>(candidate, method, params);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError ?? Object.assign(new Error("Solana RPC failed"), { code: "rpc_error" });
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
