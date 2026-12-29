import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCAN_DIRS = ["shared/src", "worker/src", "client/src"];
const ROUTE_FILES = ["worker/src/index.ts", "worker/src/PlayerCarrierDO.ts", "worker/src/OceanWorldDO.ts", "worker/src/engine.ts"];
const REQUIRE_PATTERNS = [
  /requireWallet/,
  /connectWallet/,
  /walletRequired\s*[:=]\s*true/,
  /mustConnectWallet/,
  /signTransaction/,
  /verifySignature/,
  /nacl\.sign/,
  /status:\s*402/,
  /HTTP 402/,
  /payment required/i,
  /headers\.get\(\s*["']authorization["']\s*\)/i,
];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (/\.(ts|js|mjs)$/.test(entry.name)) files.push(full);
  }
  return files;
}

export async function runStaticWalletCheck() {
  const hits = [];
  for (const rel of SCAN_DIRS) {
    const files = await walk(path.join(root, rel));
    for (const file of files) {
      const text = await readFile(file, "utf8");
      const lines = text.split("\n");
      lines.forEach((line, index) => {
        for (const pattern of REQUIRE_PATTERNS) {
          if (pattern.test(line)) {
            hits.push({ file: path.relative(root, file), line: index + 1, text: line.trim(), pattern: String(pattern) });
          }
        }
      });
    }
  }

  const routeHits = [];
  for (const rel of ROUTE_FILES) {
    const text = await readFile(path.join(root, rel), "utf8");
    if (/headers\.get\(\s*["']authorization["']\s*\)/i.test(text)) {
      routeHits.push({ file: rel, reason: "route reads an Authorization header" });
    }
    if (/walletRequired\s*[:=]\s*true/.test(text) || /status:\s*402/.test(text)) {
      routeHits.push({ file: rel, reason: "route requires a wallet or payment" });
    }
  }

  const index = await readFile(path.join(root, "worker/src/index.ts"), "utf8");
  const routes = [...index.matchAll(/url\.pathname(?:\.match\()?[^\n]+/g)].map((match) => match[0]);

  return {
    pass: hits.length === 0 && routeHits.length === 0,
    scannedDirs: SCAN_DIRS,
    routeFiles: ROUTE_FILES,
    routes,
    hits,
    routeHits,
    walletCodePresent: false,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = await runStaticWalletCheck();
  console.log(JSON.stringify(result, null, 2));
  if (!result.pass) process.exitCode = 1;
}
