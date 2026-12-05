import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import { usePmAmmClient } from '../hooks/usePmAmmClient';
import { useToast } from '../hooks/useToast';
import { MarketCard } from './MarketCard';
import type { MarketAccount, MarketState, FeaturedMarket } from '../types';
import { FEATURED_MARKETS } from '../types';
import { decodeMarketName } from '../utils/pm-amm-helpers';

interface MarketWithMeta {
  market: MarketAccount;
  marketPda: string;
  state: MarketState;
  isFeatured: boolean;
  featuredData?: FeaturedMarket;
}

export function MarketList({ onMarketClick }: { onMarketClick: (market: MarketAccount, marketPda: string, state: MarketState, featuredData?: FeaturedMarket) => void }) {
  const { client, fetchAllMarkets, getMarketState } = usePmAmmClient();
  const { addToast } = useToast();
  const [markets, setMarkets] = useState<MarketWithMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [showResolved, setShowResolved] = useState(false);
  const [lastFetch, setLastFetch] = useState(0);

  const loadMarkets = useCallback(async () => {
    if (!client) return;
    setLoading(true);
    try {
      const results = await fetchAllMarkets();
      
      // Get PDAs from the client's all() call (raw Anchor accounts: name is
      // a byte array, decode it before using it as a map key).
      const allMarkets = await client.program.account.market.all();
      const pdaMap = new Map<string, string>(allMarkets.map((m: { account: MarketAccount; publicKey: PublicKey }) => [decodeMarketName(m.account.name), m.publicKey.toBase58()]));

      const processed: MarketWithMeta[] = results
        .filter((m): m is MarketAccount => m !== null)
        .map((m: MarketAccount) => {
          const state = getMarketState(m);
          const marketPda = pdaMap.get(m.name) || '';
          
          // Check if this is a featured market
          let isFeatured = false;
          let featuredData: FeaturedMarket | undefined;
          
          for (const fm of FEATURED_MARKETS) {
            if (marketPda && m.name === fm.onChainName) {
              isFeatured = true;
              featuredData = fm;
              break;
            }
          }
          
          return { market: m, marketPda, state, isFeatured, featuredData };
        });

      setMarkets(processed);
      setLastFetch(Date.now());
    } catch (e) {
      addToast('error', 'Failed to load markets: ' + (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [client, fetchAllMarkets, getMarketState, addToast]);

  useEffect(() => {
    loadMarkets();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetch > 15000) {
        loadMarkets();
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [loadMarkets, lastFetch]);

  const activeMarkets = markets.filter((m) => !m.state.expired && !m.state.resolved);
  const resolvedMarkets = markets.filter((m) => m.state.expired || m.state.resolved);

  const handleRefresh = () => {
    loadMarkets();
  };

  return (
    <section className="section" aria-labelledby="markets-heading">
      <div className="card-header" style={{ marginBottom: 16 }}>
        <h2 id="markets-heading" className="section-title">
          Markets
          <small>({activeMarkets.length} active{showResolved ? ', ' + resolvedMarkets.length + ' resolved' : ''})</small>
        </h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            <input
              type="checkbox"
              checked={showResolved}
              onChange={(e) => setShowResolved(e.target.checked)}
            />
            Show resolved/expired
          </label>
          <button className="btn btn-secondary btn-sm" onClick={handleRefresh} disabled={loading}>
            {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="market-grid">
        {(showResolved ? [...activeMarkets, ...resolvedMarkets] : activeMarkets).map((item) => (
          <MarketCard
            key={item.marketPda || item.market.marketId.toString()}
            market={item.market}
            marketPda={item.marketPda}
            marketState={item.state}
            isFeatured={item.isFeatured}
            featuredData={item.featuredData}
            onClick={() => onMarketClick(item.market, item.marketPda, item.state, item.featuredData)}
          />
        ))}
      </div>

      {(showResolved ? [...activeMarkets, ...resolvedMarkets] : activeMarkets).length === 0 && (
        <div className="empty-state">
          <div className="empty-state-icon">📭</div>
          <p>No markets found. Create one to get started!</p>
        </div>
      )}
    </section>
  );
}
