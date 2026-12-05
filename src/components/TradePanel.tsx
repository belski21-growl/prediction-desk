import { useState, useCallback, useEffect } from 'react';
import { usePmAmmClient } from '../hooks/usePmAmmClient';
import { useToast } from '../hooks/useToast';
import { formatUsdc, formatUsdcPrecise, formatPercent } from '../utils/format';
import { getPosition, calculatePnl, updatePositionAfterBuyYes, updatePositionAfterBuyNo, updatePositionAfterSellYes, updatePositionAfterSellNo } from '../utils/positions';
import type { MarketAccount, MarketState, SwapDirection, SwapQuote } from '../types';
import { minOutput as minOutputHelper } from '../utils/pm-amm-helpers';

interface TradePanelProps {
  market: MarketAccount;
  marketPda: string;
  marketState: MarketState;
  isCreator: boolean;
  featuredData?: import('../types').FeaturedMarket;
  onResolve: (winningSide: 'yes' | 'no') => void;
  onClaimWinnings: () => void;
}

export function TradePanel({ market, marketPda, marketState, isCreator, onResolve, onClaimWinnings }: TradePanelProps) {
  const { client, swap, getSwapQuote, getMinOutput, fetchMarket, wallet, refreshBalances } = usePmAmmClient();
  const { addToast } = useToast();
  
  const [yesAmount, setYesAmount] = useState('');
  const [noAmount, setNoAmount] = useState('');
  const [sellYesAmount, setSellYesAmount] = useState('');
  const [sellNoAmount, setSellNoAmount] = useState('');
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoteDirection, setQuoteDirection] = useState<SwapDirection | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [swapLoading, setSwapLoading] = useState<SwapDirection | null>(null);
  const [position, setPosition] = useState(() => getPosition(marketPda));
  const [pnl, setPnl] = useState(() => calculatePnl(getPosition(marketPda), marketState.price));

  // Update position and PnL when market state changes
  useEffect(() => {
    const pos = getPosition(marketPda);
    setPosition(pos);
    setPnl(calculatePnl(pos, marketState.price));
  }, [marketPda, marketState.price]);

  const handleQuote = useCallback(async (direction: SwapDirection, amountStr: string) => {
    if (!client || !amountStr) {
      setQuote(null);
      setQuoteDirection(null);
      return;
    }

    const amount = parseFloat(amountStr);
    if (isNaN(amount) || amount <= 0) {
      setQuote(null);
      setQuoteDirection(null);
      return;
    }

    // Convert to raw units (6 decimals)
    const amountIn = Math.floor(amount * 1_000_000);

    setQuoteLoading(true);
    try {
      const q = getSwapQuote(market, direction, amountIn);
      setQuote(q);
      setQuoteDirection(direction);
    } catch (e) {
      setQuote(null);
      setQuoteDirection(null);
    } finally {
      setQuoteLoading(false);
    }
  }, [client, getSwapQuote, market]);

  const handleSwap = useCallback(async (direction: SwapDirection, amountStr: string) => {
    if (!client || !wallet) return;
    
    const amount = parseFloat(amountStr);
    if (isNaN(amount) || amount <= 0) {
      addToast('error', 'Please enter a valid amount');
      return;
    }

    const amountIn = Math.floor(amount * 1_000_000);
    
    if (!quote) {
      addToast('error', 'Please get a quote first');
      return;
    }

    const minOut = getMinOutput(quote);

    setSwapLoading(direction);
    try {
      const sig = await swap(marketPda, direction, amountIn, minOut);
      if (sig) {
        addToast('success', `Swap successful! TX: ${sig.slice(0, 8)}...`);
        
        // Update local position tracking
        const spent = amount;
        
        if (direction === 'usdcToYes') {
          setPosition(updatePositionAfterBuyYes(marketPda, spent * 1_000_000, quote.out));
        } else if (direction === 'usdcToNo') {
          setPosition(updatePositionAfterBuyNo(marketPda, spent * 1_000_000, quote.out));
        } else if (direction === 'yesToUsdc') {
          setPosition(updatePositionAfterSellYes(marketPda, amountIn, quote.out));
        } else if (direction === 'noToUsdc') {
          setPosition(updatePositionAfterSellNo(marketPda, amountIn, quote.out));
        }
        
        // Refresh market state and balances
        const updatedMarket = await fetchMarket(marketPda);
        if (updatedMarket) {
          // This will trigger re-render via parent
        }
        await refreshBalances();
        
        // Clear inputs
        if (direction === 'usdcToYes') setYesAmount('');
        else if (direction === 'usdcToNo') setNoAmount('');
        else if (direction === 'yesToUsdc') setSellYesAmount('');
        else if (direction === 'noToUsdc') setSellNoAmount('');
        
        setQuote(null);
        setQuoteDirection(null);
      }
    } catch (e) {
      addToast('error', 'Swap failed: ' + (e as Error).message);
    } finally {
      setSwapLoading(null);
    }
  }, [client, wallet, swap, marketPda, quote, getMinOutput, fetchMarket, refreshBalances, addToast]);

  // Auto-quote on input change (debounced)
  useEffect(() => {
    const timer = setTimeout(() => {
      if (yesAmount) handleQuote('usdcToYes', yesAmount);
    }, 300);
    return () => clearTimeout(timer);
  }, [yesAmount, handleQuote]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (noAmount) handleQuote('usdcToNo', noAmount);
    }, 300);
    return () => clearTimeout(timer);
  }, [noAmount, handleQuote]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (sellYesAmount) handleQuote('yesToUsdc', sellYesAmount);
    }, 300);
    return () => clearTimeout(timer);
  }, [sellYesAmount, handleQuote]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (sellNoAmount) handleQuote('noToUsdc', sellNoAmount);
    }, 300);
    return () => clearTimeout(timer);
  }, [sellNoAmount, handleQuote]);

  const canBuyYes = yesAmount && parseFloat(yesAmount) > 0 && quote && !swapLoading;
  const canBuyNo = noAmount && parseFloat(noAmount) > 0 && quote && !swapLoading;
  const canSellYes = sellYesAmount && parseFloat(sellYesAmount) > 0 && quote && !swapLoading && position.yesBalance >= parseFloat(sellYesAmount);
  const canSellNo = sellNoAmount && parseFloat(sellNoAmount) > 0 && quote && !swapLoading && position.noBalance >= parseFloat(sellNoAmount);

  return (
    <section className="section" aria-labelledby="trade-heading">
      <h2 id="trade-heading" className="section-title">Trade</h2>
      
      {/* Position Display */}
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 className="card-title">Your Position</h3>
        <div className="position-row">
          <div className="position-info">
            <span className="position-label" style={{ color: 'var(--yes)' }}>YES Tokens</span>
            <span className="position-balance">{formatUsdcPrecise(position.yesBalance, 6)}</span>
          </div>
          <div className="position-pnl">
            <div className={`pnl-value ${pnl.pnlYes >= 0 ? 'positive' : 'negative'}`}>
              {pnl.pnlYes >= 0 ? '+' : ''}{formatUsdc(pnl.pnlYes, 4)}
            </div>
          </div>
        </div>
        <div className="position-row">
          <div className="position-info">
            <span className="position-label" style={{ color: 'var(--no)' }}>NO Tokens</span>
            <span className="position-balance">{formatUsdcPrecise(position.noBalance, 6)}</span>
          </div>
          <div className="position-pnl">
            <div className={`pnl-value ${pnl.pnlNo >= 0 ? 'positive' : 'negative'}`}>
              {pnl.pnlNo >= 0 ? '+' : ''}{formatUsdc(pnl.pnlNo, 4)}
            </div>
          </div>
        </div>
        <div className="position-row" style={{ borderTop: '1px solid var(--border-bright)', paddingTop: 12, marginTop: 4 }}>
          <div className="position-info">
            <span className="position-label">Total PnL</span>
            <span className="position-balance">Cost basis: {formatUsdc(position.costBasisYes + position.costBasisNo, 4)} mUSDC</span>
          </div>
          <div className="position-pnl">
            <div className={`pnl-value ${pnl.totalPnl >= 0 ? 'positive' : pnl.totalPnl < 0 ? 'negative' : 'neutral'}`}>
              {pnl.totalPnl >= 0 ? '+' : ''}{formatUsdc(pnl.totalPnl, 4)}
            </div>
          </div>
        </div>
      </div>

      {/* Buy YES / Buy NO */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginBottom: 16 }}>
        <div className="card">
          <h3 className="card-title" style={{ color: 'var(--yes)' }}>Buy YES</h3>
          <div className="form-group">
            <label htmlFor="buy-yes" className="form-label">Amount (mUSDC)</label>
            <input
              id="buy-yes"
              type="number"
              className="form-input"
              value={yesAmount}
              onChange={(e) => setYesAmount(e.target.value)}
              placeholder="5"
              step="0.01"
              min="0.01"
              disabled={marketState.resolved || marketState.expired || swapLoading === 'usdcToYes'}
            />
          </div>
          {quoteDirection === 'usdcToYes' && quote && (
            <div className="quote-box">
              <div className="quote-row">
                <span className="quote-label">Estimated YES Received</span>
                <span className="quote-value" style={{ color: 'var(--yes)' }}>{formatUsdcPrecise(quote.out, 6)}</span>
              </div>
              <div className="quote-row">
                <span className="quote-label">Average Price</span>
                <span className="quote-value">{formatPercent(quote.avgPrice)}</span>
              </div>
              <div className="quote-row">
                <span className="quote-label">Fee (2%)</span>
                <span className="quote-value">{formatUsdcPrecise(quote.fee, 6)} mUSDC</span>
              </div>
              <p className="fee-note">Includes 2% protocol fee. Slippage tolerance: 1%</p>
            </div>
          )}
          <button
            className="btn btn-yes"
            style={{ width: '100%' }}
            onClick={() => handleSwap('usdcToYes', yesAmount)}
            disabled={!canBuyYes || quoteLoading}
          >
            {swapLoading === 'usdcToYes' ? 'Swapping...' : 'Buy YES'}
          </button>
        </div>

        <div className="card">
          <h3 className="card-title" style={{ color: 'var(--no)' }}>Buy NO</h3>
          <div className="form-group">
            <label htmlFor="buy-no" className="form-label">Amount (mUSDC)</label>
            <input
              id="buy-no"
              type="number"
              className="form-input"
              value={noAmount}
              onChange={(e) => setNoAmount(e.target.value)}
              placeholder="5"
              step="0.01"
              min="0.01"
              disabled={marketState.resolved || marketState.expired || swapLoading === 'usdcToNo'}
            />
          </div>
          {quoteDirection === 'usdcToNo' && quote && (
            <div className="quote-box">
              <div className="quote-row">
                <span className="quote-label">Estimated NO Received</span>
                <span className="quote-value" style={{ color: 'var(--no)' }}>{formatUsdcPrecise(quote.out, 6)}</span>
              </div>
              <div className="quote-row">
                <span className="quote-label">Average Price</span>
                <span className="quote-value">{formatPercent(quote.avgPrice)}</span>
              </div>
              <div className="quote-row">
                <span className="quote-label">Fee (2%)</span>
                <span className="quote-value">{formatUsdcPrecise(quote.fee, 6)} mUSDC</span>
              </div>
              <p className="fee-note">Includes 2% protocol fee. Slippage tolerance: 1%</p>
            </div>
          )}
          <button
            className="btn btn-no"
            style={{ width: '100%' }}
            onClick={() => handleSwap('usdcToNo', noAmount)}
            disabled={!canBuyNo || quoteLoading}
          >
            {swapLoading === 'usdcToNo' ? 'Swapping...' : 'Buy NO'}
          </button>
        </div>
      </div>

      {/* Sell YES / Sell NO */}
      {position.yesBalance > 0 || position.noBalance > 0 ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginBottom: 16 }}>
          {position.yesBalance > 0 && (
            <div className="card">
              <h3 className="card-title" style={{ color: 'var(--yes)' }}>Sell YES</h3>
              <div className="form-group">
                <label htmlFor="sell-yes" className="form-label">Amount (YES tokens)</label>
                <input
                  id="sell-yes"
                  type="number"
                  className="form-input"
                  value={sellYesAmount}
                  onChange={(e) => setSellYesAmount(e.target.value)}
                  placeholder={formatUsdcPrecise(position.yesBalance, 6)}
                  step="0.000001"
                  min="0.000001"
                  max={formatUsdcPrecise(position.yesBalance, 6)}
                  disabled={marketState.resolved || marketState.expired || swapLoading === 'yesToUsdc'}
                />
                <div className="form-help">Available: {formatUsdcPrecise(position.yesBalance, 6)} YES</div>
              </div>
              {quoteDirection === 'yesToUsdc' && quote && (
                <div className="quote-box">
                  <div className="quote-row">
                    <span className="quote-label">Estimated mUSDC Received</span>
                    <span className="quote-value">{formatUsdcPrecise(quote.out, 6)}</span>
                  </div>
                  <div className="quote-row">
                    <span className="quote-label">Average Price</span>
                    <span className="quote-value">{formatPercent(quote.avgPrice)}</span>
                  </div>
                  <div className="quote-row">
                    <span className="quote-label">Fee (2%)</span>
                    <span className="quote-value">{formatUsdcPrecise(quote.fee, 6)} mUSDC</span>
                  </div>
                  <p className="fee-note">Includes 2% protocol fee. Slippage tolerance: 1%</p>
                </div>
              )}
              <button
                className="btn btn-secondary"
                style={{ width: '100%' }}
                onClick={() => handleSwap('yesToUsdc', sellYesAmount)}
                disabled={!canSellYes || quoteLoading}
              >
                {swapLoading === 'yesToUsdc' ? 'Selling...' : 'Sell YES'}
              </button>
            </div>
          )}

          {position.noBalance > 0 && (
            <div className="card">
              <h3 className="card-title" style={{ color: 'var(--no)' }}>Sell NO</h3>
              <div className="form-group">
                <label htmlFor="sell-no" className="form-label">Amount (NO tokens)</label>
                <input
                  id="sell-no"
                  type="number"
                  className="form-input"
                  value={sellNoAmount}
                  onChange={(e) => setSellNoAmount(e.target.value)}
                  placeholder={formatUsdcPrecise(position.noBalance, 6)}
                  step="0.000001"
                  min="0.000001"
                  max={formatUsdcPrecise(position.noBalance, 6)}
                  disabled={marketState.resolved || marketState.expired || swapLoading === 'noToUsdc'}
                />
                <div className="form-help">Available: {formatUsdcPrecise(position.noBalance, 6)} NO</div>
              </div>
              {quoteDirection === 'noToUsdc' && quote && (
                <div className="quote-box">
                  <div className="quote-row">
                    <span className="quote-label">Estimated mUSDC Received</span>
                    <span className="quote-value">{formatUsdcPrecise(quote.out, 6)}</span>
                  </div>
                  <div className="quote-row">
                    <span className="quote-label">Average Price</span>
                    <span className="quote-value">{formatPercent(quote.avgPrice)}</span>
                  </div>
                  <div className="quote-row">
                    <span className="quote-label">Fee (2%)</span>
                    <span className="quote-value">{formatUsdcPrecise(quote.fee, 6)} mUSDC</span>
                  </div>
                  <p className="fee-note">Includes 2% protocol fee. Slippage tolerance: 1%</p>
                </div>
              )}
              <button
                className="btn btn-secondary"
                style={{ width: '100%' }}
                onClick={() => handleSwap('noToUsdc', sellNoAmount)}
                disabled={!canSellNo || quoteLoading}
              >
                {swapLoading === 'noToUsdc' ? 'Selling...' : 'Sell NO'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 16 }}>
          No positions yet. Buy YES or NO tokens to get started.
        </p>
      )}

      {/* Resolve / Claim Winnings (for creator) */}
      {isCreator && marketState.expired && !marketState.resolved && (
        <div className="card" style={{ borderColor: 'var(--warning)', marginTop: 16 }}>
          <h3 className="card-title" style={{ color: 'var(--warning)' }}>Resolve Market</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            This market has ended. As the creator, you can resolve it.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button
              className="btn btn-yes"
              onClick={() => onResolve('yes')}
              disabled={swapLoading !== null}
            >
              Resolve YES
            </button>
            <button
              className="btn btn-no"
              onClick={() => onResolve('no')}
              disabled={swapLoading !== null}
            >
              Resolve NO
            </button>
          </div>
        </div>
      )}

      {marketState.resolved && marketState.winner && (
        <div className="card" style={{ borderColor: marketState.winner === 'yes' ? 'var(--yes)' : 'var(--no)', marginTop: 16 }}>
          <h3 className="card-title" style={{ color: marketState.winner === 'yes' ? 'var(--yes)' : 'var(--no)' }}>
            Market Resolved: {marketState.winner.toUpperCase()}
          </h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            The market has been resolved. Winners can claim 1 mUSDC per winning token.
          </p>
          <button
            className="btn btn-primary"
            onClick={onClaimWinnings}
            disabled={swapLoading !== null}
            style={{ width: '100%' }}
          >
            {swapLoading === 'claim' ? 'Claiming...' : 'Claim Winnings'}
          </button>
        </div>
      )}

      {marketState.expired && !marketState.resolved && !isCreator && (
        <div className="card" style={{ marginTop: 16 }}>
          <h3 className="card-title">Awaiting Resolution</h3>
          <p style={{ color: 'var(--text-muted)' }}>
            This market has ended. The creator needs to resolve it before winnings can be claimed.
          </p>
        </div>
      )}
    </section>
  );
}
