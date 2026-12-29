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
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    if (url.pathname === "/api/health") {
      return withCors(json({ ok: true, service: "coratide", gate: 3, title: "Coratide", walletRequired: false }));
    }

    const world = () => env.OCEAN_WORLD.get(env.OCEAN_WORLD.idFromName("coratide-world"));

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
  },
};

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
