/**
 * Seed the two demo markets for Prediction Desk.
 * 1. Patoshi (Satoshi) wallets move before Dec 31, 2026
 * 2. BTC close above $50,000 on Dec 8, 2026
 * Each: 50 mUSDC liquidity, 50% initial price, then buy YES with 5 mUSDC.
 */

const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = "https://api.devnet.solana.com";
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = "./devnet-wallet.json";
const RESULTS_FILE = "./demo-markets.json";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadOrCreateWallet() {
  if (fs.existsSync(WALLET_FILE)) {
    const data = JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"));
    console.log(`Loaded wallet from ${WALLET_FILE}`);
    return Keypair.fromSecretKey(Uint8Array.from(data));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(WALLET_FILE, JSON.stringify(Array.from(kp.secretKey)));
  console.log(`Created new wallet: ${WALLET_FILE}`);
  return kp;
}

async function ensureSol(conn, pubkey) {
  const bal = await conn.getBalance(pubkey);
  if (bal >= 0.05 * LAMPORTS_PER_SOL) return bal;
  console.log("Requesting devnet SOL airdrop...");
  try {
    const sig = await conn.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
  } catch (e) {
    console.error("Airdrop failed, continuing anyway...");
  }
  return conn.getBalance(pubkey);
}

async function usdcBalance(conn, owner) {
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  try {
    return Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  } catch {
    return 0;
  }
}

async function claimFaucet(conn, owner) {
  const bal = await usdcBalance(conn, owner);
  if (bal >= 50) {
    console.log(`Already have ${bal} mUSDC`);
    return;
  }
  console.log("Claiming faucet...");
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: owner.toBase58() }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Faucet ${res.status}: ${body.error}`);
  await conn.confirmTransaction(body.signature, "confirmed");
  console.log(`Faucet: ${body.signature} (${body.amount} mUSDC)`);
}

function marketState(m, now = Math.floor(Date.now() / 1000)) {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const price = lEff > 0 ? priceFromReserves(x, y, lEff) : 0.5;
  return { x, y, lEff, price, endTs };
}

function solscanTx(sig) {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

function solscanAccount(addr) {
  return `https://solscan.io/account/${addr}?cluster=devnet`;
}

async function createAndBuyYes(client, marketPubkey, name, endTs, liquidityUsdc = 50, buyAmountUsdc = 5) {
  console.log(`\n--- Creating market: ${name} ---`);
  const durationSecs = Math.max(endTs - Math.floor(Date.now() / 1000), 300);
  console.log(`Duration: ${durationSecs}s, Liquidity: ${liquidityUsdc} mUSDC, Price: 50%`);

  const { marketId, marketPda } = await client.send.createMarket({
    name,
    durationSecs,
    initialPriceBps: 5000,
    depositUsdc: liquidityUsdc,
  });
  console.log(`Market created: ${marketPda} (ID: ${marketId})`);
  console.log(`Solscan: ${solscanAccount(marketPda)}`);

  await sleep(2000);

  const m = await client.fetchMarket(marketPubkey);
  const before = marketState(m);
  console.log(`Initial YES price: ${(before.price * 100).toFixed(2)}%`);

  // Buy YES
  console.log(`Buying YES with ${buyAmountUsdc} mUSDC...`);
  const amountIn = buyAmountUsdc * 1_000_000;
  const { output } = estimateSwapOutput(before.x, before.y, before.lEff, amountIn * 0.98, "yes");
  const minOut = Math.floor(output * 0.99);
  
  const buySig = await client.send.swap(marketPubkey, "usdcToYes", amountIn, minOut);
  console.log(`Buy YES TX: ${buySig}`);
  console.log(`Solscan: ${solscanTx(buySig)}`);

  await sleep(2000);

  const after = await client.fetchMarket(marketPubkey);
  const afterState = marketState(after);
  console.log(`YES price after buy: ${(afterState.price * 100).toFixed(2)}%`);

  return {
    marketId,
    marketPda,
    marketPubkey: marketPubkey.toBase58(),
    createTx: "createMarket (signature not directly returned)",
    buyTx: buySig,
    buySolscan: solscanTx(buySig),
    initialPrice: before.price,
    priceAfterBuy: afterState.price,
  };
}

