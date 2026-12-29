import { DurableObject } from "cloudflare:workers";
import { WorldEngine } from "./engine.js";
import type { Env } from "./env.js";

export class OceanWorldDO extends DurableObject<Env> {
  private engine: WorldEngine;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.engine = new WorldEngine({
      get: <T>(key: string) => this.ctx.storage.get<T>(key),
      put: async <T>(key: string, value: T) => {
        await this.ctx.storage.put(key, value);
      },
    });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (request.method === "GET" && url.pathname.endsWith("/state")) {
        return json(await this.engine.snapshot());
      }
      if (request.method === "GET" && url.pathname.endsWith("/world")) {
        return json(await this.engine.load());
      }
      if (request.method === "POST" && url.pathname.endsWith("/world")) {
        const world = await request.json();
        await this.engine.save(world as Awaited<ReturnType<WorldEngine["load"]>>);
        return json(await this.engine.snapshot());
      }
      if (request.method === "GET" && url.pathname.endsWith("/fixture")) {
        return json(this.engine.fixture());
      }
      if (request.method === "GET" && url.pathname.endsWith("/fixture-ac4")) {
        return json(this.engine.fixtureAc4());
      }
      if (request.method === "GET" && url.pathname.endsWith("/fixture-ac5")) {
        return json(this.engine.fixtureAc5());
      }
      if (request.method === "GET" && url.pathname.endsWith("/fixture-ac6")) {
        return json(this.engine.fixtureAc6());
      }
      if (request.method === "GET" && url.pathname.endsWith("/fixture-breeding")) {
        return json(this.engine.fixtureBreedingDepth());
      }
      if (request.method === "POST" && url.pathname.endsWith("/clock")) {
        const body = (await request.json()) as { now?: number | null };
        return json(await this.engine.setClock(body.now ?? null));
      }
      if (request.method === "GET" && url.pathname.endsWith("/ac7-config")) {
        return json((await this.ctx.storage.get("ac7-runtime-config")) ?? {});
      }
      if (request.method === "POST" && url.pathname.endsWith("/ac7-config")) {
        const body = (await request.json()) as Record<string, string>;
        const current = ((await this.ctx.storage.get("ac7-runtime-config")) ?? {}) as Record<string, string>;
        const next = { ...current, ...body };
        await this.ctx.storage.put("ac7-runtime-config", next);
        return json(next);
      }
      if (request.method === "POST" && url.pathname.endsWith("/paint-bay/claim-signature")) {
        const body = (await request.json()) as { signature?: string };
        const signature = body.signature ?? "";
        const used = ((await this.ctx.storage.get("paint-bay-used-signatures")) ?? []) as string[];
        if (!signature) return json({ error: "signature required" }, 400);
        if (used.includes(signature)) return json({ error: "Transaction signature already used", code: "signature_reuse" }, 400);
        used.push(signature);
        await this.ctx.storage.put("paint-bay-used-signatures", used);
        return json({ ok: true, signature });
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
