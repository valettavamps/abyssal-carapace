export async function activateNftSkin(playerId: string, mint: string, currency: "SOL" | "USDC" = "SOL") {
  const mod = await import("./paint-bay-solana.js");
  return mod.payPaintBayFee(playerId, mint, currency);
}

export async function loadOwnedNfts(playerId: string) {
  const mod = await import("./paint-bay-solana.js");
  return mod.fetchOwnedNfts(playerId);
}
