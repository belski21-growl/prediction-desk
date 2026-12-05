export function formatUsdc(raw: number, decimals = 2): string {
  const value = raw / 1_000_000;
  if (value >= 1_000_000) {
    return (value / 1_000_000).toFixed(decimals) + 'M';
  }
  if (value >= 1_000) {
    return (value / 1_000).toFixed(decimals) + 'K';
  }
  return value.toFixed(decimals);
}

export function formatUsdcPrecise(raw: number, decimals = 6): string {
  return (raw / 1_000_000).toFixed(decimals);
}

export function formatPercent(value: number, decimals = 2): string {
  return (value * 100).toFixed(decimals) + '%';
}

export function formatTimeLeft(seconds: number): string {
  if (seconds <= 0) return 'Expired';
  
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

export function formatTimestamp(ts: number): string {
  return new Date(ts * 1000).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatPnl(value: number): string {
  const sign = value >= 0 ? '+' : '';
  return sign + formatUsdc(value, 4);
}

export function truncateToBytes(str: string, maxBytes = 64): string {
  const encoder = new TextEncoder();
  const encoded = encoder.encode(str);
  if (encoded.length <= maxBytes) return str;
  
  let truncated = '';
  for (const char of str) {
    const test = truncated + char;
    if (new TextEncoder().encode(test).length > maxBytes) break;
    truncated = test;
  }
  return truncated;
}

export function shortenAddress(address: string, chars = 4): string {
  if (address.length <= chars * 2) return address;
  return `${address.slice(0, chars)}...${address.slice(-chars)}`;
}
