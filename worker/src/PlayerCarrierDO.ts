import { DurableObject } from "cloudflare:workers";
import type { GameAction } from "@abyssal/shared";
import { PlayerCarrierEngine } from "./engine.js";
import type { Env } from "./env.js";

export class PlayerCarrierDO extends DurableObject<Env> {
  private engine: PlayerCarrierEngine;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.engine = new PlayerCarrierEngine({
      get: <T>(key: string) => this.ctx.storage.get<T>(key),
      put: async <T>(key: string, value: T) => {
        await this.ctx.storage.put(key, value);
      },
    });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const playerId = url.searchParams.get("playerId") ?? "guest";

    try {
      if (request.method === "GET" && url.pathname.endsWith("/state")) {
        const snapshot = await this.engine.snapshot(playerId);
        return json(snapshot);
      }

      if (request.method === "POST" && url.pathname.endsWith("/action")) {
        const action = (await request.json()) as GameAction;
        const snapshot = await this.engine.act(playerId, action);
        return json(snapshot);
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return json({ error: message }, 400);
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
