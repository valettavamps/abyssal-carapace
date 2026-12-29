import { decodeBase58, encodeBase58 } from "@abyssal/shared";

const PDA_MARKER = new TextEncoder().encode("ProgramDerivedAddress");
const P = (1n << 255n) - 19n;
const D = mod(-121665n * modInv(121666n, P), P);

export async function findProgramAddress(seeds: Uint8Array[], programId: string): Promise<string> {
  const programBytes = decodeBase58(programId);
  for (let bump = 255; bump >= 0; bump -= 1) {
    const data = concat([...seeds, Uint8Array.of(bump), programBytes, PDA_MARKER]);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
    if (!isOnCurve(hash)) return encodeBase58(hash);
  }
  throw new Error("Unable to find a viable program address");
}

export function isOnCurve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false;
  const copy = bytes.slice();
  copy[31] = copy[31]! & 0x7f;
  const y = decodeLittleEndian(copy);
  if (y >= P) return false;
  const y2 = mod(y * y, P);
  const u = mod(y2 - 1n, P);
  const v = mod(D * y2 + 1n, P);
  const x2 = mod(u * modInv(v, P), P);
  if (x2 === 0n) return true;
  return modPow(x2, (P - 1n) / 2n, P) === 1n;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function decodeLittleEndian(bytes: Uint8Array): bigint {
  let value = 0n;
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    value = (value << 8n) + BigInt(bytes[i]!);
  }
  return value;
}

function mod(value: bigint, modulus: bigint): bigint {
  const result = value % modulus;
  return result >= 0n ? result : result + modulus;
}

function modPow(base: bigint, exp: bigint, modulus: bigint): bigint {
  let result = 1n;
  let b = mod(base, modulus);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = mod(result * b, modulus);
    b = mod(b * b, modulus);
    e >>= 1n;
  }
  return result;
}

function modInv(value: bigint, modulus: bigint): bigint {
  return modPow(mod(value, modulus), modulus - 2n, modulus);
}
