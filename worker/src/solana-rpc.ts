import { assertDevnetOnly } from "@abyssal/shared";

export async function solanaRpc<T>(rpcUrl: string, cluster: string, method: string, params: unknown[]): Promise<T> {
  assertDevnetOnly(cluster, rpcUrl);
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!response.ok) {
    throw Object.assign(new Error(`Solana RPC HTTP ${response.status}`), { code: "rpc_error" });
  }
  const body = (await response.json()) as { result?: T; error?: { message?: string } };
  if (body.error) {
    throw Object.assign(new Error(body.error.message ?? "Solana RPC error"), { code: "rpc_error" });
  }
  return body.result as T;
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
