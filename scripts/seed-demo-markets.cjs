/**
 * Seed the two demo markets for Prediction Desk.
 * 1. Patoshi (Satoshi) wallets move before Dec 31, 2026
 * 2. BTC close above $50,000 on Dec 8, 2026
 * Each: 50 mUSDC liquidity, 50% initial price, then buy YES with 5 mUSDC.
 * Both markets stay OPEN (never resolved here). Devnet only, test money only.
 *
 * Confirmation is polling-based (scripts/tx-poll.cjs): WebSocket
 * confirmation is broken from this VM, so every send goes through
 * instruction builders + sendRawTransaction + getSignatureStatuses polling.
 * Idempotent: markets whose on-chain name already exists under our wallet
 * are skipped, never duplicated.
 */

const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync, getMint } = require("@solana/spl-token");
const { PmAmmClient, CU, PROTOCOL_DAO, decodeName, randomU48 } = require("@pm-amm/sdk");
const { marketState, quoteSwap, minOutput } = require("./pm-amm-quote.cjs");
const { confirmSignature, sendAndPoll, ensureAtaIxs } = require("./tx-poll.cjs");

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
  if (bal >= 0.2 * LAMPORTS_PER_SOL) return bal;
  console.log("Requesting devnet SOL airdrop...");
  try {
    const sig = await conn.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL);
    await confirmSignature(conn, sig);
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
  if (bal >= 110) {
    console.log(`Already have ${bal} mUSDC`);
    return null;
  }
  console.log("Claiming faucet...");
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: owner.toBase58() }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Faucet ${res.status}: ${body.error}`);
  await confirmSignature(conn, body.signature);
  console.log(`Faucet: ${body.signature} (${body.amount} mUSDC${body.sol ? ` + ${body.sol} SOL` : ""})`);
  return body.signature;
}

function solscanTx(sig) {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

function solscanAccount(addr) {
  return `https://solscan.io/account/${addr}?cluster=devnet`;
}

/** Mirror of SDK send.createMarket, but via ix builders + polling send. */
async function createMarketPoll(conn, kp, client, name, durationSecs, initialPriceBps, depositUsdc) {
  const authority = kp.publicKey;
  const marketId = randomU48();
  const market = client.marketPda(marketId);
  const endTs = Math.floor(Date.now() / 1000) + durationSecs;
  const ixs = [
    await client.ix.initializeMarket({
      authority,
      marketId,
      endTs,
      name,
      initialPriceBps,
      collateralMint: USDC_MINT,
    }),
  ];
  if (depositUsdc && depositUsdc > 0) {
    const decimals = (await getMint(conn, USDC_MINT)).decimals;
    ixs.push(...(await ensureAtaIxs(conn, authority, authority, USDC_MINT)));
    ixs.push(
      await client.ix.depositLiquidity({
        signer: authority,
        market,
        amount: Math.floor(depositUsdc * 10 ** decimals),
        collateralMint: USDC_MINT,
      })
    );
  }
  const signature = await sendAndPoll(conn, kp, ixs, { computeUnits: CU.HEAVY });
  return { marketId, marketPda: market.toBase58(), signature };
}

/** Mirror of SDK send.swap, but via ix builders + polling send. */
async function swapPoll(conn, kp, client, market, direction, amountIn, minOut) {
  const signer = kp.publicKey;
  const m = await client.fetchMarket(market);
  if (!m) throw new Error("swap: market not found");
  const authority = m.authority;
  const collateralMint = m.collateralMint;
  const pre = [];
  for (const mint of [client.yesMint(market), client.noMint(market), collateralMint]) {
    pre.push(...(await ensureAtaIxs(conn, signer, signer, mint)));
  }
  pre.push(...(await ensureAtaIxs(conn, signer, PROTOCOL_DAO, collateralMint, true)));
  if (!authority.equals(signer)) {
    pre.push(...(await ensureAtaIxs(conn, signer, authority, collateralMint, true)));
  }
  const ix = await client.ix.swap({
    signer,
    market,
    direction,
    amountIn,
    minOutput: minOut,
    creatorAuthority: authority,
    collateralMint,
  });
  return sendAndPoll(conn, kp, [...pre, ix], { computeUnits: CU.HEAVY });
}

async function createAndBuyYes(conn, kp, client, name, endTs, liquidityUsdc = 50, buyAmountUsdc = 5) {
  console.log(`\n--- Creating market: ${name} ---`);
  const durationSecs = Math.max(endTs - Math.floor(Date.now() / 1000), 300);
  console.log(`Duration: ${durationSecs}s, Liquidity: ${liquidityUsdc} mUSDC, Price: 50%`);

  const { marketId, marketPda, signature: createSig } = await createMarketPoll(
    conn, kp, client, name, durationSecs, 5000, liquidityUsdc
  );
  const marketPubkey = new PublicKey(marketPda);
  console.log(`Market created: ${marketPda} (ID: ${marketId})`);
  console.log(`Create TX: ${createSig}`);
  console.log(`Solscan: ${solscanAccount(marketPda)}`);

  await sleep(2000);

  const m = await client.fetchMarket(marketPubkey);
  const before = marketState(m);
  console.log(`Initial YES price: ${(before.price * 100).toFixed(2)}%`);

  // Buy YES (exact quote, 1% slippage)
  console.log(`Buying YES with ${buyAmountUsdc} mUSDC...`);
  const amountIn = buyAmountUsdc * 1_000_000;
  const q = quoteSwap(m, "usdcToYes", amountIn);
  const minOut = minOutput(q);
  console.log(`Quote: out=${q.out} raw, fee=${q.fee} raw, minOut=${minOut}`);

  const buySig = await swapPoll(conn, kp, client, marketPubkey, "usdcToYes", amountIn, minOut);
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
    createTx: createSig,
    createSolscan: solscanTx(createSig),
    buyTx: buySig,
    buySolscan: solscanTx(buySig),
    initialPrice: before.price,
    priceAfterBuy: afterState.price,
  };
}

