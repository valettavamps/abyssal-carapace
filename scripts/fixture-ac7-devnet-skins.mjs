import { spawn } from "node:child_process";
import http from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createInitializeMintInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
  getMinimumBalanceForRentExemptMint,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { runCustodyAudit } from "./ac7-custody-audit.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifactDir = "/opt/cursor/artifacts";
const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const DEFAULT_DEVNET_RPC = "https://api.devnet.solana.com";

async function api(base, pathname, init) {
  const res = await fetch(`${base}${pathname}`, init);
  const body = await res.json();
  return { res, body };
}

async function startDevnetProxy() {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    try {
      const upstream = await fetch(DEFAULT_DEVNET_RPC, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "coratide-ac7-fixture" },
        body: Buffer.concat(chunks),
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, { "content-type": "application/json" });
      res.end(text);
    } catch (err) {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: String(err) }));
    }
  });
  await new Promise((resolve) => server.listen(8898, "127.0.0.1", resolve));
  return server;
}

async function ensureWorker(base) {
  try {
    const health = await api(base, "/api/health");
    if (health.body.ok) return null;
  } catch {
    // start local worker
  }
  const child = spawn("npm", ["run", "dev:worker"], { cwd: root, stdio: "ignore", detached: true });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const health = await api(base, "/api/health");
      if (health.body.ok) return child;
    } catch {
      // retry
    }
  }
  try {
    process.kill(-child.pid);
  } catch {
    child.kill();
  }
  throw new Error("Worker did not become healthy");
}

function metadataPda(mint) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    TOKEN_METADATA_PROGRAM_ID,
  )[0];
}

function masterEditionPda(mint) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer(), Buffer.from("edition")],
    TOKEN_METADATA_PROGRAM_ID,
  )[0];
}

function borshString(value) {
  const bytes = Buffer.from(value, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length);
  return Buffer.concat([len, bytes]);
}

function encodeCreateMetadataV3({ name, symbol, uri, sellerFeeBasisPoints, creators, collection, collectionDetails }) {
  const parts = [Buffer.from([33]), borshString(name), borshString(symbol), borshString(uri)];
  const fee = Buffer.alloc(2);
  fee.writeUInt16LE(sellerFeeBasisPoints);
  parts.push(fee);
  if (!creators) {
    parts.push(Buffer.from([0]));
  } else {
    parts.push(Buffer.from([1]));
    const count = Buffer.alloc(4);
    count.writeUInt32LE(creators.length);
    parts.push(count);
    for (const creator of creators) {
      parts.push(creator.address.toBuffer(), Buffer.from([creator.verified ? 1 : 0, creator.share]));
    }
  }
  if (!collection) {
    parts.push(Buffer.from([0]));
  } else {
    parts.push(Buffer.from([1, collection.verified ? 1 : 0]), collection.key.toBuffer());
  }
  parts.push(Buffer.from([0])); // uses none
  parts.push(Buffer.from([1])); // mutable
  if (!collectionDetails) parts.push(Buffer.from([0]));
  else parts.push(Buffer.from([1, 0]), Buffer.alloc(8));
  return Buffer.concat(parts);
}

