/**
 * pm-AMM market helpers: current state, exact swap quotes in all 6 directions,
 * and batched market reads. Copy this file into your project.
 *
 * Why it exists: on-chain reserves are stored as of `lastAccrualTs`, and every
 * swap first accrues (liquidity decays as L_eff = L_0·√(T−t)). Quoting the
 * stored reserves against today's L_eff over-promises output by a few % on a
 * market that hasn't traded for a while, so a tight `minOutput` fails with
 * `SlippageExceeded (6007)`. `marketState()` rescales the reserves to `now`
 * the way the program does, and `quoteSwap()` reproduces the program's swap
 * math, fee included.
 *
 * Deps: @pm-amm/sdk (math only), @solana/web3.js
 */
import type { PublicKey } from '@solana/web3.js';
import type { MarketAccount, PmAmmClient, SwapDirection } from '../types';
import { capitalPhi, i80f48ToNumber, phi } from '@pm-amm/sdk/math';
import { decodeName } from '@pm-amm/sdk';

const FEE_BPS = 200; // 2% on the USDC leg; YES<->NO is free
const Z_CLAMP = 5.9; // the program clamps the sell-side z to ±5.9

export interface MarketState {
  /** YES / NO reserves rescaled to `now` (raw 6-dp units). */
  x: number;
  y: number;
  lEff: number;
  /** YES price in [0, 1] (the winning side once resolved). */
  price: number;
  secondsLeft: number;
  expired: boolean;
  resolved: boolean;
  /** Market.winningSide: 0 = unresolved, 1 = YES, 2 = NO. */
  winner: 'yes' | 'no' | null;
}

const nowSecs = () => Math.floor(Date.now() / 1000);

/** State of a market as the program would see it at `now` (after accrual). */
export function marketState(m: MarketAccount, now = nowSecs()): MarketState {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const secondsLeft = Math.max(endTs - now, 0);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const winner = m.winningSide === 1 ? 'yes' : m.winningSide === 2 ? 'no' : null;
  const price = winner ? (winner === 'yes' ? 1 : 0) : lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5;
  return {
    x,
    y,
    lEff,
    price,
    secondsLeft,
    expired: secondsLeft === 0,
    resolved: m.resolved,
    winner,
  };
}

// ---- the pm-AMM curve: x = L(uΦ(u)+φ(u)−u), y = L(uΦ(u)+φ(u)), u = (y−x)/L ----

const base = (u: number) => u * capitalPhi(u) + phi(u);

