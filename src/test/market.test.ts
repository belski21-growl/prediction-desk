import { describe, it, expect } from 'vitest';
import { marketState } from '../utils/pm-amm-helpers';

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
  marketId: number;
  name: string;
  authority: string;
  depositUsdc: bigint;
  initialPriceBps: number;
}> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = overrides.endTs || now + 3600;
  const lastAccrualTs = overrides.lastAccrualTs || now - 100;
  const lZero = overrides.lZero || 10000000n;
  const reserveYes = overrides.reserveYes || 5000000n;
  const reserveNo = overrides.reserveNo || 5000000n;

  return {
    marketId: overrides.marketId || 1,
    name: overrides.name || 'Test Market',
    endTs: new MockBN(endTs),
    lastAccrualTs: new MockBN(lastAccrualTs),
    reserveYes,
    reserveNo,
    lZero,
    winningSide: overrides.winningSide || 0,
    resolved: overrides.resolved || false,
    authority: overrides.authority || '11111111111111111111111111111111',
    depositUsdc: overrides.depositUsdc || 50000000n,
    initialPriceBps: overrides.initialPriceBps || 5000,
  } as any;
}

describe('marketState helper', () => {
  const now = Math.floor(Date.now() / 1000);

  it('returns correct state for active 50/50 market', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 5000000n,
      reserveNo: 5000000n,
      lZero: 10000000n,
    });

    const state = marketState(market, now);
    
    expect(state.price).toBeCloseTo(0.5, 2);
    expect(state.expired).toBe(false);
    expect(state.resolved).toBe(false);
    expect(state.winner).toBeNull();
    expect(state.secondsLeft).toBeGreaterThan(0);
  });

  it('returns YES price < 0.5 when YES reserve > NO reserve (more YES supply = lower price)', () => {
    // Use smaller lZero to make price more sensitive to reserve differences
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 8000000n, // More YES reserve
      reserveNo: 2000000n,  // Less NO reserve
      lZero: 1000000n,      // Smaller L = more price impact
    });

    const state = marketState(market, now);
    
    // More YES supply = lower YES price
    expect(state.price).toBeLessThan(0.5);
    expect(state.price).toBeGreaterThan(0);
  });

  it('returns YES price > 0.5 when NO reserve > YES reserve (more NO supply = higher YES price)', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now - 100,
      reserveYes: 2000000n,  // Less YES reserve
      reserveNo: 8000000n,   // More NO reserve
      lZero: 1000000n,       // Smaller L = more price impact
    });

    const state = marketState(market, now);
    
    // More NO supply = higher YES price (traders sell NO to buy YES)
    expect(state.price).toBeGreaterThan(0.5);
    expect(state.price).toBeLessThan(1);
  });

  it('marks market as expired when endTs passed', () => {
    const market = createMockMarket({
      endTs: now - 100,
      lastAccrualTs: now - 200,
    });

    const state = marketState(market, now);
    
    expect(state.expired).toBe(true);
    expect(state.secondsLeft).toBe(0);
  });

  it('marks market as resolved with YES winner', () => {
    const market = createMockMarket({
      endTs: now - 100,
      lastAccrualTs: now - 200,
      winningSide: 1,
      resolved: true,
    });

    const state = marketState(market, now);
    
    expect(state.resolved).toBe(true);
    expect(state.winner).toBe('yes');
    expect(state.price).toBe(1);
  });

  it('marks market as resolved with NO winner', () => {
    const market = createMockMarket({
      endTs: now - 100,
      lastAccrualTs: now - 200,
      winningSide: 2,
      resolved: true,
    });

    const state = marketState(market, now);
    
    expect(state.resolved).toBe(true);
    expect(state.winner).toBe('no');
    expect(state.price).toBe(0);
  });

  it('handles lLast = 0 gracefully', () => {
    const market = createMockMarket({
      endTs: now + 3600,
      lastAccrualTs: now + 3600, // Same as endTs, sqrt(0) = 0
      lZero: 10000000n,
    });

    const state = marketState(market, now);
    
    // Should not throw, price should be close to 0.5 (fallback)
    expect(state.price).toBeCloseTo(0.5, 5);
  });
});

describe('market filtering logic', () => {
  const now = Math.floor(Date.now() / 1000);

  it('filters out expired markets from active view', () => {
    const markets = [
      createMockMarket({ endTs: now + 3600, marketId: 1 }),
      createMockMarket({ endTs: now - 100, marketId: 2 }),
      createMockMarket({ endTs: now + 7200, marketId: 3 }),
    ];

    const active = markets.filter(m => {
      const state = marketState(m, now);
      return !state.expired && !state.resolved;
    });

    expect(active).toHaveLength(2);
    expect(active.map(m => m.marketId)).toEqual([1, 3]);
  });

  it('filters out resolved markets from active view', () => {
    const markets = [
      createMockMarket({ endTs: now + 3600, marketId: 1 }),
      createMockMarket({ endTs: now - 100, winningSide: 1, resolved: true, marketId: 2 }),
      createMockMarket({ endTs: now + 7200, marketId: 3 }),
    ];

    const active = markets.filter(m => {
      const state = marketState(m, now);
      return !state.expired && !state.resolved;
    });

    expect(active).toHaveLength(2);
    expect(active.map(m => m.marketId)).toEqual([1, 3]);
  });

  it('includes expired/resolved in separate view', () => {
    const markets = [
      createMockMarket({ endTs: now + 3600, marketId: 1 }),
      createMockMarket({ endTs: now - 100, marketId: 2 }),
      createMockMarket({ endTs: now - 100, winningSide: 1, resolved: true, marketId: 3 }),
    ];

    const resolved = markets.filter(m => {
      const state = marketState(m, now);
      return state.expired || state.resolved;
    });

    expect(resolved).toHaveLength(2);
    expect(resolved.map(m => m.marketId)).toEqual([2, 3]);
  });
});

describe('6-decimal formatting', () => {
  it('converts raw units to human units correctly', () => {
    // 1 mUSDC = 1,000,000 raw units
    expect(5_000_000 / 1_000_000).toBe(5);
    expect(1_500_000 / 1_000_000).toBe(1.5);
    expect(123_456 / 1_000_000).toBe(0.123456);
  });

  it('converts human units to raw units correctly', () => {
    expect(Math.floor(5 * 1_000_000)).toBe(5_000_000);
    expect(Math.floor(1.5 * 1_000_000)).toBe(1_500_000);
    expect(Math.floor(0.123456 * 1_000_000)).toBe(123_456);
  });
});
