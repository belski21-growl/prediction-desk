import { useMemo } from 'react';
import { formatTimeLeft, formatTimestamp } from '../utils/format';
import type { MarketState, FeaturedMarket } from '../types';
import { FEATURED_MARKETS } from '../types';

interface FeaturedMarketsProps {
  markets: Map<string, { market: any; state: MarketState }>;
  onMarketClick: (featuredData: FeaturedMarket) => void;
}

export function FeaturedMarkets({ markets, onMarketClick }: FeaturedMarketsProps) {
  const featuredWithState = useMemo(() => {
    return FEATURED_MARKETS.map((fm) => {
      const found = markets.get(fm.onChainName);
      return {
        ...fm,
        market: found?.market,
        state: found?.state,
        found: !!found,
      };
    });
  }, [markets]);

  return (
    <section className="section" aria-labelledby="featured-heading">
      <h2 id="featured-heading" className="section-title">Featured Markets</h2>
      <div className="featured-markets">
        {featuredWithState.map((fm) => (
          <article
            key={fm.id}
            className="featured-card"
            onClick={() => onMarketClick(fm)}
            style={{ cursor: fm.found ? 'pointer' : 'default' }}
            tabIndex={fm.found ? 0 : -1}
            onKeyDown={(e) => { if (fm.found && (e.key === 'Enter' || e.key === ' ')) onMarketClick(fm); }}
            role={fm.found ? 'button' : undefined}
            aria-label={`View featured market: ${fm.fullQuestion}`}
          >
            <span className="featured-badge">Featured</span>
            <h3 className="featured-question">{fm.fullQuestion}</h3>
            
            <div className="featured-rule">{fm.resolutionRule}</div>
            
            {fm.found && fm.market && fm.state ? (
              <>
                <div style={{ display: 'flex', gap: 16, marginBottom: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 2 }}>YES Price</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--yes)' }}>
                      {(fm.state.price * 100).toFixed(2)}%
                    </div>
                  </div>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 2 }}>NO Price</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--no)' }}>
                      {(100 - fm.state.price * 100).toFixed(2)}%
                    </div>
                  </div>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 2 }}>Liquidity</div>
                    <div style={{ fontSize: '1rem', fontWeight: 600 }}>
                      {(fm.state.x + fm.state.y) / 1_000_000} mUSDC
                    </div>
                  </div>
                </div>
                <div className="price-bar" style={{ marginBottom: 12 }}>
                  <div className="price-fill-yes" style={{ width: `${fm.state.price * 100}%` }} />
                </div>
                <div className="featured-meta">
                  <span>Ends: {formatTimestamp(fm.endTs)}</span>
                  <span className={`time-left ${fm.state.expired ? 'expired' : fm.state.secondsLeft < 3600 ? 'expiring' : ''}`}>
                    {fm.state.expired ? 'Expired' : formatTimeLeft(fm.state.secondsLeft)}
                  </span>
                  {fm.state.resolved && fm.state.winner && (
                    <span style={{ color: fm.state.winner === 'yes' ? 'var(--yes)' : 'var(--no)', fontWeight: 600 }}>
                      Resolved: {fm.state.winner.toUpperCase()}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                Market not yet created on-chain. Click to create or check back later.
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