/** Solve base(u) = t (base is increasing) by bisection. */
function solveU(f: (u: number) => number, target: number, increasing: boolean): number {
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const v = f(mid);
    if (increasing ? v < target : v > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const xFromY = (y: number, L: number) => y - L * solveU(base, y / L, true);
const yFromX = (x: number, L: number) => {
  const u = solveU((v) => base(v) - v, x / L, false);
  return x + u * L;
};

/** Gross curve output for `dIn` (raw units, after the input fee). */
function curveOut(s: MarketState, dir: SwapDirection, dIn: number): number {
  const { x, y, lEff: L } = s;
  const clampZ = (z: number) => Math.max(-Z_CLAMP, Math.min(Z_CLAMP, z));
  switch (dir) {
    case 'usdcToYes':
      return dIn + (x - xFromY(y + dIn, L));
    case 'usdcToNo':
      return dIn + (y - yFromX(x + dIn, L));
    case 'yesToUsdc':
      return y - L * base(clampZ((y - x - dIn) / L));
    case 'noToUsdc': {
      const z = clampZ((y - x + dIn) / L);
      return x - L * (base(z) - z);
    }
    case 'yesToNo':
      return y - yFromX(x + dIn, L);
    case 'noToYes':
      return x - xFromY(y + dIn, L);
  }
}

export interface SwapQuote {
  /** What the user receives, raw 6-dp units (net of the 2% fee). */
  out: number;
  /** Fee charged on the USDC leg, raw units. */
  fee: number;
  /**
   * Average execution price, in units of the INPUT asset per unit received:
   * mUSDC per YES/NO token for usdcToYes/usdcToNo, mUSDC per token sold for
   * yesToUsdc/noToUsdc, tokens out per token in for YES<->NO swaps.
   * (Previously out / amountIn for every direction, which showed 179.97%
   * for a 53% YES buy; the correct figure there is ~55.56%.)
   */
  avgPrice: number;
}

/**
 * Exact quote for `client.send.swap(market, direction, amountIn, minOutput)`.
 * `amountIn` in raw 6-dp units (5_000_000 = 5 mUSDC or 5 tokens).
 */
export function quoteSwap(
  m: MarketAccount,
  direction: SwapDirection,
  amountIn: number,
  now = nowSecs(),
): SwapQuote {
  const s = marketState(m, now);
  if (s.resolved || s.expired) throw new Error('market is resolved or expired: no swaps');
  const usdcIn = direction === 'usdcToYes' || direction === 'usdcToNo';
  const usdcOut = direction === 'yesToUsdc' || direction === 'noToUsdc';
  const feeIn = usdcIn ? Math.floor((amountIn * FEE_BPS) / 10_000) : 0;
  const gross = Math.max(Math.floor(curveOut(s, direction, amountIn - feeIn)), 0);
  const feeOut = usdcOut ? Math.floor((gross * FEE_BPS) / 10_000) : 0;
  const out = gross - feeOut;
  // Average price per unit received, in input-asset units: for a USDC buy
  // that is USDC paid per token (amountIn / out); for a sell or a
  // token-for-token swap it is out / amountIn. out / amountIn for a buy
  // inverts the price (1.80 shown as 179.97% instead of ~55.56%).
  const avgPrice =
    amountIn > 0 && out > 0 ? (usdcIn ? amountIn / out : out / amountIn) : 0;
  return { out, fee: feeIn + feeOut, avgPrice };
}

/** `minOutput` for a swap with `slippageBps` tolerance (default 1%). */
export function minOutput(q: SwapQuote, slippageBps = 100): number {
  return Math.floor((q.out * (10_000 - slippageBps)) / 10_000);
}

// ---- market names: Anchor decodes `name` as a byte array, not a string ----

/**
 * Decode an on-chain market name to a plain string. Anchor returns the
 * `name` field as `number[]` (UTF-8 bytes, NUL-padded to 64); calling
 * `.toString()` on that array yields "87,105,108,..." (byte-soup), which
 * never matches the featured-market lookup and renders as garbage.
 * Strings pass through unchanged; anything else stringifies defensively.
 */
export function decodeMarketName(name: unknown): string {
  if (typeof name === 'string') return name;
  if (Array.isArray(name)) return decodeName(name as number[]);
  if (name instanceof Uint8Array) return decodeName(Array.from(name));
  return String(name ?? '');
}

/**
 * Normalize one decoded market account so `name` is a real string.
 * Call at the fetch boundary; every consumer below it can trust the type.
 */
export function normalizeMarket(m: MarketAccount): MarketAccount {
  return { ...m, name: decodeMarketName((m as unknown as { name: unknown }).name) };
}

/** Normalize a batch of fetched accounts (nulls pass through). */
export function normalizeMarkets(
  list: (MarketAccount | null)[],
): (MarketAccount | null)[] {
  return list.map((m) => (m === null ? null : normalizeMarket(m)));
}

/**
 * Initial depth (x0 + y0, raw 6-dp units) at market creation, derived from
 * the on-chain fields that DO exist: L0, the market duration and the seed
 * price. The account stores no initial-deposit field (there is no
 * `depositUsdc` on-chain; reading it yields undefined -> NaN), so the
 * creation-time reserves are reconstructed from the curve instead:
 * L_creation = lZero * sqrt(endTs - startTs), u0 = Phi^-1(seed price),
 * x0 = L*(base(u0)-u0), y0 = L*base(u0). Same units as marketState x + y.
 */
export function initialLiquidity(m: MarketAccount): number {
  const lZero = i80f48ToNumber(m.lZero);
  const duration = Math.max(m.endTs.toNumber() - m.startTs.toNumber(), 1);
  const L = lZero * Math.sqrt(duration);
  const p0 = m.initialPriceBps > 0 ? m.initialPriceBps / 10_000 : 0.5;
  const u0 = solveU(capitalPhi, p0, true);
  return L * (2 * base(u0) - u0);
}

/**
 * Read many markets in ONE RPC call (the public devnet RPC rate-limits hard).
 * Returns null for addresses that aren't markets. Names are decoded here,
 * so callers always see plain strings.
 */
export async function fetchMarkets(
  client: PmAmmClient,
  pdas: PublicKey[],
): Promise<(MarketAccount | null)[]> {
  // The typed AccountFetcher doesn't expose fetchMultiple; the Anchor one does.
  const ns = client.program.account as unknown as {
    market: { fetchMultiple(a: PublicKey[]): Promise<(MarketAccount | null)[]> };
  };
  return normalizeMarkets(await ns.market.fetchMultiple(pdas));
}
