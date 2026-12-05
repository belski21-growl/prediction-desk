import { describe, it, expect } from 'vitest';
import { formatUsdc, formatUsdcPrecise, formatPercent, formatTimeLeft, formatTimestamp, formatPnl, truncateToBytes } from '../utils/format';

describe('format utilities', () => {
  describe('formatUsdc', () => {
    it('formats small amounts', () => {
      expect(formatUsdc(5_000_000)).toBe('5.00');
      expect(formatUsdc(1_500_000)).toBe('1.50');
      expect(formatUsdc(0)).toBe('0.00');
    });

    it('formats large amounts with K/M suffix', () => {
      expect(formatUsdc(1_500_000_000)).toBe('1.50K');
      expect(formatUsdc(2_000_000_000_000)).toBe('2.00M');
    });
  });

  describe('formatUsdcPrecise', () => {
    it('formats with 6 decimals by default', () => {
      expect(formatUsdcPrecise(5_000_000)).toBe('5.000000');
      expect(formatUsdcPrecise(1_234_567)).toBe('1.234567');
    });

    it('respects custom decimals', () => {
      expect(formatUsdcPrecise(5_000_000, 2)).toBe('5.00');
      expect(formatUsdcPrecise(5_000_000, 4)).toBe('5.0000');
    });
  });

  describe('formatPercent', () => {
    it('formats as percentage with 2 decimals', () => {
      expect(formatPercent(0.5)).toBe('50.00%');
      expect(formatPercent(0.1234)).toBe('12.34%');
      expect(formatPercent(0)).toBe('0.00%');
      expect(formatPercent(1)).toBe('100.00%');
    });

    it('respects custom decimals', () => {
      expect(formatPercent(0.5, 1)).toBe('50.0%');
      expect(formatPercent(0.5, 0)).toBe('50%');
    });
  });

  describe('formatTimeLeft', () => {
    it('formats days and hours', () => {
      expect(formatTimeLeft(90000)).toBe('1d 1h'); // 25 hours
      expect(formatTimeLeft(172800)).toBe('2d 0h'); // 2 days
    });

    it('formats hours and minutes', () => {
      expect(formatTimeLeft(7200)).toBe('2h 0m');
      expect(formatTimeLeft(3660)).toBe('1h 1m');
    });

    it('formats minutes only', () => {
      expect(formatTimeLeft(300)).toBe('5m');
      expect(formatTimeLeft(60)).toBe('1m');
    });

    it('handles expired', () => {
      expect(formatTimeLeft(0)).toBe('Expired');
      expect(formatTimeLeft(-100)).toBe('Expired');
    });
  });

  describe('formatTimestamp', () => {
    it('formats unix timestamp to readable date', () => {
      const ts = 1704067200; // 2024-01-01 00:00:00 UTC
      const result = formatTimestamp(ts);
      expect(result).toContain('2024');
      expect(result).toContain('Jan');
    });
  });

  describe('formatPnl', () => {
    it('formats positive PnL with + sign', () => {
      expect(formatPnl(1_500_000)).toBe('+1.5000');
      expect(formatPnl(0)).toBe('+0.0000');
    });

    it('formats negative PnL with - sign', () => {
      expect(formatPnl(-500_000)).toBe('-0.5000');
    });
  });

  describe('truncateToBytes', () => {
    it('returns original string if under limit', () => {
      expect(truncateToBytes('hello', 64)).toBe('hello');
    });

    it('truncates to byte limit', () => {
      const longStr = 'a'.repeat(100);
      const truncated = truncateToBytes(longStr, 64);
      expect(new TextEncoder().encode(truncated).length).toBeLessThanOrEqual(64);
    });

    it('handles multi-byte characters', () => {
      const emojiStr = '🎉'.repeat(30); // Each emoji is 4 bytes
      const truncated = truncateToBytes(emojiStr, 64);
      expect(new TextEncoder().encode(truncated).length).toBeLessThanOrEqual(64);
    });
  });
});
