import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";

export interface LinkedWalletSession {
  name: string;
  pubkey: string;
  signMessage: (message: string) => Promise<string>;
  signTransaction: (transaction: Uint8Array) => Promise<Uint8Array>;
}

interface SolanaSignMessageFeature {
  signMessage: (input: { account: WalletAccount; message: Uint8Array }) => Promise<Array<{ signature: Uint8Array }>>;
}

interface SolanaSignTransactionFeature {
  signTransaction: (input: {
    account: WalletAccount;
    transaction: Uint8Array;
    chain?: string;
  }) => Promise<Array<{ signedTransaction: Uint8Array }>>;
}

interface StandardConnectFeature {
  connect: () => Promise<{ accounts: readonly WalletAccount[] }>;
}

const PREFERRED = ["phantom", "solflare"];

function walletScore(wallet: Wallet): number {
  const name = wallet.name.toLowerCase();
  const index = PREFERRED.findIndex((entry) => name.includes(entry));
  return index === -1 ? 99 : index;
}

function listCandidateWallets(): Wallet[] {
  return getWallets()
    .get()
    .filter((wallet) => wallet.chains.some((chain) => chain.startsWith("solana:")))
    .slice()
    .sort((a, b) => walletScore(a) - walletScore(b));
}

export function listWalletNames(): string[] {
  return listCandidateWallets().map((wallet) => wallet.name);
}

export async function connectStandardWallet(preferred?: "phantom" | "solflare"): Promise<LinkedWalletSession> {
  const wallets = listCandidateWallets();
  const wallet =
    (preferred ? wallets.find((entry) => entry.name.toLowerCase().includes(preferred)) : undefined) ?? wallets[0];
  if (!wallet) {
    throw new Error("No wallet-standard Solana wallet found. Install Phantom or Solflare, or continue as a guest.");
  }
  const connect = wallet.features["standard:connect"] as StandardConnectFeature | undefined;
  if (!connect) throw new Error(`${wallet.name} does not support standard:connect`);
  const connected = await connect.connect();
  const account = connected.accounts[0] ?? wallet.accounts[0];
  if (!account) throw new Error(`${wallet.name} returned no account`);
  const signer = wallet.features["solana:signMessage"] as SolanaSignMessageFeature | undefined;
  if (!signer) throw new Error(`${wallet.name} does not support solana:signMessage`);
  const txSigner = wallet.features["solana:signTransaction"] as SolanaSignTransactionFeature | undefined;
  return {
    name: wallet.name,
    pubkey: account.address,
    signMessage: async (message: string) => {
      const encoded = new TextEncoder().encode(message);
      const [result] = await signer.signMessage({ account, message: encoded });
      if (!result?.signature) throw new Error("Wallet returned no signature");
      let binary = "";
      for (const byte of result.signature) binary += String.fromCharCode(byte);
      return btoa(binary);
    },
    signTransaction: async (transaction: Uint8Array) => {
      if (!txSigner) throw new Error(`${wallet.name} does not support solana:signTransaction`);
      const [result] = await txSigner.signTransaction({
        account,
        transaction,
        chain: "solana:devnet",
      });
      if (!result?.signedTransaction) throw new Error("Wallet returned no signed transaction");
      return result.signedTransaction;
    },
  };
}

let activeSession: LinkedWalletSession | null = null;

export function getActiveWalletSession(): LinkedWalletSession | null {
  return activeSession;
}

export async function linkWalletToGuest(playerId: string, preferred?: "phantom" | "solflare") {
  const session = await connectStandardWallet(preferred);
  activeSession = session;
  const nonceRes = await fetch(`/api/player/${playerId}/wallet/nonce`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pubkey: session.pubkey, origin: location.origin }),
  });
  const nonceBody = await nonceRes.json();
  if (!nonceRes.ok) throw new Error(nonceBody.error ?? "Nonce request failed");
  const signature = await session.signMessage(nonceBody.message);
  const linkRes = await fetch(`/api/player/${playerId}/wallet/link`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pubkey: session.pubkey, message: nonceBody.message, signature }),
  });
  const linkBody = await linkRes.json();
  if (!linkRes.ok) throw new Error(linkBody.error ?? "Wallet link failed");
  return { session, link: linkBody as { linked: boolean; pubkey: string; cluster: string } };
}
