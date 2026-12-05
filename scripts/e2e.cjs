/**
 * E2E test for Prediction Desk on devnet.
 * Full cycle: faucet -> create market -> buy YES -> sell half of YES ->
 * wait until endTs -> resolve YES -> claim winnings.
 * Uses burner wallet from devnet-wallet.json. Devnet only, test money only.
 * NOTE: with the 3600s test-market duration this run takes about 1 hour
 * (it waits for endTs so resolve + claim can run on-chain). Run detached.
 */

const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { marketState, quoteSwap, minOutput } = require("./pm-amm-quote.cjs");

const RPC = "https://api.devnet.solana.com";
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = "./devnet-wallet.json";
const RESULTS_FILE = "./e2e-results.json";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadOrCreateWallet() {
  if (fs.existsSync(WALLET_FILE)) {
    const data = JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"));
    console.log(`Loaded wallet from ${WALLET_FILE}`);
    return Keypair.fromSecretKey(Uint8Array.from(data));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(WALLET_FILE, JSON.stringify(Array.from(kp.secretKey)));
  console.log(`Created new wallet: ${WALLET_FILE} (devnet only - never reuse on mainnet)`);
  return kp;
}

async function ensureSol(conn, pubkey) {
  const bal = await conn.getBalance(pubkey);
  if (bal >= 0.2 * LAMPORTS_PER_SOL) return bal;
  console.log("Requesting devnet SOL airdrop...");
  try {
    const sig = await conn.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
    console.log("Airdrop confirmed");
  } catch (e) {
    console.error(
      `Airdrop refused: ${e.message.split("\n")[0]}.\n` +
      `Get SOL from https://faucet.solana.com (paste the wallet address) ` +
      `or wait for the pm-AMM faucet SOL reserve to refill, then re-run.`
    );
    process.exit(1);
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
    console.log(`Already have ${bal} mUSDC, skipping faucet`);
    return null;
  }
  console.log("Claiming 1,000 mUSDC from faucet...");
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: owner.toBase58() }),
  });
  const body = await res.json();
  if (!res.ok) {
    console.error(`Faucet ${res.status}: ${body.error}`);
    return null;
  }
  await conn.confirmTransaction(body.signature, "confirmed");
  console.log(`Faucet success: ${body.signature} (${body.amount} mUSDC${body.sol ? ` + ${body.sol} SOL` : ""})`);
  return body.signature;
}