function createMetadataIx(payer, mint, args) {
  return new TransactionInstruction({
    programId: TOKEN_METADATA_PROGRAM_ID,
    keys: [
      { pubkey: metadataPda(mint.publicKey), isSigner: false, isWritable: true },
      { pubkey: mint.publicKey, isSigner: false, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: encodeCreateMetadataV3(args),
  });
}

function createMasterEditionIx(payer, mint) {
  const maxSupply = Buffer.alloc(9);
  maxSupply[0] = 1;
  maxSupply.writeBigUInt64LE(0n, 1);
  return new TransactionInstruction({
    programId: TOKEN_METADATA_PROGRAM_ID,
    keys: [
      { pubkey: masterEditionPda(mint.publicKey), isSigner: false, isWritable: true },
      { pubkey: mint.publicKey, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: metadataPda(mint.publicKey), isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([17]), maxSupply]),
  });
}

function verifyCollectionIx(payer, mint, collectionMint) {
  return new TransactionInstruction({
    programId: TOKEN_METADATA_PROGRAM_ID,
    keys: [
      { pubkey: metadataPda(mint.publicKey), isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: collectionMint, isSigner: false, isWritable: false },
      { pubkey: metadataPda(collectionMint), isSigner: false, isWritable: false },
      { pubkey: masterEditionPda(collectionMint), isSigner: false, isWritable: false },
    ],
    data: Buffer.from([18]),
  });
}

async function createNft(connection, payer, owner, meta) {
  const mint = Keypair.generate();
  const lamports = await getMinimumBalanceForRentExemptMint(connection);
  const ata = getAssociatedTokenAddressSync(mint.publicKey, owner.publicKey);
  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint.publicKey,
      space: MINT_SIZE,
      lamports,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeMintInstruction(mint.publicKey, 0, payer.publicKey, payer.publicKey),
    createAssociatedTokenAccountInstruction(payer.publicKey, ata, owner.publicKey, mint.publicKey),
    createMintToInstruction(mint.publicKey, ata, payer.publicKey, 1),
    createMetadataIx(payer, mint, meta),
    createMasterEditionIx(payer, mint),
  );
  await sendAndConfirmTransaction(connection, tx, [payer, mint], { commitment: "confirmed" });
  return mint;
}

async function solvePow(challenge, bits) {
  const { createHash } = await import("node:crypto");
  for (let i = 0; i < 5_000_000; i++) {
    const nonce = i.toString(16);
    const digest = createHash("sha256").update(`${challenge}:${nonce}`).digest();
    let ok = true;
    for (let b = 0; b < bits; b++) {
      const byte = digest[Math.floor(b / 8)];
      const mask = 1 << (7 - (b % 8));
      if (byte & mask) {
        ok = false;
        break;
      }
    }
    if (ok) return nonce;
  }
  throw new Error("Unable to solve drip proof of work");
}

async function airdrop(connection, pubkey, lamports) {
  const sig = await connection.requestAirdrop(pubkey, lamports);
  await connection.confirmTransaction(sig, "confirmed");
  return sig;
}

async function fundDevnet(connection, pubkey) {
  try {
    return { method: "rpc-airdrop", signature: await airdrop(connection, pubkey, 1_000_000_000) };
  } catch (rpcError) {
    let payload = { devnet_address: pubkey.toBase58() };
    let res = await fetch("https://0tx.io/drip/v1/sol", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    let body = await res.json();
    if (res.status === 428 && body.error === "pow_required") {
      const nonce = await solvePow(body.pow_challenge, body.bits);
      payload = { ...payload, pow_challenge: body.pow_challenge, pow_nonce: nonce };
      res = await fetch("https://0tx.io/drip/v1/sol", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      body = await res.json();
    }
    if (!res.ok || body.network !== "devnet" || !body.devnet_tx) {
      throw new Error(`Devnet funding failed: ${rpcError}; drip ${JSON.stringify(body)}`);
    }
    for (let i = 0; i < 30; i++) {
      const bal = await connection.getBalance(pubkey, "confirmed");
      if (bal > 0) return { method: "0tx-drip", signature: body.devnet_tx, explorer: body.explorer };
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("Devnet drip confirmed but balance stayed zero");
  }
}

async function loadOrCreatePayer() {
  const file = "/tmp/coratide-ac7-payer.json";
  try {
    const raw = JSON.parse(await (await import("node:fs/promises")).readFile(file, "utf8"));
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  } catch {
    const payer = Keypair.generate();
    await (await import("node:fs/promises")).writeFile(file, JSON.stringify([...payer.secretKey]), { mode: 0o600 });
    return payer;
  }
}

async function tryDevnet() {
  const connection = new Connection(DEFAULT_DEVNET_RPC, "confirmed");
  const payer = await loadOrCreatePayer();
  const balance = await connection.getBalance(payer.publicKey, "confirmed");
  if (balance < 20_000_000) {
    throw new Error(`Devnet fixture payer needs at least 0.02 SOL to mint, has ${balance} lamports`);
  }
  const funding = { method: "reuse-runtime-payer", signature: null };
  return { connection, payer, cluster: "devnet", rpcUrl: DEFAULT_DEVNET_RPC, label: "devnet", funding };
}

async function tryLocalValidator() {
  const rpcUrl = "http://127.0.0.1:8899";
  const connection = new Connection(rpcUrl, "confirmed");
  await connection.getVersion();
  const payer = Keypair.generate();
  await airdrop(connection, payer.publicKey, 5_000_000_000);
  return { connection, payer, cluster: "local-validator", rpcUrl, label: "local validator, not devnet" };
}

async function resolveCluster() {
  try {
    return await tryDevnet();
  } catch (devnetError) {
    try {
      const local = await tryLocalValidator();
      return { ...local, fallbackReason: String(devnetError) };
    } catch (localError) {
      throw new Error(
        `Devnet airdrop/RPC failed (${devnetError}). Local validator also unavailable (${localError}).`,
      );
    }
  }
}

function toBase64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

async function signSiws(playerId, base, wallet) {
  const nonce = await api(base, `/api/player/${playerId}/wallet/nonce`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pubkey: wallet.publicKey.toBase58(), origin: base }),
  });
  if (!nonce.res.ok) throw new Error(nonce.body.error ?? "nonce failed");
  const signature = await crypto.subtle.sign(
    { name: "Ed25519" },
    await importSecret(wallet),
    new TextEncoder().encode(nonce.body.message),
  );
  const linked = await api(base, `/api/player/${playerId}/wallet/link`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      pubkey: wallet.publicKey.toBase58(),
      message: nonce.body.message,
      signature: toBase64(new Uint8Array(signature)),
    }),
  });
  if (!linked.res.ok) throw new Error(linked.body.error ?? "link failed");
  return { nonce: nonce.body, link: linked.body };
}

