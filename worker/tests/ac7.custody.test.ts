import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { auditRuntimeRecords } from "../src/custody.js";

describe("AC-7 custody audit", () => {
  it("reports zero stored private keys and no NFT custody", async () => {
    const res = await SELF.fetch("https://coratide.test/api/audit/custody");
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.ok).toBe(true);
    expect(body.pass).toBe(true);
    expect(body.storedPrivateKeys).toBe(0);
    expect(body.custodiedNfts).toBe(0);
    expect(body.serverHoldsPrivateKeys).toBe(false);
    expect(body.nftCustody).toBe("none");
  });

  it("fails if a secret-key-shaped value appears in runtime records", () => {
    const fakeSecret = "1".repeat(88);
    const result = auditRuntimeRecords({ leak: fakeSecret });
    expect(result.pass).toBe(false);
  });
});
