import React from 'react';
import { useState, useEffect, useCallback } from 'react';
import { PublicKey, Keypair } from '@solana/web3.js';
import { usePmAmmClient } from '../hooks/usePmAmmClient';
import { useToast } from '../hooks/useToast';
import { TradePanel } from './TradePanel';
import { formatPercent, formatUsdc, formatTimeLeft, formatTimestamp, shortenAddress } from '../utils/format';
import type { MarketAccount, MarketState, FeaturedMarket } from '../types';
import { marketState as marketStateHelper } from '../utils/pm-amm-helpers';

interface MarketDetailProps {
  market: MarketAccount;
  marketPda: string;
  marketState: MarketState;
  featuredData?: FeaturedMarket;
  onClose: () => void;
}

export function MarketDetail({ market, marketPda, marketState: initialMarketState, featuredData, onClose }: MarketDetailProps) {
  const { client, fetchMarket, wallet, resolveMarket, claimWinnings, refreshBalances } = usePmAmmClient();
  const { addToast } = useToast();
  const [marketState, setMarketState] = useState<MarketState>(initialMarketState);

  const isCreator = wallet && market.authority.toBase58() === wallet.publicKey;

  const refreshMarket = useCallback(async () => {
    if (!client) return;
    try {
      const updated = await fetchMarket(marketPda);
      if (updated) {
        const state = marketStateHelper(updated);
        setMarketState(state);
        return state;
      }
    } catch (e) {
      console.error('Failed to refresh market:', e);
    }
    return null;
  }, [client, fetchMarket, marketPda]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshMarket();
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [refreshMarket]);

  const handleResolve = async (winningSide: 'yes' | 'no') => {
    if (!wallet) return;
    try {
      const sig = await resolveMarket(marketPda, winningSide);
      if (sig) {
        addToast('success', `Market resolved ${winningSide.toUpperCase()}! TX: ${sig.slice(0, 8)}...`);
        await refreshMarket();
        await refreshBalances();
      }
    } catch (e) {
      addToast('error', 'Resolve failed: ' + (e as Error).message);
    }
  };

  const handleClaimWinnings = async () => {
    try {
      const sig = await claimWinnings(marketPda);
      if (sig) {
        addToast('success', `Winnings claimed! TX: ${sig.slice(0, 8)}...`);
        await refreshMarket();
        await refreshBalances();
      }
    } catch (e) {
      addToast('error', 'Claim failed: ' + (e as Error).message);
    }
  };

  const yesPercent = marketState.price * 100;
  const liquidity = marketState.x + marketState.y;
  const timeLeftClass = marketState.expired ? 'expired' : marketState.secondsLeft < 3600 ? 'expiring' : '';

  const onChainName = featuredData?.onChainName || market.name.toString();

  const statusColor = marketState.resolved 
    ? (marketState.winner === 'yes' ? 'var(--yes)' : 'var(--no)')
    : marketState.expired 
      ? 'var(--warning)' 
      : 'var(--yes)';
  
  const statusText = marketState.resolved 
    ? `Resolved (${marketState.winner?.toUpperCase()})`
    : marketState.expired 
      ? 'Expired (awaiting resolution)' 
      : 'Active';

  const authorityAddress = shortenAddress(market.authority.toBase58());
  const showYouBadge = isCreator;

  const youBadge = showYouBadge 
    ? React.createElement('span', { style: { marginLeft: 8, color: 'var(--accent)', fontSize: '0.7rem' } }, '(You)')
    : null;

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="market-detail-title">
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
          <div>
            <h2 id="market-detail-title" className="modal-title">{onChainName}</h2>
            {featuredData && (
              <div style={{ marginTop: 8, padding: 12, background: 'var(--bg)', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: 4 }}>Full Question:</div>
                <div style={{ fontSize: '0.85rem', fontWeight: 500 }}>{featuredData.fullQuestion}</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 8 }}>Resolution: {featuredData.resolutionRule}</div>
              </div>
            )}
          </div>
          <button className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close market detail">×</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 20 }}>
          <div className="card">
            <div className="meta-row">
              <span className="meta-label">Current YES Price</span>
              <span className="meta-value" style={{ color: 'var(--yes)', fontSize: '1.5rem' }}>{formatPercent(marketState.price)}</span>
            </div>
            <div className="price-bar" style={{ marginTop: 8 }}>
              <div className="price-fill-yes" style={{ width: `${yesPercent}%` }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              <span>YES {formatPercent(marketState.price)}</span>
              <span>NO {formatPercent(1 - marketState.price)}</span>
            </div>
          </div>

          <div className="card">
            <div className="meta-row">
              <span className="meta-label">Liquidity</span>
              <span className="meta-value">{formatUsdc(liquidity)} mUSDC</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">YES Reserves</span>
              <span className="meta-value">{formatUsdc(marketState.x)} mUSDC</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">NO Reserves</span>
              <span className="meta-value">{formatUsdc(marketState.y)} mUSDC</span>
            </div>
          </div>

          <div className="card">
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
            <div className="meta-row">
              <span className="meta-label">Initial Price</span>
              <span className="meta-value">{formatPercent(market.initialPriceBps / 10000)}</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Initial Liquidity</span>
              <span className="meta-value">{Number(market.depositUsdc) / 1_000_000} mUSDC</span>
            </div>
          </div>

          <div className="card">
            <div className="meta-row">
              <span className="meta-label">Market ID</span>
              <span className="meta-value" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>{market.marketId.toString()}</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Market PDA</span>
              <span className="meta-value" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>{marketPda}</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Authority</span>
              <span className="meta-value" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                <span>{authorityAddress}</span>
                {youBadge}
              </span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Status</span>
              <span className="meta-value" style={{ color: statusColor }}>
                {statusText}
              </span>
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <a
            href={`https://solscan.io/account/${marketPda}?cluster=devnet`}
            target="_blank"
            rel="noopener noreferrer"
            className="tx-link"
          >
            View on Solscan
          </a>
        </div>

        <TradePanel
          market={market}
          marketPda={marketPda}
          marketState={marketState}
          isCreator={isCreator}
          featuredData={featuredData}
          onResolve={handleResolve}
          onClaimWinnings={handleClaimWinnings}
        />
      </div>
    </div>
  );
}
