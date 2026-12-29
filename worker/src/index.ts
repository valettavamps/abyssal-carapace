import { PlayerCarrierDO } from "./PlayerCarrierDO.js";
import { OceanWorldDO } from "./OceanWorldDO.js";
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
      return withCors(json({ ok: true, service: "coratide", gate: 2, title: "Coratide" }));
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

    const playerMatch = url.pathname.match(/^\/api\/player\/([^/]+)(?:\/(state|action))?$/);
    if (playerMatch) {
      const playerId = decodeURIComponent(playerMatch[1] ?? "");
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(playerId)) {
        return withCors(json({ error: "Invalid player id" }, 400));
      }
      const id = env.PLAYER_CARRIER.idFromName(playerId);
      const stub = env.PLAYER_CARRIER.get(id);
      const dest = new URL(request.url);
      dest.searchParams.set("playerId", playerId);
      if (url.pathname.endsWith("/action") || request.method === "POST") {
        dest.pathname = "/action";
      } else {
        dest.pathname = "/state";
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
