import { useState, useEffect, useCallback } from 'react';
import { PublicKey } from '@solana/web3.js';
import { Header } from './components/Header';
import { MarketList } from './components/MarketList';
import { CreateMarketForm } from './components/CreateMarketForm';
import { MarketDetail } from './components/MarketDetail';
import { FeaturedMarkets } from './components/FeaturedMarkets';
import { usePmAmmClient } from './hooks/usePmAmmClient';
import { useToast } from './hooks/useToast';
import { ToastProvider } from './hooks/useToast';
import type { MarketAccount, MarketState, FeaturedMarket } from './types';
import { FEATURED_MARKETS } from './types';
import { decodeMarketName } from './utils/pm-amm-helpers';

function AppContent() {
  const { client, fetchAllMarkets, getMarketState, wallet } = usePmAmmClient();
  const { addToast } = useToast();
  const [selectedMarket, setSelectedMarket] = useState<{
    market: MarketAccount;
    marketPda: string;
    state: MarketState;
    featuredData?: FeaturedMarket;
  } | null>(null);
  const [marketsMap, setMarketsMap] = useState<Map<string, { market: MarketAccount; state: MarketState; marketPda: string }>>(new Map());
  const [lastFetch, setLastFetch] = useState(0);
  const [initialLoad, setInitialLoad] = useState(true);

  const loadMarkets = useCallback(async () => {
    if (!client) return;
    try {
      const results = await fetchAllMarkets();
      
      // Get PDAs from the client's all() call (raw Anchor accounts: name is
      // a byte array, decode it before using it as a map key).
      const allMarkets = await client.program.account.market.all();
      const pdaMap = new Map<string, string>(allMarkets.map((m: { account: MarketAccount; publicKey: PublicKey }) => [decodeMarketName(m.account.name), m.publicKey.toBase58()]));

      const newMap = new Map<string, { market: MarketAccount; state: MarketState; marketPda: string }>();
      
      results
        .filter((m): m is MarketAccount => m !== null)
        .forEach((m) => {
          const state = getMarketState(m);
          const marketPda = pdaMap.get(m.name) || '';
          newMap.set(m.name, { market: m, state, marketPda });
        });

      setMarketsMap(newMap);
      setLastFetch(Date.now());
      setInitialLoad(false);
    } catch (e) {
      console.error('Failed to load markets:', e);
      setInitialLoad(false);
    }
  }, [client, fetchAllMarkets, getMarketState]);

  useEffect(() => {
    loadMarkets();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetch > 15000) {
        loadMarkets();
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [loadMarkets, lastFetch]);

  const handleMarketClick = useCallback((market: MarketAccount, marketPda: string, state: MarketState, featuredData?: FeaturedMarket) => {
    setSelectedMarket({ market, marketPda, state, featuredData });
  }, []);

  const handleFeaturedClick = useCallback((featuredData: FeaturedMarket) => {
    const found = marketsMap.get(featuredData.onChainName);
    if (found) {
      setSelectedMarket({ market: found.market, marketPda: found.marketPda, state: found.state, featuredData });
    } else {
      addToast('info', 'This featured market has not been created on-chain yet.');
    }
  }, [marketsMap, addToast]);

  const handleCloseDetail = useCallback(() => {
    setSelectedMarket(null);
  }, []);

  const handleMarketCreated = useCallback(() => {
    loadMarkets();
  }, [loadMarkets]);

  // Check if we need to create featured markets
  useEffect(() => {
    if (!initialLoad && client && wallet) {
      const missingFeatured = FEATURED_MARKETS.filter((fm) => !marketsMap.has(fm.onChainName));
      if (missingFeatured.length > 0) {
        console.log('Missing featured markets:', missingFeatured.map(m => m.id));
      }
    }
  }, [initialLoad, client, wallet, marketsMap]);

  return (
    <div className="app">
      <Header />
      <main className="main" role="main">
        <FeaturedMarkets markets={marketsMap} onMarketClick={handleFeaturedClick} />
        <div className="divider" />
        <CreateMarketForm onMarketCreated={handleMarketCreated} />
        <div className="divider" />
        <MarketList onMarketClick={handleMarketClick} />
      </main>
      <footer className="footer">
        <p>
          Prediction Desk &mdash; Built on <a href="https://predict-pm-amm.dev" target="_blank" rel="noopener">pm-AMM</a> (devnet).
          mUSDC has no real value. Test money only.
        </p>
      </footer>
      {selectedMarket && (
        <MarketDetail
          market={selectedMarket.market}
          marketPda={selectedMarket.marketPda}
          marketState={selectedMarket.state}
          featuredData={selectedMarket.featuredData}
          onClose={handleCloseDetail}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}
