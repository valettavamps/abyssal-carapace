import { DurableObject } from "cloudflare:workers";
import { isLocalGrantHost, type GameAction, type WorldSocialState } from "@abyssal/shared";
import { PlayerCarrierEngine } from "./engine.js";
import type { Env } from "./env.js";
import { issueWalletNonce, linkWallet, linkWalletForLocalFixture, loadWalletLink, walletView } from "./wallet.js";
import { collectionMintFor, applyRuntimeEnv, type Ac7RuntimeConfig } from "./runtime-config.js";
import { readOwnedCosmeticNfts } from "./nfts.js";
import { DEVNET_BUSY_MESSAGE, isDevnetBusyError } from "./solana-rpc.js";
import {
  createPaintBayQuote,
  fetchAndParsePayment,
  listReceipts,
  loadQuote,
  paintBayPublicConfig,
  storeReceipt,
  verifyQuotePayment,
} from "./paint-bay-server.js";
import type { PaintBayCurrency } from "@abyssal/shared";

export class PlayerCarrierDO extends DurableObject<Env> {
  private engine: PlayerCarrierEngine;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const worldStub = () => env.OCEAN_WORLD.get(env.OCEAN_WORLD.idFromName("coratide-world"));
    this.engine = new PlayerCarrierEngine(
      {
        get: <T>(key: string) => this.ctx.storage.get<T>(key),
        put: async <T>(key: string, value: T) => {
          await this.ctx.storage.put(key, value);
        },
      },
      () => Date.now(),
      {
        get: async <T>(key: string) => {
          if (key !== "world-social") return this.ctx.storage.get<T>(key);
          const res = await worldStub().fetch("https://world/world");
          return (await res.json()) as T;
        },
        put: async <T>(key: string, value: T) => {
          if (key !== "world-social") {
            await this.ctx.storage.put(key, value);
            return;
          }
          await worldStub().fetch("https://world/world", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(value as WorldSocialState),
          });
        },
      },
    );
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const playerId = url.searchParams.get("playerId") ?? "guest";
    await this.ctx.storage.put("player-id", playerId);

    try {
      if (request.headers.get("Upgrade")?.toLowerCase() === "websocket" && url.pathname.endsWith("/ws")) {
        return this.acceptSocket(playerId);
      }

      if (request.method === "GET" && url.pathname.endsWith("/state")) {
        const snapshot = await this.engine.snapshot(playerId);
        return json(snapshot);
      }

      if (request.method === "GET" && url.pathname.endsWith("/overview")) {
        return json(await this.engine.defaultOverview(playerId));
      }

      if (request.method === "GET" && url.pathname.endsWith("/breed-odds")) {
        const parentA = url.searchParams.get("parentA") ?? "";
        const parentB = url.searchParams.get("parentB") ?? "";
        return json(await this.engine.breedOdds(playerId, parentA, parentB));
      }

      if (request.method === "POST" && url.pathname.endsWith("/action")) {
        const action = (await request.json()) as GameAction;
        const snapshot = await this.engine.act(playerId, action, {
          allowCosmeticGrant: isLocalGrantHost(url.hostname),
        });
        this.broadcast(snapshot);
        return json(snapshot);
      }

      if (request.method === "GET" && url.pathname.endsWith("/wallet")) {
        const state = await loadWalletLink(this.ctx.storage);
        return json(walletView(state, this.env));
      }

      if (request.method === "POST" && url.pathname.endsWith("/wallet/nonce")) {
        const body = (await request.json()) as { pubkey?: string; origin?: string };
        const origin = body.origin || url.origin;
        return json(await issueWalletNonce(this.ctx.storage, this.env, playerId, origin, body.pubkey ?? "", Date.now()));
      }

      if (request.method === "POST" && url.pathname.endsWith("/wallet/link")) {
        const body = (await request.json()) as { pubkey?: string; message?: string; signature?: string };
        return json(await linkWallet(this.ctx.storage, this.env, playerId, body, Date.now()));
      }

      if (request.method === "POST" && url.pathname.endsWith("/wallet/fixture-link")) {
        if (!isLocalGrantHost(url.hostname)) {
          return json({ error: "Fixture wallet link is local/dev only", code: "local_only" }, 403);
        }
        const body = (await request.json()) as { pubkey?: string };
        return json(await linkWalletForLocalFixture(this.ctx.storage, this.env, body.pubkey ?? "", Date.now()));
      }

      if (request.method === "GET" && url.pathname.endsWith("/nfts")) {
        const wallet = await loadWalletLink(this.ctx.storage);
        if (!wallet.pubkey) return json({ error: "Wallet not linked", code: "wallet_unlinked" }, 400);
        const runtime = await this.runtimeConfig();
        const env = applyRuntimeEnv(this.env, runtime);
        const nfts = await readOwnedCosmeticNfts(env, wallet.pubkey, collectionMintFor(env, runtime));
        return json({ cluster: env.SOLANA_CLUSTER ?? "devnet", owner: wallet.pubkey, nfts, custody: "none" });
      }

      if (request.method === "POST" && url.pathname.endsWith("/paint-bay/quote")) {
        const wallet = await loadWalletLink(this.ctx.storage);
        if (!wallet.pubkey) return json({ error: "Wallet not linked", code: "wallet_unlinked" }, 400);
        const body = (await request.json()) as { mint?: string; currency?: PaintBayCurrency };
        const runtime = await this.runtimeConfig();
        const env = applyRuntimeEnv(this.env, runtime);
        const quote = await createPaintBayQuote(
          this.ctx.storage,
          env,
          playerId,
          body.mint ?? "",
          body.currency === "USDC" ? "USDC" : "SOL",
          Date.now(),
        );
        return json({ quote, config: paintBayPublicConfig(env) });
      }

      if (request.method === "GET" && url.pathname.endsWith("/paint-bay/receipts")) {
        return json({ receipts: await listReceipts(this.ctx.storage) });
      }

      if (request.method === "POST" && url.pathname.endsWith("/paint-bay/activate")) {
        const wallet = await loadWalletLink(this.ctx.storage);
        if (!wallet.pubkey) return json({ error: "Wallet not linked", code: "wallet_unlinked" }, 400);
        const body = (await request.json()) as { requestId?: string; signature?: string };
        const quote = await loadQuote(this.ctx.storage, body.requestId ?? "");
        if (!quote) return json({ error: "Unknown Paint-Bay request", code: "unknown_request" }, 400);
        const signature = body.signature ?? "";
        const world = this.env.OCEAN_WORLD.get(this.env.OCEAN_WORLD.idFromName("coratide-world"));
        const claimed = await world.fetch("https://world/paint-bay/claim-signature", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ signature }),
        });
        if (!claimed.ok) return json(await claimed.json(), 400);
        const runtime = await this.runtimeConfig();
        const env = applyRuntimeEnv(this.env, runtime);
        const parsed = await fetchAndParsePayment(env, signature, quote.treasury, quote.usdcMint);
        verifyQuotePayment(parsed, quote, wallet.pubkey, Date.now());
        const nfts = await readOwnedCosmeticNfts(env, wallet.pubkey, collectionMintFor(env, runtime));
        const owned = nfts.find((entry) => entry.mint === quote.mint);
        if (!owned) return json({ error: "Linked wallet does not hold this cosmetic NFT", code: "nft_missing" }, 400);
        if (!owned.royalty.pass) return json({ error: "Royalty metadata failed Magic Eden checks", code: "royalty_failed", royalty: owned.royalty }, 400);
        const snapshot = await this.engine.activatePaidSkin(playerId, owned.skin);
        const receipt = await storeReceipt(this.ctx.storage, {
          requestId: quote.requestId,
          playerId,
          wallet: wallet.pubkey,
          mint: quote.mint,
          currency: quote.currency,
          feeLamports: quote.currency === "SOL" ? quote.amount : null,
          feeUsdcUnits: quote.currency === "USDC" ? quote.amount : null,
          treasury: quote.treasury,
          signature,
          cluster: env.SOLANA_CLUSTER ?? "devnet",
          memo: quote.memo,
          confirmed: true,
          activatedSkinId: owned.skin.skinId,
          slot: owned.skin.slot,
          loggedAt: Date.now(),
        });
        return json({ receipt, snapshot, royalty: owned.royalty });
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      if (isDevnetBusyError(err)) {
        return json({ error: DEVNET_BUSY_MESSAGE, reason: DEVNET_BUSY_MESSAGE, code: "devnet_busy" }, 503);
      }
      const message = err instanceof Error ? err.message : "Unknown error";
      const code = err instanceof Error ? (err as Error & { code?: string }).code : undefined;
      return json({ error: message, reason: message, code: code ?? null }, 400);
    }
  }

  private async runtimeConfig(): Promise<Ac7RuntimeConfig> {
    const world = this.env.OCEAN_WORLD.get(this.env.OCEAN_WORLD.idFromName("coratide-world"));
    const res = await world.fetch("https://world/ac7-config");
    return ((await res.json()) as Ac7RuntimeConfig) ?? {};
  }

  override async alarm(): Promise<void> {
    const playerId = (await this.ctx.storage.get<string>("player-id")) ?? "guest";
    const snapshot = await this.engine.snapshot(playerId);
    this.broadcast(snapshot);
    if (this.liveSocketCount() === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message === "string" && message === "ping") {
      ws.send("pong");
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // already closed
    }
    await this.stopAlarmIfIdle(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.stopAlarmIfIdle(ws);
  }

  private async acceptSocket(playerId: string): Promise<Response> {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId });
    const snapshot = await this.engine.snapshot(playerId);
    server.send(JSON.stringify({ type: "snapshot", snapshot }));
    await this.ensureAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  private liveSocketCount(except?: WebSocket): number {
    return this.ctx.getWebSockets().filter((socket) => socket !== except).length;
  }

  private async ensureAlarm(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) == null) {
      await this.ctx.storage.setAlarm(Date.now() + 1000);
    }
  }

  private async stopAlarmIfIdle(closing?: WebSocket): Promise<void> {
    if (this.liveSocketCount(closing) > 0) return;
    await this.ctx.storage.deleteAlarm();
  }

  private broadcast(snapshot: unknown): void {
    const payload = JSON.stringify({ type: "snapshot", snapshot });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(payload);
      } catch {
        // drop a stale socket; the client reconnects with backoff
      }
    }
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
