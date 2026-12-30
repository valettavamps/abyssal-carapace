import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

describe("AC-8 carrier websocket", () => {
  it("upgrades, sends the current snapshot, and rejects a missing upgrade", async () => {
    const playerId = "guest-ac8-ws";
    const denied = await SELF.fetch(`https://coratide.test/api/player/${playerId}/ws`);
    expect(denied.status).toBe(426);

    const res = await SELF.fetch(`https://coratide.test/api/player/${playerId}/ws`, {
      headers: { Upgrade: "websocket" },
    });
    expect(res.status).toBe(101);
    const socket = res.webSocket;
    expect(socket).toBeTruthy();
    socket!.accept();
    const message = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("websocket snapshot timeout")), 4000);
      socket!.addEventListener("message", (event) => {
        clearTimeout(timer);
        resolve(String(event.data));
      });
    });
    const body = JSON.parse(message) as { type: string; snapshot: { playerId: string; drones: unknown } };
    expect(body.type).toBe("snapshot");
    expect(body.snapshot.playerId).toBe(playerId);
    expect(body.snapshot.drones).toBeTruthy();
    socket!.close();
  });
});
