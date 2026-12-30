import {
  assertDevnetOnly,
  assertSiwsChallenge,
  buildSiwsMessage,
  consumeNonce,
  defaultSiwsStatement,
  isSolanaPubkey,
  issueNonce,
  parseSiwsMessage,
  SOLANA_CLUSTER_DEVNET,
  type IssuedNonce,
} from "@abyssal/shared";
import { decodeSignature, verifySolanaSignature } from "./ed25519.js";
import type { Env } from "./env.js";

export interface WalletLinkState {
  pubkey: string | null;
  linkedAt: number | null;
  nonce: IssuedNonce | null;
}

export interface WalletLinkView {
  linked: boolean;
  pubkey: string | null;
  cluster: string;
  custody: "none";
}

const WALLET_KEY = "wallet-link";

export function emptyWalletLink(): WalletLinkState {
  return { pubkey: null, linkedAt: null, nonce: null };
}

export function walletCluster(env: Env): string {
  return (env.SOLANA_CLUSTER ?? SOLANA_CLUSTER_DEVNET).trim() || SOLANA_CLUSTER_DEVNET;
}

export function walletRpcUrl(env: Env): string {
  return (env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com").trim();
}

export function assertWalletEnv(env: Env): void {
  assertDevnetOnly(walletCluster(env), walletRpcUrl(env));
}

export async function loadWalletLink(storage: DurableObjectStorage): Promise<WalletLinkState> {
  return (await storage.get<WalletLinkState>(WALLET_KEY)) ?? emptyWalletLink();
}

export async function saveWalletLink(storage: DurableObjectStorage, state: WalletLinkState): Promise<void> {
  await storage.put(WALLET_KEY, state);
}

export function walletView(state: WalletLinkState, env: Env): WalletLinkView {
  return {
    linked: Boolean(state.pubkey),
    pubkey: state.pubkey,
    cluster: walletCluster(env),
    custody: "none",
  };
}

export async function issueWalletNonce(
  storage: DurableObjectStorage,
  env: Env,
  playerId: string,
  origin: string,
  pubkey: string,
  now: number,
): Promise<{ message: string; nonce: string; expiresAt: number; cluster: string }> {
  assertWalletEnv(env);
  if (!isSolanaPubkey(pubkey)) {
    throw Object.assign(new Error("Invalid Solana pubkey"), { code: "invalid_pubkey" });
  }
  const issued = issueNonce(playerId, now);
  const current = await loadWalletLink(storage);
  await saveWalletLink(storage, { ...current, nonce: issued });
  const expirationTime = new Date(issued.expiresAt).toISOString();
  const issuedAt = new Date(issued.issuedAt).toISOString();
  const host = new URL(origin).host;
  const cluster = walletCluster(env) === "local-validator" ? "devnet" : walletCluster(env);
  const message = buildSiwsMessage({
    domain: host,
    uri: origin,
    pubkey,
    nonce: issued.nonce,
    issuedAt,
    expirationTime,
    chainId: `solana:${cluster === "local-validator" ? "devnet" : cluster}`,
    statement: defaultSiwsStatement(),
  });
  return { message, nonce: issued.nonce, expiresAt: issued.expiresAt, cluster: walletCluster(env) };
}

export async function linkWallet(
  storage: DurableObjectStorage,
  env: Env,
  playerId: string,
  body: { pubkey?: string; message?: string; signature?: string },
  now: number,
): Promise<WalletLinkView> {
  assertWalletEnv(env);
  const pubkey = body.pubkey ?? "";
  const message = body.message ?? "";
  const signature = body.signature ?? "";
  if (!isSolanaPubkey(pubkey) || !message || !signature) {
    throw Object.assign(new Error("pubkey, message, and signature are required"), { code: "invalid_link" });
  }
  const parsed = parseSiwsMessage(message);
  if (!parsed) {
    throw Object.assign(new Error("Malformed SIWS message"), { code: "invalid_siws" });
  }
  const current = await loadWalletLink(storage);
  const consumed = consumeNonce(current.nonce, parsed.nonce, now);
  if (consumed.playerId !== playerId) {
    throw Object.assign(new Error("Nonce was issued for another guest"), { code: "nonce_mismatch" });
  }
  assertSiwsChallenge(parsed, { nonce: consumed.nonce, pubkey, now, cluster: "devnet" });
  const ok = await verifySolanaSignature(pubkey, new TextEncoder().encode(message), decodeSignature(signature));
  if (!ok) {
    await saveWalletLink(storage, { ...current, nonce: consumed });
    throw Object.assign(new Error("Solana signature verification failed"), { code: "bad_signature" });
  }
  const next: WalletLinkState = { pubkey, linkedAt: now, nonce: consumed };
  await saveWalletLink(storage, next);
  return walletView(next, env);
}

export async function linkWalletForLocalFixture(
  storage: DurableObjectStorage,
  env: Env,
  pubkey: string,
  now: number,
): Promise<WalletLinkView> {
  assertWalletEnv(env);
  if (!isSolanaPubkey(pubkey)) {
    throw Object.assign(new Error("Invalid Solana pubkey"), { code: "invalid_pubkey" });
  }
  const next: WalletLinkState = { pubkey, linkedAt: now, nonce: null };
  await saveWalletLink(storage, next);
  return walletView(next, env);
}
