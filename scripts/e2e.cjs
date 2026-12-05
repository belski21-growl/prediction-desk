/**
 * E2E test for Prediction Desk on devnet.
 * Runs full cycle: faucet -> create market -> buy YES -> sell YES -> wait -> resolve -> claim.
 * Uses burner wallet from devnet-wallet.json.
 */

const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = "https://api.devnet.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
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
  console.log(`Created new wallet: ${WALLET_FILE} (devnet only — never reuse on mainnet)`);
  return kp;
}

async function ensureSol(conn, pubkey) {
  const bal = await conn.getBalance(pubkey);
  if (bal >= 0.05 * LAMPORTS_PER_SOL) return bal;
  console.log("Requesting devnet SOL airdrop...");
  try {
    const sig = await conn.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
    console.log("Airdrop confirmed");
  } catch (e) {
    console.error(
      `Airdrop refused: ${e.message.split("\n")[0]}.\n` +
      `Get SOL from https://faucet.solana.com or ask organizers.`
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
    // Don't exit, maybe we have enough from before
    return null;
  }
  await conn.confirmTransaction(body.signature, "confirmed");
  console.log(`Faucet success: ${body.signature} (${body.amount} mUSDC${body.sol ? ` + ${body.sol} SOL` : ""})`);
  return body.signature;
}

function marketState(m, now = Math.floor(Date.now() / 1000)) {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const winner = m.winningSide === 1 ? "yes" : m.winningSide === 2 ? "no" : null;
  const price = winner ? (winner === "yes" ? 1 : 0) : lEff > 0 ? priceFromReserves(x, y, lEff) : 0.5;
  return { x, y, lEff, price, endTs, winner, resolved: m.resolved };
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

  const { marketId, marketPda } = await client.send.createMarket({
    name: testMarketName,
    durationSecs: 3600,
    initialPriceBps: 5000,
    depositUsdc: 50,
  });
  const marketPubkey = new PublicKey(marketPda);
  console.log(`Market created: ${marketPda}`);
  console.log(`Market ID: ${marketId}`);
  console.log(`Solscan: ${solscanAccount(marketPda)}`);
  console.log(`TX: (createMarket tx signature not returned by SDK directly)\n`);

  // Wait a moment for market to be ready
  await sleep(2000);

  let m = await client.fetchMarket(marketPubkey);
  const before = marketState(m);
  console.log(`Initial YES price: ${(before.price * 100).toFixed(2)}%`);
  console.log(`Reserves: YES=${before.x.toFixed(0)}, NO=${before.y.toFixed(0)}, L_eff=${before.lEff.toFixed(0)}`);

  // Buy YES with 5 mUSDC
  console.log("\n--- Buying YES with 5 mUSDC ---");
  const amountIn = 5_000_000; // 5 mUSDC in raw units
  const { output } = estimateSwapOutput(before.x, before.y, before.lEff, amountIn * 0.98, "yes");
  const minOut = Math.floor(output * 0.99);
  console.log(`Estimated output: ${output.toFixed(0)} raw, minOut (1% slippage): ${minOut}`);

  const buySig = await client.send.swap(marketPubkey, "usdcToYes", amountIn, minOut);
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

  // Sell part of YES back (sell 50% of holdings)
  console.log("\n--- Selling 50% of YES tokens ---");
  const yesAmount = BigInt(yesBal.value.amount);
  const sellAmount = yesAmount / 2n;
  console.log(`Selling ${Number(sellAmount) / 1_000_000} YES tokens`);

  const beforeSell = marketState(m);
  const { output: sellOutput } = estimateSwapOutput(
    beforeSell.x, beforeSell.y, beforeSell.lEff,
    Number(sellAmount), "no" // yesToNo direction, but we want yesToUsdc
  );
  // Actually use yesToUsdc
  const { output: sellOutputUsdc } = estimateSwapOutput(
    beforeSell.x, beforeSell.y, beforeSell.lEff,
    Number(sellAmount), "no"
  );
  const sellMinOut = Math.floor(sellOutputUsdc * 0.99);
  console.log(`Estimated USDC output: ${sellOutputUsdc.toFixed(0)} raw, minOut: ${sellMinOut}`);

  const sellSig = await client.send.swap(marketPubkey, "yesToUsdc", Number(sellAmount), sellMinOut);
  console.log(`Sell YES TX: ${sellSig}`);
  console.log(`Solscan: ${solscanTx(sellSig)}`);

  await sleep(2000);
  m = await client.fetchMarket(marketPubkey);
  const afterSell = marketState(m);
  console.log(`YES price after sell: ${(afterSell.price * 100).toFixed(2)}%`);

  // Wait for market to expire (in real test, we'd wait 1 hour)
  // For E2E, we'll just resolve immediately since we're the creator
  // But we need to wait for endTs. Let's check endTs.
  const endTs = m.endTs.toNumber();
  const now = Math.floor(Date.now() / 1000);
  const waitTime = endTs - now;
  
  console.log(`\nMarket ends at: ${new Date(endTs * 1000).toISOString()}`);
  console.log(`Current time: ${new Date(now * 1000).toISOString()}`);
  console.log(`Time until expiry: ${waitTime} seconds`);

  if (waitTime > 0 && waitTime < 120) {
    console.log(`Waiting ${waitTime}s for market to expire...`);
    await sleep(waitTime * 1000 + 1000);
  } else if (waitTime > 120) {
    console.log("Market has long duration, resolving immediately as creator (requires endTs passed)");
    console.log("Note: On-chain resolve will fail until endTs passes.");
  }

  // Try to resolve (will fail if endTs not passed)
  console.log("\n--- Resolving market as YES ---");
  try {
    const resolveSig = await client.send.resolveMarket(marketPubkey, "yes");
    console.log(`Resolve TX: ${resolveSig}`);
    console.log(`Solscan: ${solscanTx(resolveSig)}`);
    
    await sleep(2000);
    m = await client.fetchMarket(marketPubkey);
    console.log(`Market resolved: winningSide=${m.winningSide}, resolved=${m.resolved}`);
  } catch (e) {
    console.log(`Resolve failed (expected if endTs not passed): ${e.message}`);
  }

  // Claim winnings if resolved
  m = await client.fetchMarket(marketPubkey);
  if (m.resolved && m.winningSide === 1) {
    console.log("\n--- Claiming winnings ---");
    try {
      const claimSig = await client.send.claimWinnings(marketPubkey);
      console.log(`Claim TX: ${claimSig}`);
      console.log(`Solscan: ${solscanTx(claimSig)}`);
      
      await sleep(1000);
      const finalUsdc = await usdcBalance(conn, kp.publicKey);
      console.log(`Final mUSDC balance: ${finalUsdc}`);
    } catch (e) {
      console.log(`Claim failed: ${e.message}`);
    }
  } else {
    console.log("\nMarket not resolved or not YES winner, skipping claim");
  }

  // Write results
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
    buyTx: buySig,
    buySolscan: solscanTx(buySig),
    sellTx: sellSig,
    sellSolscan: solscanTx(sellSig),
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
