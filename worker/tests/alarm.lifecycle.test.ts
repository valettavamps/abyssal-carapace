import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env.js";
import type { PlayerCarrierDO } from "../src/PlayerCarrierDO.js";

function bindings(): Env {
  return env as unknown as Env;
}

function carrierStub(playerId: string): DurableObjectStub<PlayerCarrierDO> {
  const ns = bindings().PLAYER_CARRIER;
  return ns.get(ns.idFromName(playerId)) as DurableObjectStub<PlayerCarrierDO>;
}

async function readAlarm(playerId: string): Promise<number | null> {
  return runInDurableObject(carrierStub(playerId), async (_instance: PlayerCarrierDO, state) => {
    return state.storage.getAlarm();
  });
}

async function waitForAlarm(playerId: string, present: boolean, timeoutMs = 3000): Promise<number | null> {
  const started = Date.now();
  let alarm = await readAlarm(playerId);
  while ((present ? alarm == null : alarm != null) && Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    alarm = await readAlarm(playerId);
  }
  return alarm;
}

async function openSocket(playerId: string): Promise<WebSocket> {
  const res = await SELF.fetch(`https://coratide.test/api/player/${playerId}/ws`, {
    headers: { Upgrade: "websocket" },
  });
  expect(res.status).toBe(101);
  const socket = res.webSocket;
  expect(socket).toBeTruthy();
  socket!.accept();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("websocket snapshot timeout")), 4000);
    socket!.addEventListener("message", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  return socket!;
}

async function closeSocket(socket: WebSocket): Promise<void> {
  if (socket.readyState === WebSocket.CLOSED) return;
  await new Promise<void>((resolve) => {
    socket.addEventListener("close", () => resolve(), { once: true });
    socket.close(1000, "test-close");
  });
}

describe("PlayerCarrierDO alarm lifecycle", () => {
  it("starts an alarm on websocket connect and keeps it while a socket is live", async () => {
    const playerId = "guest-alarm-live";
    const socket = await openSocket(playerId);
    const alarm = await waitForAlarm(playerId, true);
    expect(alarm).toEqual(expect.any(Number));

    const ran = await runDurableObjectAlarm(carrierStub(playerId));
    expect(ran).toBe(true);
    expect(await readAlarm(playerId)).toEqual(expect.any(Number));

    await closeSocket(socket);
  });

  it("stops the alarm after the last disconnect", async () => {
    const playerId = "guest-alarm-stop";
    const socket = await openSocket(playerId);
    expect(await waitForAlarm(playerId, true)).toEqual(expect.any(Number));

    await closeSocket(socket);
    expect(await waitForAlarm(playerId, false)).toBeNull();
    expect(await runDurableObjectAlarm(carrierStub(playerId))).toBe(false);
  });

  it("keeps the alarm until the last of several sockets disconnects", async () => {
    const playerId = "guest-alarm-multi";
    const first = await openSocket(playerId);
    const second = await openSocket(playerId);
    expect(await waitForAlarm(playerId, true)).toEqual(expect.any(Number));

    await closeSocket(first);
    expect(await waitForAlarm(playerId, true)).toEqual(expect.any(Number));

    await closeSocket(second);
    expect(await waitForAlarm(playerId, false)).toBeNull();
  });

  it("restarts the alarm on reconnect without stacking a second alarm", async () => {
    const playerId = "guest-alarm-reconnect";
    const first = await openSocket(playerId);
    const originalAlarm = await waitForAlarm(playerId, true);
    expect(originalAlarm).toEqual(expect.any(Number));

    const overlapping = await openSocket(playerId);
    expect(await readAlarm(playerId)).toBe(originalAlarm);

    await closeSocket(first);
    await closeSocket(overlapping);
    expect(await waitForAlarm(playerId, false)).toBeNull();

    const reconnected = await openSocket(playerId);
    const restarted = await waitForAlarm(playerId, true);
    expect(restarted).toEqual(expect.any(Number));
    expect(restarted).not.toBe(originalAlarm);

    const again = await openSocket(playerId);
    expect(await readAlarm(playerId)).toBe(restarted);

    await closeSocket(reconnected);
    await closeSocket(again);
    expect(await waitForAlarm(playerId, false)).toBeNull();
  });

  it("does not reschedule a leftover alarm when no sockets remain", async () => {
    const playerId = "guest-alarm-leftover";
    const socket = await openSocket(playerId);
    await closeSocket(socket);
    expect(await waitForAlarm(playerId, false)).toBeNull();

    await runInDurableObject(carrierStub(playerId), async (_instance, state) => {
      await state.storage.setAlarm(Date.now() + 60_000);
    });
    expect(await runDurableObjectAlarm(carrierStub(playerId))).toBe(true);
    expect(await readAlarm(playerId)).toBeNull();
  });
});
