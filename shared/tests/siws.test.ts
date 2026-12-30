import { describe, expect, it } from "vitest";
import {
  assertDevnetOnly,
  assertSiwsChallenge,
  buildSiwsMessage,
  consumeNonce,
  decodeBase58,
  defaultSiwsStatement,
  encodeBase58,
  isSolanaPubkey,
  issueNonce,
  parseSiwsMessage,
} from "../src/index.js";

describe("base58 and SIWS", () => {
  it("round-trips a 32-byte pubkey", () => {
    const bytes = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
    const encoded = encodeBase58(bytes);
    expect(isSolanaPubkey(encoded)).toBe(true);
    expect([...decodeBase58(encoded)]).toEqual([...bytes]);
  });

  it("builds and parses a Sign-In with Solana message", () => {
    const message = buildSiwsMessage({
      domain: "127.0.0.1:8787",
      uri: "http://127.0.0.1:8787",
      pubkey: "6Am6191pMpDF3VqsXCrtg2bLBdmeeGfWFs1wXEZH3stU",
      nonce: "abc123",
      issuedAt: "2026-12-29T00:00:00.000Z",
      expirationTime: "2026-12-29T00:05:00.000Z",
      chainId: "solana:devnet",
      statement: defaultSiwsStatement(),
    });
    const parsed = parseSiwsMessage(message);
    expect(parsed?.nonce).toBe("abc123");
    expect(parsed?.pubkey).toBe("6Am6191pMpDF3VqsXCrtg2bLBdmeeGfWFs1wXEZH3stU");
    expect(parsed?.chainId).toBe("solana:devnet");
  });

  it("rejects expired and replayed nonces", () => {
    const issued = issueNonce("guest-1", 1_000, 5_000);
    expect(() => consumeNonce(issued, issued.nonce, 7_000)).toThrow(/expired/);
    const used = consumeNonce(issued, issued.nonce, 1_500);
    expect(used.used).toBe(true);
    expect(() => consumeNonce(used, issued.nonce, 1_600)).toThrow(/already used/);
  });

  it("rejects a SIWS message after expiration", () => {
    const challenge = parseSiwsMessage(
      buildSiwsMessage({
        domain: "localhost",
        uri: "http://localhost",
        pubkey: "6Am6191pMpDF3VqsXCrtg2bLBdmeeGfWFs1wXEZH3stU",
        nonce: "n1",
        issuedAt: "2026-01-01T00:00:00.000Z",
        expirationTime: "2026-01-01T00:05:00.000Z",
        chainId: "solana:devnet",
        statement: defaultSiwsStatement(),
      }),
    )!;
    expect(() =>
      assertSiwsChallenge(challenge, {
        nonce: "n1",
        pubkey: challenge.pubkey,
        now: Date.parse("2026-01-01T00:06:00.000Z"),
      }),
    ).toThrow(/expired/);
  });

  it("forbids mainnet cluster and RPC URLs", () => {
    expect(() => assertDevnetOnly("mainnet-beta", "https://api.devnet.solana.com")).toThrow(/devnet-only/);
    expect(() => assertDevnetOnly("devnet", "https://api.mainnet-beta.solana.com")).toThrow(/Mainnet RPC/);
    expect(() => assertDevnetOnly("devnet", "https://api.devnet.solana.com")).not.toThrow();
    expect(() => assertDevnetOnly("devnet", "https://docs-demo.solana-devnet.quiknode.pro")).not.toThrow();
    expect(() => assertDevnetOnly("devnet", "https://solana-devnet.api.onfinality.io/public")).not.toThrow();
    expect(() => assertDevnetOnly("devnet", "https://solana-devnet.gateway.tatum.io")).not.toThrow();
  });
});