function solscanTx(sig) {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

function solscanAccount(addr) {
  return `https://solscan.io/account/${addr}?cluster=devnet`;
}

async function main() {
  console.log("=== Prediction Desk E2E Test ===\n");

  const conn = new Connection(RPC, "confirmed");
  const kp = loadOrCreateWallet();
  console.log(`Wallet: ${kp.publicKey.toBase58()}`);
  console.log(`Solscan: ${solscanAccount(kp.publicKey.toBase58())}\n`);

  await ensureSol(conn, kp.publicKey);
  const faucetSig = await claimFaucet(conn, kp.publicKey);

  const solBal = await conn.getBalance(kp.publicKey);
  const usdcBal = await usdcBalance(conn, kp.publicKey);
  console.log(`Balance: ${(solBal / LAMPORTS_PER_SOL).toFixed(4)} SOL, ${usdcBal} mUSDC\n`);

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  // Create a short test market (1 hour duration)
  const testMarketName = `E2E-TEST ${new Date().toISOString().slice(0, 16)}`;
  console.log(`Creating market: "${testMarketName}"`);
  console.log("Duration: 3600s (1 hour), Initial price: 50%, Liquidity: 50 mUSDC");

  const { marketId, marketPda, signature: createSig } = await client.send.createMarket({
    name: testMarketName,
    durationSecs: 3600,
    initialPriceBps: 5000,
    depositUsdc: 50,
  });
  const marketPubkey = new PublicKey(marketPda);
  console.log(`Market created: ${marketPda}`);
  console.log(`Market ID: ${marketId}`);
  console.log(`Create TX: ${createSig}`);
  console.log(`Solscan: ${solscanAccount(marketPda)}\n`);

  await sleep(2000);

  let m = await client.fetchMarket(marketPubkey);
  const before = marketState(m);
  console.log(`Initial YES price: ${(before.price * 100).toFixed(2)}%`);
  console.log(`Reserves: YES=${before.x.toFixed(0)}, NO=${before.y.toFixed(0)}, L_eff=${before.lEff.toFixed(0)}`);

  // Buy YES with 5 mUSDC (exact quote, 1% slippage)
  console.log("\n--- Buying YES with 5 mUSDC ---");
  const amountIn = 5_000_000; // 5 mUSDC in raw units
  const buyQuote = quoteSwap(m, "usdcToYes", amountIn);
  const buyMinOut = minOutput(buyQuote);
  console.log(`Quote: out=${buyQuote.out} raw, fee=${buyQuote.fee} raw, minOut=${buyMinOut}`);

  const buySig = await client.send.swap(marketPubkey, "usdcToYes", amountIn, buyMinOut);
  console.log(`Buy YES TX: ${buySig}`);
  console.log(`Solscan: ${solscanTx(buySig)}`);

  await sleep(2000);
  m = await client.fetchMarket(marketPubkey);
  const afterBuy = marketState(m);
  console.log(`YES price after buy: ${(afterBuy.price * 100).toFixed(2)}%`);

  // Check YES token balance
  const yesMint = client.yesMint(marketPubkey);
  const yesAta = getAssociatedTokenAddressSync(yesMint, kp.publicKey);
  const yesBal = await conn.getTokenAccountBalance(yesAta);
  console.log(`YES balance: ${yesBal.value.uiAmountString}`);

  // Sell half of YES back (exact quote, 1% slippage)
  console.log("\n--- Selling 50% of YES tokens ---");
  const yesAmount = BigInt(yesBal.value.amount);
  const sellAmount = Number(yesAmount / 2n);
  console.log(`Selling ${sellAmount / 1_000_000} YES tokens`);
  const sellQuote = quoteSwap(m, "yesToUsdc", sellAmount);
  const sellMinOut = minOutput(sellQuote);
  console.log(`Quote: out=${sellQuote.out} raw, fee=${sellQuote.fee} raw, minOut=${sellMinOut}`);

  const sellSig = await client.send.swap(marketPubkey, "yesToUsdc", sellAmount, sellMinOut);
  console.log(`Sell YES TX: ${sellSig}`);
  console.log(`Solscan: ${solscanTx(sellSig)}`);

  await sleep(2000);
  m = await client.fetchMarket(marketPubkey);
  const afterSell = marketState(m);
  console.log(`YES price after sell: ${(afterSell.price * 100).toFixed(2)}%`);

  // Wait until endTs so the market can be resolved on-chain
  const endTs = m.endTs.toNumber();
  console.log(`\nMarket ends at: ${new Date(endTs * 1000).toISOString()}`);
  while (true) {
    const now = Math.floor(Date.now() / 1000);
    const left = endTs - now;
    if (left <= 0) break;
    console.log(`Waiting for expiry: ${left}s left...`);
    await sleep(Math.min(left, 60) * 1000);
  }
  console.log("Market expired, resolving as YES...");

  // Resolve as YES (we are the creator/authority)
  console.log("\n--- Resolving market as YES ---");
  const resolveSig = await client.send.resolveMarket(marketPubkey, "yes");
  console.log(`Resolve TX: ${resolveSig}`);
  console.log(`Solscan: ${solscanTx(resolveSig)}`);

  await sleep(2000);
  m = await client.fetchMarket(marketPubkey);
  console.log(`Market resolved: winningSide=${m.winningSide}, resolved=${m.resolved}`);
  if (!m.resolved || m.winningSide !== 1) throw new Error("resolve did not stick");

  // Claim winnings (1 mUSDC per winning YES token left)
  console.log("\n--- Claiming winnings ---");
  const claimSig = await client.send.claimWinnings(marketPubkey);
  console.log(`Claim TX: ${claimSig}`);
  console.log(`Solscan: ${solscanTx(claimSig)}`);

  await sleep(2000);
  const finalUsdc = await usdcBalance(conn, kp.publicKey);
  console.log(`Final mUSDC balance: ${finalUsdc}`);

  const results = {
    wallet: kp.publicKey.toBase58(),
    walletSolscan: solscanAccount(kp.publicKey.toBase58()),
    faucetTx: faucetSig,
    market: {
      name: testMarketName,
      marketId,
      marketPda,
      solscan: solscanAccount(marketPda),
    },
    createTx: createSig,
    createSolscan: solscanTx(createSig),
    buyTx: buySig,
    buySolscan: solscanTx(buySig),
    sellTx: sellSig,
    sellSolscan: solscanTx(sellSig),
    resolveTx: resolveSig,
    resolveSolscan: solscanTx(resolveSig),
    claimTx: claimSig,
    claimSolscan: solscanTx(claimSig),
    finalUsdc,
    timestamp: new Date().toISOString(),
  };

  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
  console.log(`\nResults written to ${RESULTS_FILE}`);
  console.log("\n=== E2E Test Complete ===");
}

main().catch((e) => {
  console.error("E2E failed:", e);
  process.exit(1);
});
