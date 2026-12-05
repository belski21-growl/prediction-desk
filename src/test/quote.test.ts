import { describe, it, expect } from 'vitest';
import { quoteSwap, minOutput } from '../utils/pm-amm-helpers';

// Simple mock BN class
class MockBN {
  constructor(public value: number) {}
  toNumber() { return this.value; }
}

// Mock MarketAccount for testing
function createMockMarket(overrides: Partial<{
  endTs: number;
  lastAccrualTs: number;
  reserveYes: bigint;
  reserveNo: bigint;
  lZero: bigint;
  winningSide: number;
  resolved: boolean;
}> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    marketId: 1,
    name: 'Test Market',
    endTs: new MockBN(overrides.endTs || now + 3600),
    lastAccrualTs: new MockBN(overrides.lastAccrualTs || now - 100),
    reserveYes: overrides.reserveYes || 5000000n,
    reserveNo: overrides.reserveNo || 5000000n,
    lZero: overrides.lZero || 10000000n,
    winningSide: overrides.winningSide || 0,
    resolved: overrides.resolved || false,
    authority: '11111111111111111111111111111111',
    depositUsdc: 50000000n,
    initialPriceBps: 5000,
  } as any;
}

describe('quoteSwap helper', () => {
  const now = Math.floor(Date.now() / 1000);

  it('quotes usdcToYes for 50/50 market', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 5000000n,
      reserveNo: 5000000n,
      lZero: 10000000n,
    });

    const amountIn = 5_000_000; // 5 mUSDC in raw units
    const quote = quoteSwap(market, 'usdcToYes', amountIn, now);

    expect(quote.out).toBeGreaterThanOrEqual(0);
    expect(quote.fee).toBe(100_000); // 2% of 5M = 100K
    expect(quote.avgPrice).toBeGreaterThanOrEqual(0);
  });

  it('quotes usdcToNo for 50/50 market', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 5000000n,
      reserveNo: 5000000n,
      lZero: 10000000n,
    });

    const amountIn = 5_000_000;
    const quote = quoteSwap(market, 'usdcToNo', amountIn, now);

    expect(quote.out).toBeGreaterThanOrEqual(0);
    expect(quote.fee).toBe(100_000);
  });

  it('quotes yesToUsdc', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 5000000n,
      reserveNo: 5000000n,
      lZero: 10000000n,
    });

    const amountIn = 2_500_000; // 2.5 YES tokens
    const quote = quoteSwap(market, 'yesToUsdc', amountIn, now);

    expect(quote.out).toBeGreaterThanOrEqual(0);
    // yesToUsdc has no input fee, only output fee
  });

  it('quotes noToUsdc', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 5000000n,
      reserveNo: 5000000n,
      lZero: 10000000n,
    });

    const amountIn = 2_500_000;
    const quote = quoteSwap(market, 'noToUsdc', amountIn, now);

    expect(quote.out).toBeGreaterThanOrEqual(0);
  });

  it('throws for resolved market', () => {
    const market = createMockMarket({
      resolved: true,
      winningSide: 1,
    });

    expect(() => quoteSwap(market, 'usdcToYes', 5_000_000, now)).toThrow('resolved or expired');
  });

  it('throws for expired market', () => {
    const market = createMockMarket({
      endTs: now - 100,
    });

    expect(() => quoteSwap(market, 'usdcToYes', 5_000_000, now)).toThrow('resolved or expired');
  });

  it('includes 2% fee in quote for usdcToYes', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 5000000n,
      reserveNo: 5000000n,
      lZero: 10000000n,
    });

    const amountIn = 10_000_000; // 10 mUSDC
    const quote = quoteSwap(market, 'usdcToYes', amountIn, now);

    // Fee should be 2% of input = 200,000 raw units
    expect(quote.fee).toBe(200_000);
  });
});

describe('minOutput helper', () => {
  it('applies 1% slippage by default', () => {
    const quote = { out: 1_000_000, fee: 200_000, avgPrice: 0.5 };
    const minOut = minOutput(quote);
    
    // 1% slippage: 1_000_000 * 0.99 = 990_000
    expect(minOut).toBe(990_000);
  });

  it('applies custom slippage', () => {
    const quote = { out: 1_000_000, fee: 200_000, avgPrice: 0.5 };
    const minOut = minOutput(quote, 500); // 5% slippage
    
    expect(minOut).toBe(950_000);
  });

  it('floors the result', () => {
    const quote = { out: 1_000_001, fee: 200_000, avgPrice: 0.5 };
    const minOut = minOutput(quote, 100); // 1% slippage
    
    // 1_000_001 * 0.99 = 990_000.99 -> floor = 990_000
    expect(minOut).toBe(990_000);
  });
});

describe('quote symmetry', () => {
  const now = Math.floor(Date.now() / 1000);

  it('usdcToYes and usdcToNo give similar output for 50/50 market', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 5000000n,
      reserveNo: 5000000n,
      lZero: 10000000n,
    });

    const amountIn = 5_000_000;
    const quoteYes = quoteSwap(market, 'usdcToYes', amountIn, now);
    const quoteNo = quoteSwap(market, 'usdcToNo', amountIn, now);

    // Should be very close for 50/50 market
    expect(Math.abs(quoteYes.out - quoteNo.out)).toBeLessThan(1000);
  });

  it('yesToUsdc and noToUsdc give similar output for 50/50 market', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 5000000n,
      reserveNo: 5000000n,
      lZero: 10000000n,
    });

    const amountIn = 2_500_000;
    const quoteYes = quoteSwap(market, 'yesToUsdc', amountIn, now);
    const quoteNo = quoteSwap(market, 'noToUsdc', amountIn, now);

    // Should be very close for 50/50 market
    expect(Math.abs(quoteYes.out - quoteNo.out)).toBeLessThan(1000);
  });
});