async function importSecret(wallet) {
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const der = Buffer.concat([pkcs8Prefix, Buffer.from(wallet.secretKey.slice(0, 32))]);
  return crypto.subtle.importKey("pkcs8", der, { name: "Ed25519" }, false, ["sign"]);
}

const base = process.env.CORATIDE_URL ?? "http://127.0.0.1:8787";
const worker = await ensureWorker(base);
let proxy = null;
const proof = {
  fixtureId: "fixture:ac7-devnet-skins",
  sha: "",
  cluster: "devnet",
  clusterLabel: "devnet",
  explorer: null,
  signature: null,
  receipt: null,
  royalty: null,
  audit: null,
  walletLink: null,
  nft: null,
  manualWalletCheck: "Real Phantom or Solflare cannot run headless. A manual Phantom/Solflare check on devnet is still needed by John or QA.",
};

try {
  const { execSync } = await import("node:child_process");
  proof.sha = execSync("git rev-parse HEAD", { cwd: root }).toString().trim();
  const chain = await resolveCluster();
  proof.cluster = chain.cluster === "devnet" ? "devnet" : "local-validator";
  proof.clusterLabel = chain.label;
  if (chain.funding) proof.funding = { method: chain.funding.method, signature: chain.funding.signature };
  if (chain.fallbackReason) proof.fallbackReason = chain.fallbackReason;

  let workerRpc = chain.rpcUrl;
  if (chain.cluster === "devnet") {
    proxy = await startDevnetProxy();
    workerRpc = "http://127.0.0.1:8898";
    proof.rpcProxy = "fixture forwarded worker reads to public devnet RPC because the worker IP was blocked";
  }
  const runtime = await api(base, "/api/fixtures/ac7-runtime", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rpcUrl: workerRpc, cluster: chain.cluster === "devnet" ? "devnet" : "local-validator" }),
  });
  if (!runtime.res.ok) throw new Error(runtime.body.error ?? "runtime config failed");

  const wallet = Keypair.generate();
  if (chain.cluster === "devnet") {
    const payerBalance = await chain.connection.getBalance(chain.payer.publicKey, "confirmed");
    const fundLamports = Math.min(8_000_000, Math.max(3_000_000, payerBalance - 2_000_000));
    if (payerBalance < fundLamports + 1_000_000) {
      throw new Error(`Fixture payer balance too low: ${payerBalance}`);
    }
    const fundWallet = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: chain.payer.publicKey,
        toPubkey: wallet.publicKey,
        lamports: fundLamports,
      }),
    );
    await sendAndConfirmTransaction(chain.connection, fundWallet, [chain.payer], { commitment: "confirmed" });
  } else {
    await airdrop(chain.connection, wallet.publicKey, 1_000_000_000);
  }

  const collectionMint = await createNft(chain.connection, chain.payer, chain.payer, {
    name: "Coratide Skins",
    symbol: "CORASKIN",
    uri: "https://example.invalid/collection.json",
    sellerFeeBasisPoints: 500,
    creators: [{ address: chain.payer.publicKey, verified: true, share: 100 }],
    collection: null,
    collectionDetails: false,
  });

  const skinMint = await createNft(chain.connection, chain.payer, wallet, {
    name: "Coratide Abyss Ember",
    symbol: "CORASKIN",
    uri: "https://example.invalid/abyss-ember.json",
    sellerFeeBasisPoints: 500,
    creators: [{ address: chain.payer.publicKey, verified: true, share: 100 }],
    collection: { verified: false, key: collectionMint.publicKey },
    collectionDetails: false,
  });

  const verifyTx = new Transaction().add(verifyCollectionIx(chain.payer, skinMint, collectionMint.publicKey));
  await sendAndConfirmTransaction(chain.connection, verifyTx, [chain.payer], { commitment: "confirmed" });

  await api(base, "/api/fixtures/ac7-runtime", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ collectionMint: collectionMint.publicKey.toBase58() }),
  });

  const playerId = `ac7-${Date.now().toString(36)}`;
  await api(base, `/api/player/${playerId}/state`);
  proof.walletLink = await signSiws(playerId, base, wallet);

  let nfts = await api(base, `/api/player/${playerId}/nfts`);
  for (let i = 0; i < 20 && (!nfts.res.ok || !(nfts.body.nfts ?? []).some((entry) => entry.royalty?.pass)); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    nfts = await api(base, `/api/player/${playerId}/nfts`);
  }
  if (!nfts.res.ok) throw new Error(nfts.body.error ?? "nft read failed");
  if (!(nfts.body.nfts ?? []).some((entry) => entry.royalty?.pass)) {
    throw new Error(`No royalty-passing cosmetic NFTs visible to the server: ${JSON.stringify(nfts.body)}`);
  }
  proof.nft = nfts.body;
  proof.royalty = nfts.body.nfts?.[0]?.royalty ?? null;

  const quote = await api(base, `/api/player/${playerId}/paint-bay/quote`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mint: skinMint.publicKey.toBase58(), currency: "SOL" }),
  });
  if (!quote.res.ok) throw new Error(quote.body.error ?? "quote failed");
  const treasury = new PublicKey(quote.body.quote.treasury);
  const payTx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: wallet.publicKey,
      toPubkey: treasury,
      lamports: quote.body.quote.amount,
    }),
    new TransactionInstruction({
      keys: [{ pubkey: wallet.publicKey, isSigner: true, isWritable: false }],
      programId: MEMO_PROGRAM_ID,
      data: Buffer.from(quote.body.quote.memo),
    }),
  );
  const signature = await sendAndConfirmTransaction(chain.connection, payTx, [wallet], { commitment: "confirmed" });
  proof.signature = signature;
  proof.explorer =
    proof.cluster === "devnet"
      ? `https://explorer.solana.com/tx/${signature}?cluster=devnet`
      : `local validator, not devnet: ${signature}`;

  const activated = await api(base, `/api/player/${playerId}/paint-bay/activate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: quote.body.quote.requestId, signature }),
  });
  if (!activated.res.ok) throw new Error(activated.body.error ?? "activate failed");
  proof.receipt = activated.body.receipt;
  proof.snapshotCosmetics = activated.body.snapshot?.cosmetics ?? null;
  proof.royalty = activated.body.royalty ?? proof.royalty;

  const reuse = await api(base, `/api/player/${playerId}/paint-bay/activate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: quote.body.quote.requestId, signature }),
  });
  proof.signatureReuseRejected = reuse.res.status === 400;

  const auditRuntime = await api(base, "/api/audit/custody");
  const auditStatic = await runCustodyAudit();
  proof.audit = { runtime: auditRuntime.body, static: auditStatic };
  proof.playerId = playerId;
  proof.skinMint = skinMint.publicKey.toBase58();
  proof.collectionMint = collectionMint.publicKey.toBase58();
  proof.pass = Boolean(
    proof.walletLink.link.linked &&
      proof.signature &&
      proof.receipt?.currency === "SOL" &&
      proof.receipt?.feeLamports > 0 &&
      proof.royalty?.pass &&
      proof.audit.runtime.pass &&
      proof.audit.static.pass &&
      proof.snapshotCosmetics?.carapace?.skinId === "abyss-ember" &&
      proof.signatureReuseRejected,
  );

  await mkdir(artifactDir, { recursive: true });
  await writeFile(path.join(artifactDir, "gate3-ac7-api-proof.json"), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify({ pass: proof.pass, cluster: proof.clusterLabel, signature: proof.signature, artifact: path.join(artifactDir, "gate3-ac7-api-proof.json") }, null, 2));
  if (!proof.pass) process.exitCode = 1;
} catch (err) {
  proof.error = err instanceof Error ? err.message : String(err);
  proof.pass = false;
  await mkdir(artifactDir, { recursive: true });
  await writeFile(path.join(artifactDir, "gate3-ac7-api-proof.json"), JSON.stringify(proof, null, 2));
  console.error(proof.error);
  process.exitCode = 1;
} finally {
  if (worker) {
    try {
      process.kill(-worker.pid);
    } catch {
      worker.kill();
    }
  }
  if (proxy) proxy.close();
}
