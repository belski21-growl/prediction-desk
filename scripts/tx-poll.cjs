/**
 * Polling-based transaction confirmation for Solana devnet scripts.
 *
 * Why: WebSocket (wss) confirmation is broken from this VM (egress proxy
 * EPROTO), so Anchor's sendAndConfirm / conn.confirmTransaction always time
 * out after 30s even when the tx finalizes on chain. Everything here polls
 * getSignatureStatuses over plain HTTPS, no WebSocket anywhere.
 * Devnet only, test money only.
 */

const {
  ComputeBudgetProgram,
  Transaction,
} = require("@solana/web3.js");
const {
  createAssociatedTokenAccountInstruction,
  getAssociatedTokenAddressSync,
} = require("@solana/spl-token");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Poll getSignatureStatuses until the signature is confirmed/finalized.
 * Throws on tx error, throws TimeoutError after timeoutMs (after one final
 * re-check, so a tx that finalized late is not misreported as failed).
 */
async function confirmSignature(conn, signature, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 120000;
  const commitment = opts.commitment ?? "confirmed";
  const pollMs = opts.pollMs ?? 2000;
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const res = await conn.getSignatureStatuses([signature], {
      searchTransactionHistory: false,
    });
    last = res && res.value ? res.value[0] : null;
    if (last) {
      if (last.err) {
        throw new Error(`Transaction failed: ${signature}: ${JSON.stringify(last.err)}`);
      }
      if (last.confirmationStatus === "confirmed" || last.confirmationStatus === "finalized") {
        return last;
      }
    }
    await sleep(pollMs);
  }
  // Final re-check before giving up.
  const res = await conn.getSignatureStatuses([signature], {
    searchTransactionHistory: false,
  });
  last = res && res.value ? res.value[0] : null;
  if (last) {
    if (last.err) {
      throw new Error(`Transaction failed: ${signature}: ${JSON.stringify(last.err)}`);
    }
    if (last.confirmationStatus === "confirmed" || last.confirmationStatus === "finalized") {
      return last;
    }
  }
  throw new Error(
    `Transaction was not confirmed in ${timeoutMs / 1000} seconds: ${signature}`
  );
}

/**
 * Build a legacy transaction from instructions, sign with keypair, send it
 * as raw bytes, then poll until confirmed/finalized. Returns the signature.
 * opts.computeUnits adds a setComputeUnitLimit instruction up front.
 */
async function sendAndPoll(conn, keypair, instructions, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 120000;
  const commitment = opts.commitment ?? "confirmed";
  const { blockhash } = await conn.getLatestBlockhash(commitment);
  const tx = new Transaction();
  if (opts.computeUnits) {
    tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: opts.computeUnits }));
  }
  tx.add(...instructions);
  tx.feePayer = keypair.publicKey;
  tx.recentBlockhash = blockhash;
  tx.sign(keypair);
  const signature = await conn.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
  });
  await confirmSignature(conn, signature, { timeoutMs, commitment });
  return signature;
}

/**
 * ATA create instruction for (owner, mint), only if the ATA does not exist
 * yet. Returns [] or [instruction]. Payer funds the creation.
 */
async function ensureAtaIxs(conn, payer, owner, mint, allowOwnerOffCurve = false) {
  const ata = getAssociatedTokenAddressSync(mint, owner, allowOwnerOffCurve);
  const info = await conn.getAccountInfo(ata);
  if (info) return [];
  return [
    createAssociatedTokenAccountInstruction(
      payer,
      ata,
      owner,
      mint,
      undefined,
      undefined,
      allowOwnerOffCurve
    ),
  ];
}

module.exports = { confirmSignature, sendAndPoll, ensureAtaIxs };
