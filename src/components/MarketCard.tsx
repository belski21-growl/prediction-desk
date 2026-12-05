import { useMemo } from 'react';
import { formatPercent, formatUsdc, formatTimeLeft, formatTimestamp, truncateToBytes } from '../utils/format';
import type { MarketAccount, MarketState, FeaturedMarket } from '../types';

interface MarketCardProps {
  market: MarketAccount;
  marketPda: string;
  marketState: MarketState;
  isFeatured?: boolean;
  featuredData?: FeaturedMarket;
  onClick: () => void;
}

export function MarketCard({ market, marketPda, marketState, isFeatured, featuredData, onClick }: MarketCardProps) {
  const yesPercent = useMemo(() => marketState.price * 100, [marketState.price]);
  const liquidity = useMemo(() => marketState.x + marketState.y, [marketState.x, marketState.y]);
  const timeLeftClass = useMemo(() => {
    if (marketState.expired) return 'expired';
    if (marketState.secondsLeft < 3600) return 'expiring';
    return '';
  }, [marketState.expired, marketState.secondsLeft]);

  const onChainName = featuredData?.onChainName || truncateToBytes(market.name.toString(), 64);

  return (
    <article
      className={`market-card ${isFeatured ? 'market-card-featured' : ''}`}
      onClick={onClick}
      style={{ cursor: 'pointer' }}
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onClick(); }}
      role="button"
      aria-label={`View market: ${onChainName}`}
    >
      {isFeatured && featuredData && (
        <span className="featured-badge">Featured</span>
      )}
      <h3 className="market-question">{onChainName}</h3>
      
      <div className="market-meta">
        <div className="meta-row">
          <span className="meta-label">YES</span>
          <span className="meta-value" style={{ color: 'var(--yes)' }}>{formatPercent(marketState.price)}</span>
        </div>
        <div className="meta-row">
          <span className="meta-label">NO</span>
          <span className="meta-value" style={{ color: 'var(--no)' }}>{formatPercent(1 - marketState.price)}</span>
        </div>
        <div className="price-bar" role="img" aria-label={`Price: YES ${formatPercent(marketState.price)}, NO ${formatPercent(1 - marketState.price)}`}>
          <div className="price-fill-yes" style={{ width: `${yesPercent}%` }} />
        </div>
        <div className="meta-row">
          <span className="meta-label">Liquidity</span>
          <span className="meta-value">{formatUsdc(liquidity)} mUSDC</span>
        </div>
        <div className="meta-row">
          <span className="meta-label">Time Left</span>
          <span className={`meta-value time-left ${timeLeftClass}`}>
            {marketState.expired ? 'Expired' : formatTimeLeft(marketState.secondsLeft)}
          </span>
        </div>
        <div className="meta-row">
          <span className="meta-label">Ends</span>
          <span className="meta-value">{formatTimestamp(market.endTs.toNumber())}</span>
        </div>
        {marketState.resolved && marketState.winner && (
          <div className="meta-row">
            <span className="meta-label">Resolved</span>
            <span className="meta-value" style={{ color: marketState.winner === 'yes' ? 'var(--yes)' : 'var(--no)' }}>
              {marketState.winner.toUpperCase()}
            </span>
          </div>
        )}
        <div className="meta-row">
          <span className="meta-label">Market PDA</span>
          <span className="meta-value" style={{ fontSize: '0.7rem' }}>{marketPda.slice(0, 12)}...</span>
        </div>
      </div>
    </article>
  );
}
