import {
  DEFAULT_PAINT_BAY_FEE_LAMPORTS,
  DEFAULT_PAINT_BAY_FEE_USDC_UNITS,
  DEFAULT_PAINT_BAY_TREASURY,
  DEVNET_USDC_MINT,
  paintBayMemo,
  verifyPaintBayPayment,
  type PaintBayCurrency,
  type PaintBayQuote,
  type PaintBayReceipt,
  type ParsedPaymentTx,
} from "@abyssal/shared";
import { solanaRpc } from "./solana-rpc.js";
import type { Env } from "./env.js";
import { walletCluster, walletRpcUrl } from "./wallet.js";

const QUOTE_KEY = "paint-bay-quotes";
const RECEIPT_KEY = "paint-bay-receipts";
const USED_SIG_KEY = "paint-bay-used-signatures";

export function paintBayPublicConfig(env: Env) {
  return {
    cluster: walletCluster(env),
    rpcUrl: walletRpcUrl(env),
    treasury: env.PAINT_BAY_TREASURY || DEFAULT_PAINT_BAY_TREASURY,
    feeLamports: Number(env.PAINT_BAY_FEE_LAMPORTS ?? DEFAULT_PAINT_BAY_FEE_LAMPORTS),
    feeUsdcUnits: Number(env.PAINT_BAY_FEE_USDC_UNITS ?? DEFAULT_PAINT_BAY_FEE_USDC_UNITS),
    usdcMint: env.USDC_MINT_DEVNET || DEVNET_USDC_MINT,
    collectionMint: env.CORATIDE_COLLECTION_MINT || null,
    custody: "none",
  };
}

export async function createPaintBayQuote(
  storage: DurableObjectStorage,
  env: Env,
  playerId: string,
  mint: string,
  currency: PaintBayCurrency,
  now: number,
): Promise<PaintBayQuote> {
  const config = paintBayPublicConfig(env);
  const requestId = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  const quote: PaintBayQuote = {
    requestId,
    playerId,
    mint,
    currency,
    amount: currency === "SOL" ? config.feeLamports : config.feeUsdcUnits,
    treasury: config.treasury,
    usdcMint: currency === "USDC" ? config.usdcMint : null,
    memo: paintBayMemo(requestId),
    expiresAt: now + 10 * 60 * 1000,
  };
  const quotes = (await storage.get<Record<string, PaintBayQuote>>(QUOTE_KEY)) ?? {};
  quotes[requestId] = quote;
  await storage.put(QUOTE_KEY, quotes);
  return quote;
}

export async function loadQuote(storage: DurableObjectStorage, requestId: string): Promise<PaintBayQuote | null> {
  const quotes = (await storage.get<Record<string, PaintBayQuote>>(QUOTE_KEY)) ?? {};
  return quotes[requestId] ?? null;
}

export async function listReceipts(storage: DurableObjectStorage): Promise<PaintBayReceipt[]> {
  return (await storage.get<PaintBayReceipt[]>(RECEIPT_KEY)) ?? [];
}

export async function assertSignatureUnused(worldStorage: DurableObjectStorage, signature: string): Promise<void> {
  const used = (await worldStorage.get<string[]>(USED_SIG_KEY)) ?? [];
  if (used.includes(signature)) {
    throw Object.assign(new Error("Transaction signature already used"), { code: "signature_reuse" });
  }
}

export async function markSignatureUsed(worldStorage: DurableObjectStorage, signature: string): Promise<void> {
  const used = (await worldStorage.get<string[]>(USED_SIG_KEY)) ?? [];
  used.push(signature);
  await worldStorage.put(USED_SIG_KEY, used);
}

export async function fetchAndParsePayment(
  env: Env,
  signature: string,
  treasury: string,
  usdcMint: string | null,
): Promise<ParsedPaymentTx> {
  const result = await solanaRpc<any>(walletRpcUrl(env), walletCluster(env), "getTransaction", [
    signature,
    { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
  ]);
  if (!result) {
    throw Object.assign(new Error("Transaction not found on the configured cluster"), { code: "tx_missing" });
  }
  const accountKeys = (result.transaction?.message?.accountKeys ?? []).map((key: any) =>
    typeof key === "string" ? key : key.pubkey,
  );
  const feePayer = accountKeys[0] ?? null;
  let lamportsToTreasury = 0;
  let usdcToTreasury = 0;
  let memo: string | null = null;
  if (usdcMint) {
    usdcToTreasury = splAmountReceived(result.meta, treasury, usdcMint);
  }
  const instructions = [
    ...(result.transaction?.message?.instructions ?? []),
    ...((result.meta?.innerInstructions ?? []).flatMap((inner: any) => inner.instructions ?? [])),
  ];
  for (const ix of instructions) {
    const program = ix.programId ?? ix.program;
    if (ix.parsed?.type === "transfer" && ix.parsed?.info?.destination === treasury) {
      lamportsToTreasury += Number(ix.parsed.info.lamports ?? 0);
    }
    if (program === "spl-memo" || ix.program === "spl-memo" || ix.programId === "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr") {
      memo = typeof ix.parsed === "string" ? ix.parsed : (ix.parsed?.info ?? memo);
      if (!memo && typeof ix.data === "string") memo = ix.data;
    }
  }
  const logs: string[] = result.meta?.logMessages ?? [];
  const memoLog = logs.find((line) => line.includes("coratide-paint-bay:"));
  if (!memo && memoLog) {
    const match = memoLog.match(/coratide-paint-bay:[A-Za-z0-9]+/);
    memo = match?.[0] ?? memoLog;
  }
  return {
    signature,
    err: result.meta?.err ?? null,
    confirmationStatus: "confirmed",
    feePayer,
    lamportsToTreasury,
    usdcToTreasury,
    memo,
  };
}

function splAmountReceived(meta: any, treasury: string, mint: string): number {
  const pre = tokenBalanceMap(meta?.preTokenBalances, treasury, mint);
  const post = tokenBalanceMap(meta?.postTokenBalances, treasury, mint);
  let received = 0;
  for (const [account, amount] of post) {
    received += Math.max(0, amount - (pre.get(account) ?? 0));
  }
  return received;
}

function tokenBalanceMap(entries: any[] | undefined, owner: string, mint: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const entry of entries ?? []) {
    if (entry?.owner !== owner || entry?.mint !== mint) continue;
    const account = String(entry.accountIndex ?? entry.owner);
    map.set(account, Number(entry.uiTokenAmount?.amount ?? 0));
  }
  return map;
}

export async function storeReceipt(storage: DurableObjectStorage, receipt: PaintBayReceipt): Promise<PaintBayReceipt> {
  const receipts = await listReceipts(storage);
  receipts.push(receipt);
  await storage.put(RECEIPT_KEY, receipts);
  return receipt;
}

export function verifyQuotePayment(tx: ParsedPaymentTx, quote: PaintBayQuote, wallet: string, now: number) {
  if (quote.expiresAt <= now) {
    throw Object.assign(new Error("Paint-Bay quote expired"), { code: "quote_expired" });
  }
  const checked = verifyPaintBayPayment(tx, quote, wallet);
  if (!checked.ok) {
    throw Object.assign(new Error(checked.reason), { code: checked.code });
  }
}
