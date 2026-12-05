# Prediction Desk

A Solana prediction-market MVP built on PREDICT pm-AMM (devnet only). Trade binary YES/NO markets with a Paradigm pm-AMM curve.

## Live Demo

https://belski21-growl.github.io/prediction-desk/

Static build on GitHub Pages (Solana devnet, test money only). Or run locally with `npm run dev` and open http://localhost:5173.

## Setup

```bash
npm install
npm run dev
```

Then open http://localhost:5173 in your browser.

## How to Claim the Faucet

1. Open the app - a burner wallet is automatically created and stored in your browser's localStorage
2. Click "Claim Faucet" in the header - this calls the pm-AMM faucet API
3. You receive 1,000 mUSDC (once per wallet per hour). The faucet also drips 0.2 devnet SOL when its SOL reserve has funds; if the drip returns 0 SOL, get devnet SOL at https://faucet.solana.com (paste your wallet address) before creating markets or trading.
4. Your SOL and mUSDC balances display in the header with a Solscan devnet link

## How pm-AMM is Used

- **Program ID**: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet)
- **Collateral**: mock USDC (mUSDC) mint `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (6 decimals)
- **Market Creation**: `client.send.createMarket()` with name, duration, initial price (basis points), and liquidity deposit
- **Trading**: `client.send.swap()` with six directions (usdcToYes, usdcToNo, yesToUsdc, noToUsdc, yesToNo, noToYes)
- **Quotes**: Exact quotes via `quoteSwap()` from pm-amm-helpers.ts (includes 2% fee, uses current L_eff)
- **Slippage**: 1% tolerance via `minOutput()` helper
- **Resolution**: Manual by market creator via `client.send.resolveMarket()` after endTs
- **Claiming**: Winners call `client.send.claimWinnings()` (1 mUSDC per winning token)
- **Batch Reads**: `fetchMarkets()` reads all markets in one RPC call to avoid rate limits

## How Solana is Used

- **RPC**: `https://api.devnet.solana.com` (public, rate-limited)
- **Wallets**: Burner keypairs generated in-browser, stored in localStorage only
- **Transactions**: Signed client-side with `@solana/web3.js` and `@anchor-lang/core`
- **Token Accounts**: Associated token accounts for mUSDC, YES, and NO tokens
- **Explorer**: All transaction links point to Solscan devnet (`https://solscan.io/tx/<sig>?cluster=devnet`)

## Demo Markets

Two featured markets are seeded for demonstration:

### 1. Patoshi (Satoshi) Wallets Move
- **Full Question**: Will coins from Satoshi-attributed (Patoshi pattern) wallets move before Dec 31, 2026?
- **On-Chain Name**: Will Patoshi (Satoshi) wallets move before Dec 31, 2026?
- **Ends**: 2026-12-31T23:59:00Z
- **Resolution Rule**: YES if a transaction spends coins from an address in the published Patoshi pattern list (Arkham published Satoshi entity list, cross-checked on-chain via a block explorer) before the deadline; NO if none. Arkham labels alone are NOT the sole source. Resolution is manual by the market creator (pm-AMM design, no oracle).

### 2. BTC Above $50,000 on Dec 8, 2026
- **Full Question**: Will BTC close above $50,000 on Dec 8, 2026?
- **On-Chain Name**: Will BTC close above $50,000 on Dec 8, 2026?
- **Ends**: 2026-12-08T23:59:00Z
- **Resolution Rule**: Daily closing price of BTC/USD on CoinGecko for Dec 8, 2026 (UTC). Manual resolution by the market creator.

Both markets are seeded with 50 mUSDC liquidity at 50% initial price, with a 5 mUSDC YES purchase each.

## Screenshot

*Add a screenshot of the running app under `docs/screenshot.png`.*

## Development

```bash
# Run tests
npm test

# Build for production
npm run build

# Preview production build
npm run preview
```

## Scripts

- `scripts/e2e.cjs` - Full devnet E2E test (create market, trade, resolve, claim)
- `scripts/seed-demo-markets.cjs` - Seed the two demo markets

Run with Node (CommonJS):
```bash
node scripts/e2e.cjs
node scripts/seed-demo-markets.cjs
```

## Important Notes

- **DEVNET ONLY** - No real value, test money only
- Burner wallet keys stay in localStorage, never leave your browser
- Never commit private keys, seeds, or `.env` files
- mUSDC has 6 decimals; `send.*` uses human units except `swap`/`redeemPair` (raw units)
- Market names max 64 bytes on-chain (enforced in UI)
- Minimum market duration: 300 seconds
- Public devnet RPC rate limits at 429 - app polls at 15s intervals

## License

MIT
