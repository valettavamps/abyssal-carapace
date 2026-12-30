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
  createTransferCheckedInstruction,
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
      let upstream;
      let text = "";
      for (let attempt = 0; attempt < 6; attempt++) {
        upstream = await fetch(DEFAULT_DEVNET_RPC, {
          method: "POST",
          headers: { "content-type": "application/json", "user-agent": "coratide-ac7-fixture" },
          body: Buffer.concat(chunks),
        });
        text = await upstream.text();
        if (upstream.status !== 429) break;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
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

async function waitForBalance(connection, pubkey, minLamports, attempts = 30) {
  for (let i = 0; i < attempts; i++) {
    const bal = await connection.getBalance(pubkey, "confirmed");
    if (bal >= minLamports) return bal;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return connection.getBalance(pubkey, "confirmed");
}

async function tryAlchemyAirdrop(connection, pubkey, lamports) {
  const rpc = "https://solana-devnet.g.alchemy.com/v2/demo";
  const res = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "requestAirdrop", params: [pubkey.toBase58(), lamports] }),
  });
  const body = await res.json();
  if (!res.ok || !body.result) {
    throw new Error(`Alchemy demo airdrop failed: HTTP ${res.status} ${JSON.stringify(body).slice(0, 180)}`);
  }
  await waitForBalance(connection, pubkey, 1);
  return { method: "alchemy-demo-airdrop", signature: body.result, rpc };
}

async function tryPowMine(pubkey) {
  const { spawnSync } = await import("node:child_process");
  const keypairPath = "/tmp/coratide-ac7-payer.json";
  const mined = spawnSync(
    "devnet-pow",
    ["mine", "-k", keypairPath, "-u", DEFAULT_DEVNET_RPC, "--target-lamports", "200000000"],
    { encoding: "utf8", timeout: 180_000 },
  );
  if (mined.status !== 0) {
    throw new Error(`devnet-pow failed: ${(mined.stderr || mined.stdout || "").slice(0, 240)}`);
  }
  return { method: "devnet-pow", signature: null, detail: `mined for ${pubkey.toBase58()}` };
}

async function fundDevnet(connection, pubkey) {
  const attempts = [];
  try {
    return { ...(await tryAlchemyAirdrop(connection, pubkey, 20_000_000)), attempts };
  } catch (alchemyError) {
    attempts.push(String(alchemyError));
  }
  try {
    const res = await fetch("https://faucet.foundralabs.com/api/claims", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ recipient: pubkey.toBase58() }),
    });
    const body = await res.json();
    if (!res.ok || body.network !== "devnet" || !body.signature) {
      throw new Error(`Foundra faucet failed: HTTP ${res.status} ${JSON.stringify(body).slice(0, 180)}`);
    }
    await waitForBalance(connection, pubkey, 1);
    return { method: "foundra-faucet", signature: body.signature, explorer: body.explorerUrl, attempts };
  } catch (foundraError) {
    attempts.push(String(foundraError));
  }
  try {
    return { method: "rpc-airdrop", signature: await airdrop(connection, pubkey, 20_000_000), attempts };
  } catch (rpcError) {
    attempts.push(String(rpcError));
  }
  try {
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
      throw new Error(`0tx drip failed: ${JSON.stringify(body)}`);
    }
    const bal = await waitForBalance(connection, pubkey, 1);
    if (bal <= 0) throw new Error("Devnet drip confirmed but balance stayed zero");
    return { method: "0tx-drip", signature: body.devnet_tx, explorer: body.explorer, attempts };
  } catch (dripError) {
    attempts.push(String(dripError));
  }
  try {
    return { ...(await tryPowMine(pubkey)), attempts };
  } catch (powError) {
    attempts.push(String(powError));
  }
  throw new Error(
    `Devnet funding failed for ${pubkey.toBase58()}. Need at least 0.02 SOL. Attempts: ${attempts.join(" | ")}`,
  );
}

async function loadOrCreateKeypair(file) {
  try {
    const raw = JSON.parse(await (await import("node:fs/promises")).readFile(file, "utf8"));
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  } catch {
    const keypair = Keypair.generate();
    await (await import("node:fs/promises")).writeFile(file, JSON.stringify([...keypair.secretKey]), { mode: 0o600 });
    return keypair;
  }
}

