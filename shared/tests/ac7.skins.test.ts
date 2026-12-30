import { describe, expect, it } from "vitest";
import {
  checkMagicEdenRoyalties,
  encodeMetadataAccount,
  mapMetadataToSkin,
  parseMetadataAccount,
  paintBayMemo,
  verifyPaintBayPayment,
} from "../src/index.js";

const MINT = "6Am6191pMpDF3VqsXCrtg2bLBdmeeGfWFs1wXEZH3stU";
const CREATOR = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const COLLECTION = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const RULE = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

function sample(overrides: Partial<Parameters<typeof encodeMetadataAccount>[0]> = {}) {
  return encodeMetadataAccount({
    updateAuthority: CREATOR,
    mint: MINT,
    name: "Coratide Abyss Ember",
    symbol: "CORASKIN",
    uri: "https://example.invalid/skin.json",
    sellerFeeBasisPoints: 500,
    creators: [{ address: CREATOR, verified: true, share: 100 }],
    collection: { verified: true, key: COLLECTION },
    tokenStandard: 4,
    ruleSet: RULE,
    ...overrides,
  });
}

describe("AC-7 NFT metadata, royalty, and paint-bay verification", () => {
  it("maps catalog cosmetics onto bay, drone, cargo, and station slots", () => {
    const cases = [
      { name: "Coratide Reef Jade Drone Bay", slot: "drone_bay", skinId: "reef-jade" },
      { name: "Coratide Violet Pulse Drone", slot: "drone", skinId: "violet-pulse" },
      { name: "Coratide Amber Hold Cargo", slot: "cargo_pod", skinId: "amber-hold" },
      { name: "Coratide Trench Lantern Station", slot: "station", skinId: "trench-lantern" },
    ] as const;
    for (const entry of cases) {
      const parsed = parseMetadataAccount(MINT, sample({ name: entry.name }));
      const skin = mapMetadataToSkin(parsed, {
        attributes: [
          { trait_type: "slot", value: entry.slot },
          { trait_type: "skinId", value: entry.skinId },
        ],
      });
      expect(skin.slot).toBe(entry.slot);
      expect(skin.skinId).toBe(entry.skinId);
    }
  });

  it("parses Metaplex metadata and maps it onto an AC-6 carapace slot", () => {
    const parsed = parseMetadataAccount(MINT, sample());
    expect(parsed.symbol).toBe("CORASKIN");
    expect(parsed.sellerFeeBasisPoints).toBe(500);
    expect(parsed.collection?.verified).toBe(true);
    expect(parsed.ruleSet).toBe(RULE);
    const skin = mapMetadataToSkin(parsed, {
      attributes: [
        { trait_type: "slot", value: "carapace" },
        { trait_type: "skinId", value: "abyss-ember" },
      ],
    });
    expect(skin).toEqual({ skinId: "abyss-ember", slot: "carapace", color: "#ff6a3d", patternId: "ember-scale" });
  });

  it("passes Magic Eden royalty checks for a verified pNFT collection member", () => {
    const parsed = parseMetadataAccount(MINT, sample());
    const result = checkMagicEdenRoyalties(parsed, COLLECTION);
    expect(result.pass).toBe(true);
    expect(result.verifiedCreator).toBe(true);
  });

  it("fails royalty checks when the fee, creator, or collection is missing", () => {
    const parsed = parseMetadataAccount(
      MINT,
      sample({
        sellerFeeBasisPoints: 0,
        creators: [{ address: CREATOR, verified: false, share: 100 }],
        collection: { verified: false, key: COLLECTION },
        ruleSet: null,
      }),
    );
    const result = checkMagicEdenRoyalties(parsed, COLLECTION);
    expect(result.pass).toBe(false);
    expect(result.failures.length).toBeGreaterThan(2);
  });

  it("accepts a confirmed SOL paint-bay payment and rejects reuse inputs", () => {
    const quote = {
      requestId: "req1",
      playerId: "guest",
      mint: MINT,
      currency: "SOL" as const,
      amount: 1_000_000,
      treasury: MINT,
      usdcMint: null,
      memo: paintBayMemo("req1"),
      expiresAt: Date.now() + 60_000,
    };
    const ok = verifyPaintBayPayment(
      {
        signature: "sig",
        err: null,
        confirmationStatus: "confirmed",
        feePayer: CREATOR,
        lamportsToTreasury: 1_000_000,
        usdcToTreasury: 0,
        memo: quote.memo,
      },
      quote,
      CREATOR,
    );
    expect(ok.ok).toBe(true);
    const bad = verifyPaintBayPayment(
      {
        signature: "sig",
        err: null,
        confirmationStatus: "confirmed",
        feePayer: CREATOR,
        lamportsToTreasury: 1,
        usdcToTreasury: 0,
        memo: quote.memo,
      },
      quote,
      CREATOR,
    );
    expect(bad.ok).toBe(false);
  });

  it("accepts a confirmed USDC paint-bay payment when the treasury received the quoted units", () => {
    const quote = {
      requestId: "req-usdc",
      playerId: "guest",
      mint: MINT,
      currency: "USDC" as const,
      amount: 10_000,
      treasury: MINT,
      usdcMint: CREATOR,
      memo: paintBayMemo("req-usdc"),
      expiresAt: Date.now() + 60_000,
    };
    const ok = verifyPaintBayPayment(
      {
        signature: "sig-usdc",
        err: null,
        confirmationStatus: "confirmed",
        feePayer: CREATOR,
        lamportsToTreasury: 0,
        usdcToTreasury: 10_000,
        memo: quote.memo,
      },
      quote,
      CREATOR,
    );
    expect(ok.ok).toBe(true);
  });
});