/** Find our existing markets by on-chain name, to skip duplicates. */
async function findExistingMarkets(client, owner) {
  const all = await client.fetchAllMarkets();
  const byName = new Map();
  for (const { publicKey, account } of all) {
    if (!account.authority.equals(owner)) continue;
    byName.set(decodeName(account.name), {
      marketId: account.marketId.toNumber(),
      marketPda: publicKey.toBase58(),
    });
  }
  return byName;
}

async function main() {
  console.log("=== Seeding Demo Markets ===\n");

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

  // Demo Market 1: Patoshi (Satoshi) wallets move before Dec 31, 2026
  // On-chain name: "Will Patoshi (Satoshi) wallets move before Dec 31, 2026?"
  // Ends: 2026-12-31T23:59:00Z
  const patoshiEndTs = Math.floor(new Date("2026-12-31T23:59:00Z").getTime() / 1000);
  const patoshiName = "Will Patoshi (Satoshi) wallets move before Dec 31, 2026?";

  // Demo Market 2: BTC close above $50,000 on Dec 8, 2026
  // Ends: 2026-12-08T23:59:00Z
  const btcEndTs = Math.floor(new Date("2026-12-08T23:59:00Z").getTime() / 1000);
  const btcName = "Will BTC close above $50,000 on Dec 8, 2026?";

  const existing = await findExistingMarkets(client, kp.publicKey);
  console.log(`Found ${existing.size} existing market(s) owned by this wallet.`);

  const results = {
    wallet: kp.publicKey.toBase58(),
    walletSolscan: solscanAccount(kp.publicKey.toBase58()),
    faucetTx: faucetSig,
    timestamp: new Date().toISOString(),
    markets: [],
  };

  async function seedOne(id, fullQuestion, onChainName, endDate, endTs, resolutionRule) {
    const hit = existing.get(onChainName);
    if (hit) {
      console.log(`\n--- Skipping (already exists): ${onChainName} ---`);
      console.log(`Existing market: ${hit.marketPda} (ID: ${hit.marketId})`);
      results.markets.push({
        id,
        fullQuestion,
        onChainName,
        endDate,
        endTs,
        resolutionRule,
        marketId: hit.marketId,
        marketPda: hit.marketPda,
        marketPubkey: hit.marketPda,
        createTx: null,
        createSolscan: null,
        buyTx: null,
        buySolscan: null,
        skipped: true,
        marketSolscan: solscanAccount(hit.marketPda),
      });
      return;
    }
    const m = await createAndBuyYes(conn, kp, client, onChainName, endTs, 50, 5);
    results.markets.push({
      id,
      fullQuestion,
      onChainName,
      endDate,
      endTs,
      resolutionRule,
      ...m,
      marketSolscan: solscanAccount(m.marketPda),
    });
  }

  // Seed Market 1
  await seedOne(
    "patoshi",
    "Will coins from Satoshi-attributed (Patoshi pattern) wallets move before Dec 31, 2026?",
    patoshiName,
    "2026-12-31T23:59:00Z",
    patoshiEndTs,
    "YES if a transaction spends coins from an address in the published Patoshi pattern list (Arkham published Satoshi entity list, cross-checked on-chain via a block explorer) before the deadline; NO if none. Arkham labels alone are NOT the sole source. Resolution is manual by the market creator (pm-AMM design, no oracle)."
  );

  // Seed Market 2
  await seedOne(
    "btc50k",
    "Will BTC close above $50,000 on Dec 8, 2026?",
    btcName,
    "2026-12-08T23:59:00Z",
    btcEndTs,
    "Daily closing price of BTC/USD on CoinGecko for Dec 8, 2026 (UTC). Manual resolution by the market creator."
  );

  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
  console.log(`\n=== Demo Markets Seeded ===`);
  console.log(`Results written to ${RESULTS_FILE}`);
  console.log("\nDemo Markets:");
  results.markets.forEach((m, i) => {
    console.log(`\n${i + 1}. ${m.fullQuestion}`);
    console.log(`   On-chain: ${m.onChainName}`);
    console.log(`   PDA: ${m.marketPda}`);
    console.log(`   Market ID: ${m.marketId}`);
    console.log(`   Create TX: ${m.createTx}`);
    console.log(`   Buy TX: ${m.buyTx}`);
    console.log(`   Solscan: ${m.marketSolscan}`);
  });
}

main().catch((e) => {
  console.error("Seed failed:", e);
  process.exit(1);
});
