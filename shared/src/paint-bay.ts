export type PaintBayCurrency = "SOL" | "USDC";

export interface PaintBayQuote {
  requestId: string;
  playerId: string;
  mint: string;
  currency: PaintBayCurrency;
  amount: number;
  treasury: string;
  usdcMint: string | null;
  memo: string;
  expiresAt: number;
}

export interface PaintBayReceipt {
  requestId: string;
  playerId: string;
  wallet: string;
  mint: string;
  currency: PaintBayCurrency;
  feeLamports: number | null;
  feeUsdcUnits: number | null;
  treasury: string;
  signature: string;
  cluster: string;
  memo: string;
  confirmed: boolean;
  activatedSkinId: string;
  slot: string;
  loggedAt: number;
}

export interface ParsedPaymentTx {
  signature: string;
  err: unknown;
  confirmationStatus: string | null;
  feePayer: string | null;
  lamportsToTreasury: number;
  usdcToTreasury: number;
  memo: string | null;
}

export function paintBayMemo(requestId: string): string {
  return `coratide-paint-bay:${requestId}`;
}

export function verifyPaintBayPayment(
  tx: ParsedPaymentTx,
  quote: PaintBayQuote,
  linkedWallet: string,
): { ok: true } | { ok: false; reason: string; code: string } {
  if (tx.err) return { ok: false, reason: "Transaction failed on chain", code: "tx_failed" };
  const status = (tx.confirmationStatus ?? "").toLowerCase();
  if (status && status !== "confirmed" && status !== "finalized") {
    return { ok: false, reason: "Transaction is not confirmed", code: "tx_unconfirmed" };
  }
  if (!tx.feePayer || tx.feePayer !== linkedWallet) {
    return { ok: false, reason: "Fee payer must equal the linked wallet", code: "payer_mismatch" };
  }
  if (quote.currency === "SOL" && tx.lamportsToTreasury < quote.amount) {
    return { ok: false, reason: "SOL transfer amount or recipient mismatch", code: "amount_mismatch" };
  }
  if (quote.currency === "USDC" && tx.usdcToTreasury < quote.amount) {
    return { ok: false, reason: "USDC transfer amount or recipient mismatch", code: "amount_mismatch" };
  }
  if (!tx.memo || !tx.memo.includes(quote.memo)) {
    return { ok: false, reason: "Memo does not match the activation request", code: "memo_mismatch" };
  }
  return { ok: true };
}
