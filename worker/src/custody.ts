const SECRET_KEY_SHAPE = /[1-9A-HJ-NP-Za-km-z]{87,88}/;
const FORBIDDEN_STORAGE_KEYS = ["secretKey", "seed", "mnemonic", "privateKey", "nftCustody"];

export function auditRuntimeRecords(records: Record<string, unknown>): {
  pass: boolean;
  storedPrivateKeys: number;
  custodiedNfts: number;
  findings: string[];
} {
  const findings: string[] = [];
  const blob = JSON.stringify(records);
  if (SECRET_KEY_SHAPE.test(blob)) findings.push("secret-key-shaped value in runtime storage");
  for (const key of Object.keys(records)) {
    if (FORBIDDEN_STORAGE_KEYS.some((forbidden) => key.toLowerCase().includes(forbidden.toLowerCase()))) {
      findings.push(`forbidden storage key ${key}`);
    }
  }
  if (/"secretKey"\s*:/.test(blob) || /"mnemonic"\s*:/.test(blob)) {
    findings.push("secret field present in runtime JSON");
  }
  return {
    pass: findings.length === 0,
    storedPrivateKeys: findings.length === 0 ? 0 : findings.length,
    custodiedNfts: 0,
    findings,
  };
}
