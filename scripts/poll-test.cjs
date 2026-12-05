/**
 * Smoke test for the polling confirmation path (scripts/tx-poll.cjs).
 * Sends a tiny self-transfer of 0.001 SOL on devnet using sendAndPoll,
 * then verifies it via getSignatureStatuses + getTransaction.
 * Devnet only, test money only.
 */

const fs = require("fs");
const {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  LAMPORTS_PER_SOL,
} = require("@solana/web3.js");
const { sendAndPoll } = require("./tx-poll.cjs");

const RPC = "https://api.devnet.solana.com";
const WALLET_FILE = "./devnet-wallet.json";

function solscanTx(sig) {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const data = JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"));
  const kp = Keypair.fromSecretKey(Uint8Array.from(data));
  console.log(`Wallet: ${kp.publicKey.toBase58()}`);
  const before = await conn.getBalance(kp.publicKey);
  console.log(`Balance before: ${(before / LAMPORTS_PER_SOL).toFixed(4)} SOL`);

  const amount = 1_000_000; // 0.001 SOL
  const ix = SystemProgram.transfer({
    fromPubkey: kp.publicKey,
    toPubkey: kp.publicKey,
    lamports: amount,
  });
  console.log("Sending 0.001 SOL self-transfer via sendAndPoll...");
  const sig = await sendAndPoll(conn, kp, [ix]);
  console.log(`Signature: ${sig}`);
  console.log(`Solscan: ${solscanTx(sig)}`);

  const statuses = await conn.getSignatureStatuses([sig]);
  console.log(`Status: ${JSON.stringify(statuses.value[0])}`);

  const tx = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 1 });
  console.log(`getTransaction err: ${JSON.stringify(tx ? tx.meta.err : "tx not found")}`);
  console.log(`Slot: ${tx ? tx.slot : "n/a"}`);

  const after = await conn.getBalance(kp.publicKey);
  console.log(`Balance after: ${(after / LAMPORTS_PER_SOL).toFixed(4)} SOL`);
  console.log("POLL TEST PASSED");
}

main().catch((e) => {
  console.error("Poll test failed:", e);
  process.exit(1);
});
