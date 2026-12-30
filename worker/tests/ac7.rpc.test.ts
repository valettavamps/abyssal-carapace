import { afterEach, describe, expect, it, vi } from "vitest";
import { assertDevnetOnly } from "@abyssal/shared";
import {
  clearRpcReadCache,
  DEVNET_BUSY_MESSAGE,
  DEVNET_RPC_FALLBACKS,
  rpcCandidates,
  solanaRpc,
} from "../src/solana-rpc.js";

const PRIMARY = "https://api.devnet.solana.com";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  clearRpcReadCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AC-7 devnet RPC fallback, rotation, and cache", () => {
  it("keeps every fallback on keyless public devnet URLs", () => {
    expect(DEVNET_RPC_FALLBACKS.length).toBeGreaterThanOrEqual(4);
    for (const url of DEVNET_RPC_FALLBACKS) {
      expect(() => assertDevnetOnly("devnet", url)).not.toThrow();
      expect(url.startsWith("https://")).toBe(true);
      expect(url).not.toMatch(/api[_-]?key|helius|mainnet/i);
    }
    expect(rpcCandidates(PRIMARY, "devnet", "getTokenAccountsByOwner").some((url) => url.includes("tatum.io"))).toBe(false);
    expect(rpcCandidates(PRIMARY, "local-validator")).toEqual([PRIMARY]);
  });

  it("rotates to the next endpoint after 403 and 429", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(PRIMARY)) return new Response("blocked", { status: 403 });
      if (url.includes("quiknode.pro")) return new Response("slow down", { status: 429 });
      return jsonResponse({ result: { value: [{ ok: true }] } });
    });
    const result = await solanaRpc<{ value: Array<{ ok: boolean }> }>(PRIMARY, "devnet", "getTokenAccountsByOwner", [
      "owner",
    ]);
    expect(result.value[0]?.ok).toBe(true);
    expect(calls[0]).toBe(PRIMARY);
    expect(calls.some((url) => url.includes("quiknode.pro"))).toBe(true);
    expect(calls.some((url) => url.includes("onfinality.io"))).toBe(true);
  });

  it("returns a busy error when every endpoint fails", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 503 }));
    await expect(solanaRpc(PRIMARY, "devnet", "getLatestBlockhash", [{ commitment: "confirmed" }])).rejects.toMatchObject({
      message: DEVNET_BUSY_MESSAGE,
      code: "devnet_busy",
    });
  });

  it("caches account reads for a minute and does not cache missing transactions", async () => {
    let accountCalls = 0;
    let txCalls = 0;
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { method?: string };
      if (body.method === "getAccountInfo") {
        accountCalls += 1;
        return jsonResponse({ result: { value: { lamports: 1 } } });
      }
      txCalls += 1;
      return jsonResponse({ result: null });
    });
    const first = await solanaRpc<{ value: { lamports: number } }>(PRIMARY, "devnet", "getAccountInfo", ["mint"]);
    const second = await solanaRpc<{ value: { lamports: number } }>(PRIMARY, "devnet", "getAccountInfo", ["mint"]);
    expect(first.value.lamports).toBe(1);
    expect(second.value.lamports).toBe(1);
    expect(accountCalls).toBe(1);

    const missing = await solanaRpc<null>(PRIMARY, "devnet", "getTransaction", ["sig"]);
    const retry = await solanaRpc<null>(PRIMARY, "devnet", "getTransaction", ["sig"]);
    expect(missing).toBeNull();
    expect(retry).toBeNull();
    expect(txCalls).toBe(2);
  });
});
