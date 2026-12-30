import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { getActiveWalletSession } from "./wallet-solana.js";

const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export async function payPaintBayFee(playerId: string, mint: string, currency: "SOL" | "USDC") {
  const session = getActiveWalletSession();
  if (!session) throw new Error("Connect Phantom or Solflare before paying the Paint-Bay fee");
  const quoteRes = await fetch(`/api/player/${playerId}/paint-bay/quote`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mint, currency }),
  });
  const quoteBody = await quoteRes.json();
  if (!quoteRes.ok) throw new Error(quoteBody.error ?? "Quote failed");
  const quote = quoteBody.quote as {
    requestId: string;
    amount: number;
    treasury: string;
    memo: string;
    usdcMint: string | null;
  };
  const blockhashRes = await fetch("/api/solana/blockhash");
  const blockhashBody = await blockhashRes.json();
  if (!blockhashRes.ok) throw new Error(blockhashBody.error ?? "Blockhash failed");

  const payer = new PublicKey(session.pubkey);
  const treasury = new PublicKey(quote.treasury);
  const tx = new Transaction({
    feePayer: payer,
    recentBlockhash: blockhashBody.blockhash,
  });
  if (currency === "SOL") {
    tx.add(
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: treasury,
        lamports: quote.amount,
      }),
    );
  } else {
    const {
      createAssociatedTokenAccountIdempotentInstruction,
      createTransferCheckedInstruction,
      getAssociatedTokenAddressSync,
    } = await import("@solana/spl-token");
    const usdcMint = new PublicKey(quote.usdcMint!);
    const source = getAssociatedTokenAddressSync(usdcMint, payer);
    const dest = getAssociatedTokenAddressSync(usdcMint, treasury);
    tx.add(createAssociatedTokenAccountIdempotentInstruction(payer, dest, treasury, usdcMint));
    tx.add(createTransferCheckedInstruction(source, usdcMint, dest, payer, quote.amount, 6));
  }
  tx.add(
    new TransactionInstruction({
      keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
      programId: MEMO_PROGRAM,
      data: Uint8Array.from(new TextEncoder().encode(quote.memo)) as never,
    }),
  );
  const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  const signed = await session.signTransaction(serialized);
  let binary = "";
  for (const byte of signed) binary += String.fromCharCode(byte);
  const sendRes = await fetch("/api/solana/send", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ transaction: btoa(binary) }),
  });
  const sendBody = await sendRes.json();
  if (!sendRes.ok) throw new Error(sendBody.error ?? "Send failed");
  const signature = sendBody.signature as string;
  await waitForConfirmation(signature);
  const activateRes = await fetch(`/api/player/${playerId}/paint-bay/activate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: quote.requestId, signature }),
  });
  const activateBody = await activateRes.json();
  if (!activateRes.ok) throw new Error(activateBody.error ?? "Activation failed");
  return activateBody;
}

async function waitForConfirmation(signature: string): Promise<void> {
  const config = await (await fetch("/api/solana/config")).json();
  const connection = new Connection(config.rpcUrl, "confirmed");
  for (let i = 0; i < 30; i += 1) {
    const status = await connection.getSignatureStatus(signature);
    const value = status.value?.confirmationStatus;
    if (value === "confirmed" || value === "finalized") return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("Timed out waiting for devnet confirmation");
}

export async function fetchOwnedNfts(playerId: string) {
  const res = await fetch(`/api/player/${playerId}/nfts`);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "NFT read failed");
  return body;
}
