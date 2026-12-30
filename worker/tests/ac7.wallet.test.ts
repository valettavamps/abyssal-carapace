import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { encodeBase58 } from "@abyssal/shared";

async function api(path: string, init?: RequestInit) {
  const res = await SELF.fetch(`https://coratide.test${path}`, init);
  const body = (await res.json()) as Record<string, any>;
  return { res, body };
}

async function throwawayWallet() {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  return { pair, pubkey: encodeBase58(raw) };
}

async function signMessage(pair: CryptoKeyPair, message: string): Promise<string> {
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, pair.privateKey, new TextEncoder().encode(message)));
  let binary = "";
  for (const byte of signature) binary += String.fromCharCode(byte);
  return btoa(binary);
}

describe("AC-7 wallet link", () => {
  it("keeps guest state wallet-free and links a pubkey after SIWS verification", async () => {
    const playerId = "guest-ac7-link";
    const state = await api(`/api/player/${playerId}/state`);
    expect(state.res.ok).toBe(true);
    expect("wallet" in state.body).toBe(false);

    const unlinked = await api(`/api/player/${playerId}/wallet`);
    expect(unlinked.body.linked).toBe(false);
    expect(unlinked.body.custody).toBe("none");

    const wallet = await throwawayWallet();
    const nonce = await api(`/api/player/${playerId}/wallet/nonce`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pubkey: wallet.pubkey, origin: "https://coratide.test" }),
    });
    expect(nonce.res.ok).toBe(true);
    expect(nonce.body.message).toContain(wallet.pubkey);
    expect(nonce.body.message).toContain("solana:devnet");

    const signature = await signMessage(wallet.pair, nonce.body.message);
    const linked = await api(`/api/player/${playerId}/wallet/link`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pubkey: wallet.pubkey, message: nonce.body.message, signature }),
    });
    expect(linked.res.ok).toBe(true);
    expect(linked.body.linked).toBe(true);
    expect(linked.body.pubkey).toBe(wallet.pubkey);

    const replay = await api(`/api/player/${playerId}/wallet/link`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pubkey: wallet.pubkey, message: nonce.body.message, signature }),
    });
    expect(replay.res.status).toBe(400);
    expect(replay.body.code).toBe("nonce_replay");
  });

  it("rejects a forged signature and leaves the guest unlinked", async () => {
    const playerId = "guest-ac7-forge";
    const wallet = await throwawayWallet();
    const other = await throwawayWallet();
    const nonce = await api(`/api/player/${playerId}/wallet/nonce`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pubkey: wallet.pubkey, origin: "https://coratide.test" }),
    });
    const signature = await signMessage(other.pair, nonce.body.message);
    const linked = await api(`/api/player/${playerId}/wallet/link`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pubkey: wallet.pubkey, message: nonce.body.message, signature }),
    });
    expect(linked.res.status).toBe(400);
    expect(linked.body.code).toBe("bad_signature");
    const view = await api(`/api/player/${playerId}/wallet`);
    expect(view.body.linked).toBe(false);
  });
});