async function loadOrCreatePayer() {
  return loadOrCreateKeypair("/tmp/coratide-ac7-payer.json");
}

async function loadOrCreateWallet() {
  return loadOrCreateKeypair("/tmp/coratide-ac7-wallet.json");
}

async function tryDevnet() {
  const connection = new Connection(DEFAULT_DEVNET_RPC, "confirmed");
  const payer = await loadOrCreatePayer();
  let funding = { method: "reuse-runtime-payer", signature: null };
  let balance = await connection.getBalance(payer.publicKey, "confirmed");
  let cachedMints = false;
  try {
    const cached = JSON.parse(await (await import("node:fs/promises")).readFile("/tmp/coratide-ac7-mints.json", "utf8"));
    cachedMints = Boolean(cached.collection && cached.skins?.length === 5);
  } catch {
    cachedMints = false;
  }
  const minLamports = cachedMints ? 20_000_000 : 90_000_000;
  if (balance < minLamports) {
    funding = await fundDevnet(connection, payer.publicKey);
    balance = await waitForBalance(connection, payer.publicKey, minLamports, 20);
  }
  if (balance < minLamports) {
    throw new Error(
      `Devnet fixture payer ${payer.publicKey.toBase58()} needs at least ${minLamports / 1_000_000_000} SOL, has ${balance} lamports. Fund this public address on a free devnet faucet.`,
    );
  }
  return { connection, payer, cluster: "devnet", rpcUrl: DEFAULT_DEVNET_RPC, label: "devnet", funding };
}

