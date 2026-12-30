export async function activateNftSkin(playerId: string, mint: string, currency: "SOL" | "USDC" = "SOL") {
  const mod = await import("./paint-bay-solana.js");
  return mod.payPaintBayFee(playerId, mint, currency);
}

export async function loadOwnedNfts(playerId: string) {
  const mod = await import("./paint-bay-solana.js");
  return mod.fetchOwnedNfts(playerId);
}

export async function loadPaintBayReceipts(playerId: string) {
  const res = await fetch(`/api/player/${playerId}/paint-bay/receipts`);
  const body = await res.json();
  if (!res.ok) return [];
  return (body.receipts ?? []) as Array<{
    currency: string;
    feeLamports: number | null;
    feeUsdcUnits: number | null;
    signature: string;
    memo: string;
  }>;
}
