// Local type definitions for pm-AMM SDK types that aren't properly exported
import type { PublicKey } from '@solana/web3.js';
import type { BN } from '@anchor-lang/core';

export interface MarketAccount {
  marketId: BN;
  // Decoded UTF-8 string. Raw Anchor accounts carry `number[]` here; the
  // fetch boundary (normalizeMarket in pm-amm-helpers) decodes it, so every
  // consumer below that sees a real string. Never call .toString() on it.
  name: string;
  startTs: BN;
  endTs: BN;
  lastAccrualTs: BN;
  reserveYes: BN;
  reserveNo: BN;
  lZero: BN;
  winningSide: number;
  resolved: boolean;
  authority: PublicKey;
  // NOTE: no `depositUsdc` field exists on the on-chain account (verified
  // against the SDK's MarketAccount type + a live devnet fetch 5 Des 2026);
  // the old field here read `undefined` and rendered "Initial Liquidity NaN".
  // Use initialLiquidity() in pm-amm-helpers instead.
  initialPriceBps: number;
  // Additional fields from the SDK
  lpMint: PublicKey;
  lpSupply: BN;
  lpLocked: BN;
  protocolFeeBps: number;
  feeVault: PublicKey;
  feeVaultBump: number;
  bump: number;
  vaultBump: number;
  groupBump: number;
  vaultGroupBump: number;
  vaultCollateralBump: number;
  betVaultBump: number;
  betVaultCollateralBump: number;
  metadataBump: number;
  vaultMetadataBump: number;
  betVaultMetadataBump: number;
  betPositionBump: number;
  commitPositionBump: number;
  betVaultPositionBump: number;
  commitGroupPositionBump: number;
  betVaultGroupPositionBump: number;
}

export interface PmAmmClient {
  program: any;
  send: any;
  fetchMarket: (pda: PublicKey) => Promise<MarketAccount | null>;
  fetchAllMarkets: (dataSize?: number) => Promise<{ publicKey: PublicKey; account: MarketAccount }[]>;
  yesMint: (market: PublicKey) => PublicKey;
  noMint: (market: PublicKey) => PublicKey;
  walletPubkey: () => PublicKey;
}

export type SwapDirection = 
  | 'usdcToYes'
  | 'usdcToNo'
  | 'yesToUsdc'
  | 'noToUsdc'
  | 'yesToNo'
  | 'noToYes';

export interface MarketState {
  x: number;
  y: number;
  lEff: number;
  price: number;
  secondsLeft: number;
  expired: boolean;
  resolved: boolean;
  winner: 'yes' | 'no' | null;
}

export interface SwapQuote {
  out: number;
  fee: number;
  avgPrice: number;
}

export interface WalletData {
  publicKey: string;
  secretKey: number[];
}

export interface PositionData {
  yesBalance: number;
  noBalance: number;
  costBasisYes: number;
  costBasisNo: number;
}

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface FeaturedMarket {
  id: string;
  fullQuestion: string;
  onChainName: string;
  endDate: string;
  endTs: number;
  resolutionRule: string;
}

export const FEATURED_MARKETS: FeaturedMarket[] = [
  {
    id: 'patoshi',
    fullQuestion: 'Will coins from Satoshi-attributed (Patoshi pattern) wallets move before Dec 31, 2026?',
    onChainName: 'Will Patoshi (Satoshi) wallets move before Dec 31, 2026?',
    endDate: '2026-12-31T23:59:00Z',
    endTs: Math.floor(new Date('2026-12-31T23:59:00Z').getTime() / 1000),
    resolutionRule: 'YES if a transaction spends coins from an address in the published Patoshi pattern list (Arkham published Satoshi entity list, cross-checked on-chain via a block explorer) before the deadline; NO if none. Arkham labels alone are NOT the sole source. Resolution is manual by the market creator (pm-AMM design, no oracle).'
  },
  {
    id: 'btc50k',
    fullQuestion: 'Will BTC close above $50,000 on Dec 8, 2026?',
    onChainName: 'Will BTC close above $50,000 on Dec 8, 2026?',
    endDate: '2026-12-08T23:59:00Z',
    endTs: Math.floor(new Date('2026-12-08T23:59:00Z').getTime() / 1000),
    resolutionRule: 'Daily closing price of BTC/USD on CoinGecko for Dec 8, 2026 (UTC). Manual resolution by the market creator.'
  }
];

export const PROGRAM_ID = 'GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y';
export const USDC_MINT = '3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ';
export const RPC_URL = 'https://api.devnet.solana.com';
export const FAUCET_URL = 'https://pm-amm-devnet.vercel.app/api/faucet';
export const SOLSCAN_BASE = 'https://solscan.io/tx';
export const SOLSCAN_ACCOUNT = 'https://solscan.io/account';
