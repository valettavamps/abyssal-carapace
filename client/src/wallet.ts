export type WalletPreference = "phantom" | "solflare";

export interface WalletUiState {
  linked: boolean;
  pubkey: string | null;
  name: string | null;
  cluster: string;
}

export const emptyWalletUi = (): WalletUiState => ({
  linked: false,
  pubkey: null,
  name: null,
  cluster: "devnet",
});

export async function connectAndLinkWallet(playerId: string, preferred?: WalletPreference): Promise<WalletUiState> {
  const mod = await import("./wallet-solana.js");
  const result = await mod.linkWalletToGuest(playerId, preferred);
  return {
    linked: true,
    pubkey: result.link.pubkey,
    name: result.session.name,
    cluster: result.link.cluster,
  };
}

export async function fetchWalletLink(playerId: string): Promise<WalletUiState> {
  const res = await fetch(`/api/player/${playerId}/wallet`);
  const body = await res.json();
  if (!res.ok) return emptyWalletUi();
  return {
    linked: Boolean(body.linked),
    pubkey: body.pubkey ?? null,
    name: null,
    cluster: body.cluster ?? "devnet",
  };
}
