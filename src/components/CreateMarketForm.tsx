import { useState } from 'react';
import { usePmAmmClient } from '../hooks/usePmAmmClient';
import { useToast } from '../hooks/useToast';
import { truncateToBytes } from '../utils/format';

export function CreateMarketForm({ onMarketCreated }: { onMarketCreated?: () => void }) {
  const { createMarket, loading: clientLoading } = usePmAmmClient();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [question, setQuestion] = useState('');
  const [endDate, setEndDate] = useState('');
  const [endTime, setEndTime] = useState('');
  const [initialPrice, setInitialPrice] = useState(50);
  const [liquidity, setLiquidity] = useState(50);

  const now = new Date();
  const minDateTime = new Date(now.getTime() + 5 * 60 * 1000); // 5 minutes from now
  const minDate = minDateTime.toISOString().slice(0, 10);
  const minTime = minDateTime.toISOString().slice(11, 16);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) {
      addToast('error', 'Please enter a question');
      return;
    }
    if (!endDate || !endTime) {
      addToast('error', 'Please select end date and time');
      return;
    }

    const endTs = Math.floor(new Date(`${endDate}T${endTime}:00`).getTime() / 1000);
    const nowSec = Math.floor(Date.now() / 1000);
    const durationSecs = endTs - nowSec;

    if (durationSecs < 300) {
      addToast('error', 'Market duration must be at least 5 minutes (300 seconds)');
      return;
    }

    if (liquidity < 1) {
      addToast('error', 'Liquidity must be at least 1 mUSDC');
      return;
    }

    if (initialPrice < 1 || initialPrice > 99) {
      addToast('error', 'Initial price must be between 1% and 99%');
      return;
    }

    const onChainName = truncateToBytes(question.trim(), 64);
    const initialPriceBps = Math.round(initialPrice * 100);

    setLoading(true);
    try {
      const result = await createMarket(onChainName, durationSecs, initialPriceBps, liquidity);
      if (result) {
        addToast('success', `Market created! Market ID: ${result.marketId}`);
        if (onMarketCreated) onMarketCreated();
        // Reset form
        setQuestion('');
        setEndDate('');
        setEndTime('');
        setInitialPrice(50);
        setLiquidity(50);
      }
    } catch (e) {
      addToast('error', 'Failed to create market: ' + (e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="section" aria-labelledby="create-market-heading">
      <h2 id="create-market-heading" className="section-title">Create Market</h2>
      <div className="card">
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="question" className="form-label">Question</label>
            <textarea
              id="question"
              className="form-input"
              rows={3}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Will BTC close above $50,000 on Dec 8, 2026?"
              maxLength={500}
              required
            />
            <div className="form-help">
              Max 64 bytes on-chain (approx 64 ASCII chars). Longer questions will be truncated.
              Current: {new TextEncoder().encode(question).length}/64 bytes
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="endDate" className="form-label">End Date</label>
              <input
                id="endDate"
                type="date"
                className="form-input"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                min={minDate}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="endTime" className="form-label">End Time (UTC)</label>
              <input
                id="endTime"
                type="time"
                className="form-input"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                min={minTime}
                required
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="initialPrice" className="form-label">Initial YES Price (%)</label>
              <input
                id="initialPrice"
                type="number"
                className="form-input"
                value={initialPrice}
                onChange={(e) => setInitialPrice(Math.max(1, Math.min(99, parseInt(e.target.value) || 50)))}
                min={1}
                max={99}
                step={1}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="liquidity" className="form-label">Initial Liquidity (mUSDC)</label>
              <input
                id="liquidity"
                type="number"
                className="form-input"
                value={liquidity}
                onChange={(e) => setLiquidity(Math.max(1, parseFloat(e.target.value) || 50))}
                min={1}
                step={1}
                required
              />
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || clientLoading}
            style={{ width: '100%' }}
          >
            {loading ? 'Creating...' : 'Create Market'}
          </button>
        </form>
      </div>
    </section>
  );
}
