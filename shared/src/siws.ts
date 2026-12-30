import { SIWS_NONCE_TTL_MS, SOLANA_CLUSTER_DEVNET } from "./solana.js";

export interface SiwsChallenge {
  domain: string;
  uri: string;
  pubkey: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
  chainId: string;
  statement: string;
}

export interface IssuedNonce {
  nonce: string;
  playerId: string;
  issuedAt: number;
  expiresAt: number;
  used: boolean;
}

export function createNonceValue(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function issueNonce(playerId: string, now: number, ttlMs = SIWS_NONCE_TTL_MS): IssuedNonce {
  return {
    nonce: createNonceValue(),
    playerId,
    issuedAt: now,
    expiresAt: now + ttlMs,
    used: false,
  };
}

export function buildSiwsMessage(challenge: SiwsChallenge): string {
  return [
    `${challenge.domain} wants you to sign in with your Solana account:`,
    challenge.pubkey,
    "",
    challenge.statement,
    "",
    `URI: ${challenge.uri}`,
    "Version: 1",
    `Chain ID: ${challenge.chainId}`,
    `Nonce: ${challenge.nonce}`,
    `Issued At: ${challenge.issuedAt}`,
    `Expiration Time: ${challenge.expirationTime}`,
  ].join("\n");
}

export function defaultSiwsStatement(): string {
  return "Link this wallet to your Coratide guest carrier on Solana devnet. The server never takes custody of keys or NFTs.";
}

export function parseSiwsMessage(message: string): SiwsChallenge | null {
  const lines = message.split("\n");
  if (lines.length < 8) return null;
  const header = lines[0] ?? "";
  const suffix = " wants you to sign in with your Solana account:";
  if (!header.endsWith(suffix)) return null;
  const domain = header.slice(0, -suffix.length);
  const pubkey = lines[1] ?? "";
  const statement = lines[3] ?? "";
  const fields = new Map<string, string>();
  for (const line of lines.slice(4)) {
    const idx = line.indexOf(": ");
    if (idx === -1) continue;
    fields.set(line.slice(0, idx), line.slice(idx + 2));
  }
  const uri = fields.get("URI");
  const chainId = fields.get("Chain ID");
  const nonce = fields.get("Nonce");
  const issuedAt = fields.get("Issued At");
  const expirationTime = fields.get("Expiration Time");
  if (!domain || !pubkey || !uri || !chainId || !nonce || !issuedAt || !expirationTime) return null;
  return { domain, uri, pubkey, nonce, issuedAt, expirationTime, chainId, statement };
}

export function assertSiwsChallenge(
  challenge: SiwsChallenge,
  expected: { nonce: string; pubkey: string; now: number; cluster?: string },
): void {
  if (challenge.nonce !== expected.nonce) {
    throw Object.assign(new Error("SIWS nonce mismatch"), { code: "nonce_mismatch" });
  }
  if (challenge.pubkey !== expected.pubkey) {
    throw Object.assign(new Error("SIWS pubkey mismatch"), { code: "pubkey_mismatch" });
  }
  if (challenge.chainId !== `solana:${expected.cluster ?? SOLANA_CLUSTER_DEVNET}` && challenge.chainId !== "solana:devnet") {
    throw Object.assign(new Error("SIWS chain must be Solana devnet"), { code: "wrong_cluster" });
  }
  const expires = Date.parse(challenge.expirationTime);
  if (!Number.isFinite(expires) || expires <= expected.now) {
    throw Object.assign(new Error("SIWS message expired"), { code: "nonce_expired" });
  }
}

export function consumeNonce(record: IssuedNonce | null | undefined, nonce: string, now: number): IssuedNonce {
  if (!record || record.nonce !== nonce) {
    throw Object.assign(new Error("Unknown or mismatched nonce"), { code: "nonce_unknown" });
  }
  if (record.used) {
    throw Object.assign(new Error("Nonce already used"), { code: "nonce_replay" });
  }
  if (record.expiresAt <= now) {
    throw Object.assign(new Error("Nonce expired"), { code: "nonce_expired" });
  }
  return { ...record, used: true };
}
