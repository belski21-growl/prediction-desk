# Koordinator Log — Perps UI Fix (video-blocker), 5 Des 2026 ~23:30 WIB

Skill: solana-dev v1.0.0. Brief: ~/workspace/web-gigs/perps-ui-fix-brief.md.

## Akar masalah (semua terverifikasi live di devnet, BUKAN dari laporan saja)
- Bug 1: Anchor men-decode `name` market sebagai `number[]` (SDK MarketAccount.name: number[]).
  `.toString()` jadi "87,105,108,...". Probe live: decodeName = "Will Patoshi (Satoshi)
  wallets move before Dec 31, 2026?" + "Will BTC close above $50,000 on Dec 8, 2026?".
- Bug 2: quoteSwap avgPrice = out/amountIn untuk SEMUA arah. Live Patoshi: out 8.998.648,
  avgPrice lama 1,7997 (179,97%). Benar: amountIn/out = 0,5556 (55,56%).
- Bug 3: `depositUsdc` TIDAK ADA di akun on-chain (SDK type + probe live: undefined).
  `Number(undefined)` = NaN. Initial liquidity dihitung dari kurva: x0+y0 = 100,00 mUSDC live.
- Bug 4: bukan bug independen. Judul byte-soup ~200 karakter tanpa spasi + 3 class judul tanpa
  overflow-wrap = teks meluber/bertumpuk. Akarnya Bug 1; CSS ditambah safety net.

## Perbaikan (10 file, +218/-22)
- pm-amm-helpers.ts: decodeMarketName + normalizeMarket/normalizeMarkets (fetch boundary),
  avgPrice per arah (beli amountIn/out, jual out/amountIn), initialLiquidity() dari
  lZero + durasi + seed price (x0+y0 = L*(2*base(u0)-u0)).
- types/index.ts: tambah startTs (ada on-chain), hapus depositUsdc (tidak ada on-chain).
- usePmAmmClient.ts: fetchMarket normalisasi; App.tsx + MarketList.tsx: pdaMap pakai
  decodeMarketName, lookup pakai string asli; MarketCard/MarketDetail: market.name langsung.
- MarketDetail.tsx: Initial Liquidity = formatUsdc(initialLiquidity(market)); min-width 0
  di wrapper judul modal. index.css: overflow-wrap: break-word di 3 class judul.
- Tes baru: avgPrice beli/jual (mock realistis di kurva; mock lama inkonsisten bikin jual
  overpay 1,053 — diperbaiki dengan cadangan di kurva), decode/normalize, initialLiquidity
  (L0=100.000, durasi 1e6 dtk, 50/50 = 79.788.456 raw).

## Verifikasi
- npm test 50/50 PASS (40 lama + 10 baru); tsc 0 error; vite build OK.
- Probe live (read-only, wallet ephemeral, TANPA trade) vs devnet, kode hasil fix:
  avgPrice 0,5556; initialLiquidity 100,00 mUSDC; featured patoshi + btc50k FOUND
  dengan PDA benar (EqZyb8... / 9j4GFJcy...); price 0,5302; x+y 100,09 mUSDC.
- Punctuation BERSIH; secret scan bersih (yang ketemu cuma pola localStorage wallet lama);
  0 referensi mainnet baru; probe script dihapus sebelum commit.
- Deploy: push main + gh-pages via worktree terpisah (AMAN: insiden orphan-branch dulu
  menghapus devnet-wallet.json lama; worktree tidak menyentuh workdir).
