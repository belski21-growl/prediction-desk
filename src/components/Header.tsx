import { usePmAmmClient } from '../hooks/usePmAmmClient';
import { useToast } from '../hooks/useToast';
import { shortenAddress } from '../utils/wallet';
import { formatUsdcPrecise } from '../utils/format';

export function Header() {
  const { wallet, balances, refreshBalances, claimFaucet, loading } = usePmAmmClient();
  const { addToast } = useToast();

  const handleClaimFaucet = async () => {
    if (!wallet) return;
    const sig = await claimFaucet();
    if (sig) {
      addToast('success', `Faucet claimed! TX: ${sig.slice(0, 8)}...`);
    }
  };

  const handleCopyAddress = () => {
    if (wallet) {
      navigator.clipboard.writeText(wallet.publicKey);
      addToast('info', 'Address copied to clipboard');
    }
  };

  const handleRefresh = async () => {
    await refreshBalances();
    addToast('info', 'Balances refreshed');
  };

  return (
    <header className="header" role="banner">
      <div className="header-inner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h1 className="header-title">Prediction Desk</h1>
          <div className="header-badges">
            <span className="badge badge-devnet">Solana Devnet</span>
            <span className="badge badge-test">Test Money Only</span>
          </div>
        </div>

        <div className="wallet-bar">
          {wallet && (
            <div className="wallet-info">
              <a
                href={`https://solscan.io/account/${wallet.publicKey}?cluster=devnet`}
                target="_blank"
                rel="noopener noreferrer"
                className="wallet-address"
                onClick={(e) => e.stopPropagation()}
                title="View on Solscan"
              >
                {shortenAddress(wallet.publicKey)}
              </a>
              <button
                className="btn btn-secondary btn-sm"
                onClick={handleCopyAddress}
                aria-label="Copy wallet address"
                title="Copy address"
              >
                Copy
              </button>
              <div className="wallet-balances">
                <span className="balance">
                  <span className="balance-value">{balances.sol.toFixed(4)}</span>
                  <span className="balance-label">SOL</span>
                </span>
                <span className="balance">
                  <span className="balance-value">{formatUsdcPrecise(balances.usdc * 1_000_000, 2)}</span>
                  <span className="balance-label">mUSDC</span>
                </span>
              </div>
              <button
                className="btn btn-primary btn-sm"
                onClick={handleClaimFaucet}
                disabled={loading}
                aria-label="Claim faucet"
              >
                Claim Faucet
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={handleRefresh}
                disabled={loading}
                aria-label="Refresh balances"
              >
                Refresh
              </button>
            </div>
          )}
          {!wallet && loading && (
            <div className="loading">
              <div className="spinner" />
              Initializing wallet...
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
