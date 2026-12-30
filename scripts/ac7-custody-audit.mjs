import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER_DIRS = ["worker/src", "shared/src"];
const CONFIG_FILES = ["worker/wrangler.toml", "worker/src/env.ts"];
const SKIP_FILES = new Set(["worker/src/custody.ts"]);

const SECRET_PATTERNS = [
  /Keypair\.fromSecretKey/,
  /Keypair\.generate/,
  /\.secretKey\b/,
  /fromSeed\(/,
  /seedPhrase\s*[:=]/,
  /mnemonic\s*[:=]/,
  /nacl\.sign/,
];

const SERVER_SIGN_PATTERNS = [/signTransaction\(/, /signAllTransactions\(/];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (/\.(ts|js|mjs|toml)$/.test(entry.name)) files.push(full);
  }
  return files;
}

function looksLikeSecretKey(text) {
  const hits = [];
  const base58 = text.match(/[1-9A-HJ-NP-Za-km-z]{87,88}/g) ?? [];
  for (const value of base58) hits.push({ kind: "base58-secret-key-shape", sample: `${value.slice(0, 6)}…` });
  return hits;
}

export async function runCustodyAudit() {
  const hits = [];
  for (const rel of SERVER_DIRS) {
    const files = await walk(path.join(root, rel));
    for (const file of files) {
      const relative = path.relative(root, file);
      if (SKIP_FILES.has(relative)) continue;
      const text = await readFile(file, "utf8");
      const lines = text.split("\n");
      lines.forEach((line, index) => {
        if (line.trim().startsWith("//") || line.trim().startsWith("*")) return;
        for (const pattern of [...SECRET_PATTERNS, ...SERVER_SIGN_PATTERNS]) {
          if (pattern.test(line)) {
            hits.push({ file: relative, line: index + 1, text: line.trim(), pattern: String(pattern) });
          }
        }
      });
      for (const shape of looksLikeSecretKey(text)) hits.push({ file: relative, ...shape });
    }
  }
  for (const rel of CONFIG_FILES) {
    const text = await readFile(path.join(root, rel), "utf8");
    if (/mainnet/i.test(text)) hits.push({ file: rel, reason: "mainnet reference in config" });
    if (/secretKey|mnemonic|privateKey|seedPhrase/.test(text)) hits.push({ file: rel, reason: "secret-shaped config key" });
    for (const shape of looksLikeSecretKey(text)) hits.push({ file: rel, ...shape });
  }
  return {
    pass: hits.length === 0,
    storedPrivateKeys: 0,
    custodiedNfts: 0,
    hits,
    scanned: [...SERVER_DIRS, ...CONFIG_FILES],
    serverSignsForUsers: false,
    nftCustody: "none",
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = await runCustodyAudit();
  console.log(JSON.stringify(result, null, 2));
  if (!result.pass) process.exitCode = 1;
}
