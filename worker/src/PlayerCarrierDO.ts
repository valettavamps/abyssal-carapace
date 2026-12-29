import { DurableObject } from "cloudflare:workers";
import { isLocalGrantHost, type GameAction, type WorldSocialState } from "@abyssal/shared";
import { PlayerCarrierEngine } from "./engine.js";
import type { Env } from "./env.js";
import { issueWalletNonce, linkWallet, loadWalletLink, walletView } from "./wallet.js";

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

    try {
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

      return json({ error: "Not found" }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      const code = err instanceof Error ? (err as Error & { code?: string }).code : undefined;
      return json({ error: message, reason: message, code: code ?? null }, 400);
    }
  }

  override async alarm(): Promise<void> {
    const playerId = (await this.ctx.storage.get<string>("player-id")) ?? "guest";
    await this.engine.snapshot(playerId);
    await this.ctx.storage.setAlarm(Date.now() + 1000);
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