async function main() {
  console.log("=== Seeding Demo Markets ===\n");

  const conn = new Connection(RPC, "confirmed");
  const kp = loadOrCreateWallet();
  console.log(`Wallet: ${kp.publicKey.toBase58()}`);
  console.log(`Solscan: ${solscanAccount(kp.publicKey.toBase58())}\n`);

  await ensureSol(conn, kp.publicKey);
  await claimFaucet(conn, kp.publicKey);

  const solBal = await conn.getBalance(kp.publicKey);
  const usdcBal = await usdcBalance(conn, kp.publicKey);
  console.log(`Balance: ${(solBal / LAMPORTS_PER_SOL).toFixed(4)} SOL, ${usdcBal} mUSDC\n`);

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  // Demo Market 1: Patoshi (Satoshi) wallets move before Dec 31, 2026
  // On-chain name: "Will Patoshi (Satoshi) wallets move before Dec 31, 2026?"
  // Ends: 2026-12-31T23:59:00Z
  const patoshiEndTs = Math.floor(new Date("2026-12-31T23:59:00Z").getTime() / 1000);
  const patoshiName = "Will Patoshi (Satoshi) wallets move before Dec 31, 2026?";
  
  // Demo Market 2: BTC close above $50,000 on Dec 8, 2026
  // Ends: 2026-12-08T23:59:00Z
  const btcEndTs = Math.floor(new Date("2026-12-08T23:59:00Z").getTime() / 1000);
  const btcName = "Will BTC close above $50,000 on Dec 8, 2026?";

  const results = {
    wallet: kp.publicKey.toBase58(),
    walletSolscan: solscanAccount(kp.publicKey.toBase58()),
    timestamp: new Date().toISOString(),
    markets: [],
  };

  // Seed Market 1
  const market1Pubkey = new PublicKey("11111111111111111111111111111111"); // placeholder
  const m1 = await createAndBuyYes(client, market1Pubkey, patoshiName, patoshiEndTs, 50, 5);
  // Need to get actual PDA from the create result
  const m1Pubkey = new PublicKey(m1.marketPda);
  results.markets.push({
    id: "patoshi",
    fullQuestion: "Will coins from Satoshi-attributed (Patoshi pattern) wallets move before Dec 31, 2026?",
    onChainName: patoshiName,
    endDate: "2026-12-31T23:59:00Z",
    endTs: patoshiEndTs,
    resolutionRule: "YES if a transaction spends coins from an address in the published Patoshi pattern list (Arkham published Satoshi entity list, cross-checked on-chain via a block explorer) before the deadline; NO if none. Arkham labels alone are NOT the sole source. Resolution is manual by the market creator (pm-AMM design, no oracle).",
    ...m1,
    marketSolscan: solscanAccount(m1.marketPda),
  });

  // Seed Market 2
  const m2 = await createAndBuyYes(client, market1Pubkey, btcName, btcEndTs, 50, 5);
  const m2Pubkey = new PublicKey(m2.marketPda);
  results.markets.push({
    id: "btc50k",
    fullQuestion: "Will BTC close above $50,000 on Dec 8, 2026?",
    onChainName: btcName,
    endDate: "2026-12-08T23:59:00Z",
    endTs: btcEndTs,
    resolutionRule: "Daily closing price of BTC/USD on CoinGecko for Dec 8, 2026 (UTC). Manual resolution by the market creator.",
    ...m2,
    marketSolscan: solscanAccount(m2.marketPda),
  });

  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
  console.log(`\n=== Demo Markets Seeded ===`);
  console.log(`Results written to ${RESULTS_FILE}`);
  console.log("\nDemo Markets:");
  results.markets.forEach((m, i) => {
    console.log(`\n${i + 1}. ${m.fullQuestion}`);
    console.log(`   On-chain: ${m.onChainName}`);
    console.log(`   PDA: ${m.marketPda}`);
    console.log(`   Market ID: ${m.marketId}`);
    console.log(`   Buy TX: ${m.buyTx}`);
    console.log(`   Solscan: ${m.marketSolscan}`);
  });
}

main().catch((e) => {
  console.error("Seed failed:", e);
  process.exit(1);
});
