import { PlayerCarrierDO } from "./PlayerCarrierDO.js";
import { OceanWorldDO } from "./OceanWorldDO.js";
import { isLocalGrantHost } from "@abyssal/shared";
import type { Env } from "./env.js";

export { PlayerCarrierDO, OceanWorldDO };

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type",
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch (err) {
      return withCors(workerError(err));
    }
  },
};

async function handleRequest(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    if (url.pathname === "/api/health") {
      return withCors(json({ ok: true, service: "coratide", gate: 3, title: "Coratide", walletRequired: false }));
    }

    if (url.pathname === "/api/audit/custody") {
      const { auditRuntimeRecords } = await import("./custody.js");
      const runtime = auditRuntimeRecords({
        cluster: env.SOLANA_CLUSTER ?? "devnet",
        treasury: env.PAINT_BAY_TREASURY ?? "",
        collectionMint: env.CORATIDE_COLLECTION_MINT ?? "",
      });
      return withCors(
        json({
          ...runtime,
          serverHoldsPrivateKeys: false,
          serverSignsForUsers: false,
          nftCustody: "none",
        }),
      );
    }

    const world = () => env.OCEAN_WORLD.get(env.OCEAN_WORLD.idFromName("coratide-world"));

    if (url.pathname === "/api/solana/blockhash") {
      const runtimeRes = await world().fetch("https://world/ac7-config");
      const runtime = (await runtimeRes.json()) as { rpcUrl?: string; cluster?: string };
      const { solanaRpc } = await import("./solana-rpc.js");
      const result = await solanaRpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>(
        runtime.rpcUrl ?? env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
        runtime.cluster ?? env.SOLANA_CLUSTER ?? "devnet",
        "getLatestBlockhash",
        [{ commitment: "confirmed" }],
      );
      return withCors(json(result.value));
    }

    if (url.pathname === "/api/solana/send") {
      if (request.method !== "POST") return withCors(json({ error: "POST required" }, 405));
      const runtimeRes = await world().fetch("https://world/ac7-config");
      const runtime = (await runtimeRes.json()) as { rpcUrl?: string; cluster?: string };
      const body = (await request.json()) as { transaction?: string };
      const { solanaRpc } = await import("./solana-rpc.js");
      const signature = await solanaRpc<string>(
        runtime.rpcUrl ?? env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
        runtime.cluster ?? env.SOLANA_CLUSTER ?? "devnet",
        "sendTransaction",
        [body.transaction, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" }],
      );
      return withCors(json({ signature }));
    }

    if (url.pathname === "/api/solana/config") {
      const runtimeRes = await world().fetch("https://world/ac7-config");
      const runtime = (await runtimeRes.json()) as { rpcUrl?: string; cluster?: string; collectionMint?: string; usdcMint?: string };
      return withCors(
        json({
          cluster: runtime.cluster ?? env.SOLANA_CLUSTER ?? "devnet",
          rpcUrl: runtime.rpcUrl ?? env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
          treasury: env.PAINT_BAY_TREASURY,
          feeLamports: Number(env.PAINT_BAY_FEE_LAMPORTS ?? 1_000_000),
          feeUsdcUnits: Number(env.PAINT_BAY_FEE_USDC_UNITS ?? 10_000),
          usdcMint: runtime.usdcMint ?? env.USDC_MINT_DEVNET,
          collectionMint: runtime.collectionMint ?? env.CORATIDE_COLLECTION_MINT ?? null,
          custody: "none",
          walletRequired: false,
        }),
      );
    }

    if (url.pathname === "/api/fixtures/link-wallet") {
      if (!isLocalGrantHost(url.hostname)) {
        return withCors(json({ error: "Fixture wallet link is local/dev only" }, 403));
      }
      if (request.method !== "POST") return withCors(json({ error: "POST required" }, 405));
      const body = (await request.json()) as { playerId?: string; pubkey?: string };
      const playerId = body.playerId ?? "";
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(playerId)) {
        return withCors(json({ error: "Invalid player id" }, 400));
      }
      const stub = env.PLAYER_CARRIER.get(env.PLAYER_CARRIER.idFromName(playerId));
      const dest = new URL(request.url);
      dest.searchParams.set("playerId", playerId);
      dest.pathname = "/wallet/fixture-link";
      return withCors(
        await stub.fetch(
          new Request(dest.toString(), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ pubkey: body.pubkey ?? "" }),
          }),
        ),
      );
    }

    if (url.pathname === "/api/fixtures/ac7-runtime") {
      if (!isLocalGrantHost(url.hostname)) {
        return withCors(json({ error: "Runtime Solana config is local/dev only" }, 403));
      }
      if (request.method !== "POST") return withCors(json({ error: "POST required" }, 405));
      const dest = new URL(request.url);
      dest.pathname = "/ac7-config";
      return withCors(await world().fetch(new Request(dest.toString(), request)));
    }

    if (url.pathname === "/api/world/map" || url.pathname === "/api/world/state") {
      const dest = new URL(request.url);
      dest.pathname = "/state";
      return withCors(await world().fetch(new Request(dest.toString(), request)));
    }

    if (url.pathname === "/api/fixtures/ac3-traversal") {
      const dest = new URL(request.url);
      dest.pathname = "/fixture";
      return withCors(await world().fetch(new Request(dest.toString(), request)));
    }

    if (url.pathname === "/api/fixtures/ac4-combat") {
      const dest = new URL(request.url);
      dest.pathname = "/fixture-ac4";
      return withCors(await world().fetch(new Request(dest.toString(), request)));
    }

    if (url.pathname === "/api/fixtures/ac5-guild-outpost") {
      const dest = new URL(request.url);
      dest.pathname = "/fixture-ac5";
      return withCors(await world().fetch(new Request(dest.toString(), request)));
    }

    if (url.pathname === "/api/fixtures/ac6-zero-p2w") {
      const dest = new URL(request.url);
      dest.pathname = "/fixture-ac6";
      return withCors(await world().fetch(new Request(dest.toString(), request)));
    }

    if (url.pathname === "/api/fixtures/breeding-depth") {
      const dest = new URL(request.url);
      dest.pathname = "/fixture-breeding";
      return withCors(await world().fetch(new Request(dest.toString(), request)));
    }

    if (url.pathname === "/api/fixtures/grant-skin") {
      if (!isLocalGrantHost(url.hostname)) {
        return withCors(json({ error: "Cosmetic grants are local/dev only" }, 403));
      }
      if (request.method !== "POST") {
        return withCors(json({ error: "POST required" }, 405));
      }
      const body = (await request.json()) as { playerId?: string; skin?: unknown; skins?: unknown[] };
      const playerId = body.playerId ?? "";
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(playerId)) {
        return withCors(json({ error: "Invalid player id" }, 400));
      }
      const stub = env.PLAYER_CARRIER.get(env.PLAYER_CARRIER.idFromName(playerId));
      const skins = Array.isArray(body.skins) ? body.skins : body.skin != null ? [body.skin] : [];
      let last: unknown = null;
      for (const skin of skins) {
        const dest = new URL(request.url);
        dest.pathname = "/action";
        dest.searchParams.set("playerId", playerId);
        const response = await stub.fetch(
          new Request(dest.toString(), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ type: "grantSkin", skin }),
          }),
        );
        last = await response.json();
        if (!response.ok) return withCors(json(last, response.status));
      }
      return withCors(json(last ?? { error: "skin required" }, last ? 200 : 400));
    }

    if (url.pathname === "/api/fixtures/clock") {
      const dest = new URL(request.url);
      dest.pathname = "/clock";
      return withCors(await world().fetch(new Request(dest.toString(), request)));
    }

    const overviewMatch = url.pathname.match(/^\/api\/player\/([^/]+)\/overview$/);
    if (overviewMatch) {
      const playerId = decodeURIComponent(overviewMatch[1] ?? "");
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(playerId)) {
        return withCors(json({ error: "Invalid player id" }, 400));
      }
      const stub = env.PLAYER_CARRIER.get(env.PLAYER_CARRIER.idFromName(playerId));
      const dest = new URL(request.url);
      dest.searchParams.set("playerId", playerId);
      dest.pathname = "/overview";
      return withCors(await stub.fetch(new Request(dest.toString(), request)));
    }

    const nftMatch = url.pathname.match(/^\/api\/player\/([^/]+)\/(nfts|paint-bay\/(?:quote|activate|receipts))$/);
    if (nftMatch) {
      const playerId = decodeURIComponent(nftMatch[1] ?? "");
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(playerId)) {
        return withCors(json({ error: "Invalid player id" }, 400));
      }
      const stub = env.PLAYER_CARRIER.get(env.PLAYER_CARRIER.idFromName(playerId));
      const dest = new URL(request.url);
      dest.searchParams.set("playerId", playerId);
      dest.pathname = `/${nftMatch[2]}`;
      return withCors(await stub.fetch(new Request(dest.toString(), request)));
    }

    const walletMatch = url.pathname.match(/^\/api\/player\/([^/]+)\/wallet(?:\/(nonce|link))?$/);
    if (walletMatch) {
      const playerId = decodeURIComponent(walletMatch[1] ?? "");
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(playerId)) {
        return withCors(json({ error: "Invalid player id" }, 400));
      }
      const stub = env.PLAYER_CARRIER.get(env.PLAYER_CARRIER.idFromName(playerId));
      const dest = new URL(request.url);
      dest.searchParams.set("playerId", playerId);
      dest.pathname = walletMatch[2] ? `/wallet/${walletMatch[2]}` : "/wallet";
      return withCors(await stub.fetch(new Request(dest.toString(), request)));
    }

    const wsMatch = url.pathname.match(/^\/api\/player\/([^/]+)\/ws$/);
    if (wsMatch) {
      const playerId = decodeURIComponent(wsMatch[1] ?? "");
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(playerId)) {
        return withCors(json({ error: "Invalid player id" }, 400));
      }
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return withCors(json({ error: "Expected websocket upgrade" }, 426));
      }
      const stub = env.PLAYER_CARRIER.get(env.PLAYER_CARRIER.idFromName(playerId));
      const dest = new URL(request.url);
      dest.searchParams.set("playerId", playerId);
      dest.pathname = "/ws";
      return stub.fetch(new Request(dest.toString(), request));
    }

    const playerMatch = url.pathname.match(/^\/api\/player\/([^/]+)(?:\/(state|action|breed-odds))?$/);
    if (playerMatch) {
      const playerId = decodeURIComponent(playerMatch[1] ?? "");
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(playerId)) {
        return withCors(json({ error: "Invalid player id" }, 400));
      }
      const id = env.PLAYER_CARRIER.idFromName(playerId);
      const stub = env.PLAYER_CARRIER.get(id);
      const dest = new URL(request.url);
      dest.searchParams.set("playerId", playerId);
      if (url.pathname.endsWith("/breed-odds")) {
        dest.pathname = "/breed-odds";
      } else if (url.pathname.endsWith("/action") || request.method === "POST") {
        dest.pathname = "/action";
      } else {
        dest.pathname = "/state";
      }
      if (request.method === "POST") {
        const clone = request.clone();
        try {
          const action = (await clone.json()) as { type?: string };
          if ((action.type === "grantSkin" || action.type === "unequipSkin") && !isLocalGrantHost(url.hostname)) {
            return withCors(json({ error: "Cosmetic grants are local/dev only", code: "local_grant_only" }, 403));
          }
        } catch {
          // engine validates malformed packets
        }
      }
      const forwarded = new Request(dest.toString(), request);
      const response = await stub.fetch(forwarded);
      return withCors(response);
    }

    if (url.pathname.startsWith("/api/")) {
      return withCors(json({ error: "Not found" }, 404));
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Coratide worker", { status: 200 });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS },
  });
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, headers });
}

function workerError(err: unknown): Response {
  const message = err instanceof Error ? err.message : "Unknown error";
  const code = err instanceof Error ? (err as Error & { code?: string }).code : undefined;
  if (code === "devnet_busy" || code === "rpc_error" || /devnet busy|Solana RPC/i.test(message)) {
    return json({ error: "devnet busy, try again", code: "devnet_busy" }, 503);
  }
  return json({ error: message, code: code ?? null }, 400);
}