async function resolveCluster() {
  return tryDevnet();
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

  const wallet = await loadOrCreateWallet();

  const slotSkins = [
    { slot: "carapace", skinId: "abyss-ember", name: "Coratide Abyss Ember", currency: "SOL" },
    { slot: "drone_bay", skinId: "reef-jade", name: "Coratide Reef Jade Drone Bay", currency: "USDC" },
    { slot: "drone", skinId: "violet-pulse", name: "Coratide Violet Pulse Drone", currency: "SOL" },
    { slot: "cargo_pod", skinId: "amber-hold", name: "Coratide Amber Hold Cargo", currency: "SOL" },
    { slot: "station", skinId: "trench-lantern", name: "Coratide Trench Lantern Station", currency: "SOL" },
  ];
  const mintCacheFile = "/tmp/coratide-ac7-mints.json";
  let collectionMint;
  const mintedSkins = [];
  try {
    const cached = JSON.parse(await (await import("node:fs/promises")).readFile(mintCacheFile, "utf8"));
    if (cached.wallet === wallet.publicKey.toBase58() && cached.collection && cached.skins?.length === 5) {
      collectionMint = { publicKey: new PublicKey(cached.collection) };
      for (const spec of slotSkins) {
        const mint = cached.skins.find((entry) => entry.slot === spec.slot)?.mint;
        if (!mint) throw new Error("mint cache incomplete");
        mintedSkins.push({ ...spec, mint: { publicKey: new PublicKey(mint) } });
      }
    }
  } catch {
    collectionMint = null;
    mintedSkins.length = 0;
  }
  if (!collectionMint || mintedSkins.length !== 5) {
    collectionMint = await createNft(chain.connection, chain.payer, chain.payer, {
      name: "Coratide Skins",
      symbol: "CORASKIN",
      uri: "https://example.invalid/collection.json",
      sellerFeeBasisPoints: 500,
      creators: [{ address: chain.payer.publicKey, verified: true, share: 100 }],
      collection: null,
      collectionDetails: false,
    });
    mintedSkins.length = 0;
    for (const spec of slotSkins) {
      const mint = await createNft(chain.connection, chain.payer, wallet, {
        name: spec.name,
        symbol: "CORASKIN",
        uri: `https://example.invalid/${spec.skinId}.json`,
        sellerFeeBasisPoints: 500,
        creators: [{ address: chain.payer.publicKey, verified: true, share: 100 }],
        collection: { verified: false, key: collectionMint.publicKey },
        collectionDetails: false,
      });
      const verifyTx = new Transaction().add(verifyCollectionIx(chain.payer, mint, collectionMint.publicKey));
      await sendAndConfirmTransaction(chain.connection, verifyTx, [chain.payer], { commitment: "confirmed" });
      mintedSkins.push({ ...spec, mint });
    }
    await (await import("node:fs/promises")).writeFile(
      mintCacheFile,
      JSON.stringify({
        wallet: wallet.publicKey.toBase58(),
        collection: collectionMint.publicKey.toBase58(),
        skins: mintedSkins.map((entry) => ({ slot: entry.slot, mint: entry.mint.publicKey.toBase58() })),
      }),
      { mode: 0o600 },
    );
  }
  const skinMint = mintedSkins[0].mint;

  if (chain.cluster === "devnet") {
    const walletBalance = await chain.connection.getBalance(wallet.publicKey, "confirmed");
    if (walletBalance < 6_000_000) {
      const payerBalance = await chain.connection.getBalance(chain.payer.publicKey, "confirmed");
      const fundLamports = 8_000_000;
      if (payerBalance < fundLamports + 4_000_000) {
        throw new Error(`Fixture payer balance too low after minting: ${payerBalance}`);
      }
      const fundWallet = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: chain.payer.publicKey,
          toPubkey: wallet.publicKey,
          lamports: fundLamports,
        }),
      );
      await sendAndConfirmTransaction(chain.connection, fundWallet, [chain.payer], { commitment: "confirmed" });
    }
  } else {
    await airdrop(chain.connection, wallet.publicKey, 1_000_000_000);
  }

  await api(base, "/api/fixtures/ac7-runtime", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ collectionMint: collectionMint.publicKey.toBase58() }),
  });

  const playerId = `ac7-${Date.now().toString(36)}`;
  await api(base, `/api/player/${playerId}/state`);
  proof.walletLink = await signSiws(playerId, base, wallet);

  let nfts = await api(base, `/api/player/${playerId}/nfts`);
  for (let i = 0; i < 30 && (!nfts.res.ok || (nfts.body.nfts ?? []).filter((entry) => entry.royalty?.pass).length < 5); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    nfts = await api(base, `/api/player/${playerId}/nfts`);
  }
  if (!nfts.res.ok) throw new Error(nfts.body.error ?? "nft read failed");
  const royaltyPasses = (nfts.body.nfts ?? []).filter((entry) => entry.royalty?.pass);
  if (royaltyPasses.length < 5) {
    throw new Error(`Expected 5 royalty-passing cosmetic NFTs, saw ${royaltyPasses.length}: ${JSON.stringify(nfts.body)}`);
  }
  proof.nft = nfts.body;
  proof.royalty = nfts.body.nfts?.[0]?.royalty ?? null;

  const splMint = Keypair.generate();
  const splLamports = await getMinimumBalanceForRentExemptMint(chain.connection);
  const walletAta = getAssociatedTokenAddressSync(splMint.publicKey, wallet.publicKey);
  const createSpl = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: chain.payer.publicKey,
      newAccountPubkey: splMint.publicKey,
      space: MINT_SIZE,
      lamports: splLamports,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeMintInstruction(splMint.publicKey, 6, chain.payer.publicKey, null),
    createAssociatedTokenAccountInstruction(chain.payer.publicKey, walletAta, wallet.publicKey, splMint.publicKey),
    createMintToInstruction(splMint.publicKey, walletAta, chain.payer.publicKey, 1_000_000),
  );
  const splMintSig = await sendAndConfirmTransaction(chain.connection, createSpl, [chain.payer, splMint], {
    commitment: "confirmed",
  });
  await api(base, "/api/fixtures/ac7-runtime", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ usdcMint: splMint.publicKey.toBase58() }),
  });
  proof.usdcPath = {
    mint: splMint.publicKey.toBase58(),
    kind: "devnet SPL test mint equivalent, 6 decimals; Circle USDC faucet was not used",
    officialDevnetUsdcMint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    mintSignature: splMintSig,
  };

  const activations = [];
  let lastActivated = null;
  let firstQuote = null;
  let firstSignature = null;
  for (const spec of mintedSkins) {
    const quote = await api(base, `/api/player/${playerId}/paint-bay/quote`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mint: spec.mint.publicKey.toBase58(), currency: spec.currency }),
    });
    if (!quote.res.ok) throw new Error(quote.body.error ?? "quote failed");
    const treasury = new PublicKey(quote.body.quote.treasury);
    const payTx = new Transaction();
    if (spec.currency === "SOL") {
      payTx.add(
        SystemProgram.transfer({
          fromPubkey: wallet.publicKey,
          toPubkey: treasury,
          lamports: quote.body.quote.amount,
        }),
      );
    } else {
      const dest = getAssociatedTokenAddressSync(splMint.publicKey, treasury);
      const destInfo = await chain.connection.getAccountInfo(dest, "confirmed");
      if (!destInfo) {
        payTx.add(createAssociatedTokenAccountInstruction(wallet.publicKey, dest, treasury, splMint.publicKey));
      }
      payTx.add(
        createTransferCheckedInstruction(
          walletAta,
          splMint.publicKey,
          dest,
          wallet.publicKey,
          quote.body.quote.amount,
          6,
        ),
      );
    }
    payTx.add(
      new TransactionInstruction({
        keys: [{ pubkey: wallet.publicKey, isSigner: true, isWritable: false }],
        programId: MEMO_PROGRAM_ID,
        data: Buffer.from(quote.body.quote.memo),
      }),
    );
    const signature = await sendAndConfirmTransaction(chain.connection, payTx, [wallet], { commitment: "confirmed" });
    const activated = await api(base, `/api/player/${playerId}/paint-bay/activate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: quote.body.quote.requestId, signature }),
    });
    if (!activated.res.ok) throw new Error(activated.body.error ?? `activate ${spec.slot} failed`);
    activations.push({
      slot: spec.slot,
      skinId: spec.skinId,
      mint: spec.mint.publicKey.toBase58(),
      currency: spec.currency,
      signature,
      explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
      receipt: activated.body.receipt,
      royalty: activated.body.royalty,
    });
    lastActivated = activated.body;
    if (!firstQuote) {
      firstQuote = quote.body.quote;
      firstSignature = signature;
    }
  }
  proof.activations = activations;
  proof.signature = firstSignature;
  proof.explorer = `https://explorer.solana.com/tx/${firstSignature}?cluster=devnet`;
  proof.receipt = activations.find((entry) => entry.currency === "SOL")?.receipt ?? lastActivated?.receipt ?? null;
  proof.usdcReceipt = activations.find((entry) => entry.currency === "USDC")?.receipt ?? null;
  proof.snapshotCosmetics = lastActivated?.snapshot?.cosmetics ?? null;
  proof.royalty = lastActivated?.royalty ?? proof.royalty;

  const reuse = await api(base, `/api/player/${playerId}/paint-bay/activate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: firstQuote.requestId, signature: firstSignature }),
  });
  proof.signatureReuseRejected = reuse.res.status === 400;

  const auditRuntime = await api(base, "/api/audit/custody");
  const auditStatic = await runCustodyAudit();
  proof.audit = { runtime: auditRuntime.body, static: auditStatic };
  try {
    const { spawnSync } = await import("node:child_process");
    const captured = spawnSync("node", ["scripts/capture-ac7-skins.mjs", playerId], {
      cwd: root,
      encoding: "utf8",
      timeout: 180_000,
    });
    proof.screenshots = {
      ok: captured.status === 0,
      stdout: captured.stdout?.slice(-2000) ?? "",
      stderr: captured.stderr?.slice(-1000) ?? "",
    };
  } catch (captureError) {
    proof.screenshots = { ok: false, error: String(captureError) };
  }
  proof.playerId = playerId;
  proof.skinMint = skinMint.publicKey.toBase58();
  proof.collectionMint = collectionMint.publicKey.toBase58();
  proof.pass = Boolean(
    proof.cluster === "devnet" &&
      proof.walletLink.link.linked &&
      proof.signature &&
      proof.receipt?.currency === "SOL" &&
      proof.receipt?.feeLamports > 0 &&
      proof.usdcReceipt?.currency === "USDC" &&
      proof.usdcReceipt?.feeUsdcUnits > 0 &&
      proof.royalty?.pass &&
      proof.audit.runtime.pass &&
      proof.audit.static.pass &&
      proof.snapshotCosmetics?.carapace?.skinId === "abyss-ember" &&
      proof.snapshotCosmetics?.droneBay?.skinId === "reef-jade" &&
      proof.snapshotCosmetics?.drone?.skinId === "violet-pulse" &&
      proof.snapshotCosmetics?.cargoPod?.skinId === "amber-hold" &&
      proof.snapshotCosmetics?.station?.skinId === "trench-lantern" &&
      proof.signatureReuseRejected &&
      proof.screenshots?.ok,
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
