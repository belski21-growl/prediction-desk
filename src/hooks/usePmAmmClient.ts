import { useState, useEffect, useCallback, useRef } from 'react';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { AnchorProvider, Wallet } from '@anchor-lang/core';
import { PmAmmClient as SdkPmAmmClient } from '@pm-amm/sdk';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import type { WalletData, MarketState, SwapQuote, SwapDirection, MarketAccount, PmAmmClient } from '../types';
import { PROGRAM_ID, USDC_MINT, RPC_URL } from '../types';
import { marketState as marketStateHelper, quoteSwap, minOutput, fetchMarkets, normalizeMarket } from '../utils/pm-amm-helpers';

interface UsePmAmmClientReturn {
  client: PmAmmClient | null;
  connection: Connection;
  wallet: WalletData | null;
  loading: boolean;
  error: string | null;
  balances: { sol: number; usdc: number };
  refreshBalances: () => Promise<void>;
  claimFaucet: () => Promise<string | null>;
  createMarket: (name: string, durationSecs: number, initialPriceBps: number, depositUsdc: number) => Promise<{ marketId: number; marketPda: string } | null>;
  swap: (marketPda: string, direction: SwapDirection, amountIn: number, minOut?: number) => Promise<string | null>;
  resolveMarket: (marketPda: string, winningSide: 'yes' | 'no') => Promise<string | null>;
  claimWinnings: (marketPda: string) => Promise<string | null>;
  fetchMarket: (marketPda: string) => Promise<MarketAccount | null>;
  fetchAllMarkets: () => Promise<(MarketAccount | null)[]>;
  getMarketState: (market: MarketAccount) => MarketState;
  getSwapQuote: (market: MarketAccount, direction: SwapDirection, amountIn: number) => SwapQuote;
  getMinOutput: (quote: SwapQuote) => number;
}

export function usePmAmmClient(): UsePmAmmClientReturn {
  const [client, setClient] = useState<PmAmmClient | null>(null);
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [balances, setBalances] = useState({ sol: 0, usdc: 0 });
  const connectionRef = useRef<Connection>(new Connection(RPC_URL, 'confirmed'));
  const initRef = useRef(false);

  const connection = connectionRef.current;

  const refreshBalances = useCallback(async () => {
    if (!wallet) return;
    try {
      const keypair = Keypair.fromSecretKey(Uint8Array.from(wallet.secretKey));
      const solBal = await connection.getBalance(keypair.publicKey);
      
      const usdcMint = new PublicKey(USDC_MINT);
      const usdcAta = getAssociatedTokenAddressSync(usdcMint, keypair.publicKey);
      let usdcBal = 0;
      try {
        const account = await connection.getTokenAccountBalance(usdcAta);
        usdcBal = Number(account.value.uiAmount || 0);
      } catch {
        usdcBal = 0;
      }
      
      setBalances({ sol: solBal / 1e9, usdc: usdcBal });
    } catch (e) {
      console.error('Failed to refresh balances:', e);
    }
  }, [wallet]);

  const initClient = useCallback(async (walletData: WalletData) => {
    try {
      const keypair = Keypair.fromSecretKey(Uint8Array.from(walletData.secretKey));
      const provider = new AnchorProvider(
        connection,
        new Wallet(keypair),
        { commitment: 'confirmed' }
      );
      const pmClient = SdkPmAmmClient.fromProvider(
        provider,
        new PublicKey(PROGRAM_ID),
        new PublicKey(USDC_MINT)
      );
      setClient(pmClient as unknown as PmAmmClient);
      setWallet(walletData);
      await refreshBalances();
    } catch (e) {
      setError('Failed to initialize client: ' + (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [refreshBalances]);

  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;

    let storedWallet = loadWalletFromStorage();
    if (!storedWallet) {
      storedWallet = generateAndStoreWallet();
    }
    initClient(storedWallet);
  }, [initClient]);

  const claimFaucet = useCallback(async (): Promise<string | null> => {
    if (!wallet) return null;
    try {
      setError(null);
      const res = await fetch('https://pm-amm-devnet.vercel.app/api/faucet', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ wallet: wallet.publicKey }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Faucet claim failed');
      await connection.confirmTransaction(body.signature, 'confirmed');
      await refreshBalances();
      return body.signature;
    } catch (e) {
      setError('Faucet claim failed: ' + (e as Error).message);
      return null;
    }
  }, [wallet, connection, refreshBalances]);

  const createMarket = useCallback(async (
    name: string,
    durationSecs: number,
    initialPriceBps: number,
    depositUsdc: number
  ) => {
    if (!client) return null;
    try {
      setError(null);
      const result = await client.send.createMarket({
        name,
        durationSecs,
        initialPriceBps,
        depositUsdc,
      });
      await refreshBalances();
      return result;
    } catch (e) {
      setError('Create market failed: ' + (e as Error).message);
      return null;
    }
  }, [client, refreshBalances]);

  const swap = useCallback(async (
    marketPda: string,
    direction: SwapDirection,
    amountIn: number,
    minOut = 0
  ) => {
    if (!client) return null;
    try {
      setError(null);
      const market = new PublicKey(marketPda);
      const sig = await client.send.swap(market, direction, amountIn, minOut);
      await refreshBalances();
      return sig;
    } catch (e) {
      setError('Swap failed: ' + (e as Error).message);
      return null;
    }
  }, [client, refreshBalances]);

  const resolveMarket = useCallback(async (
    marketPda: string,
    winningSide: 'yes' | 'no'
  ) => {
    if (!client) return null;
    try {
      setError(null);
      const market = new PublicKey(marketPda);
      const sig = await client.send.resolveMarket(market, winningSide);
      return sig;
    } catch (e) {
      setError('Resolve failed: ' + (e as Error).message);
      return null;
    }
  }, [client]);

  const claimWinnings = useCallback(async (marketPda: string) => {
    if (!client) return null;
    try {
      setError(null);
      const market = new PublicKey(marketPda);
      const sig = await client.send.claimWinnings(market);
      await refreshBalances();
      return sig;
    } catch (e) {
      setError('Claim winnings failed: ' + (e as Error).message);
      return null;
    }
  }, [client, refreshBalances]);

  const fetchMarket = useCallback(async (marketPda: string) => {
    if (!client) return null;
    try {
      const market = new PublicKey(marketPda);
      const account = await client.fetchMarket(market);
      return account ? normalizeMarket(account) : null;
    } catch {
      return null;
    }
  }, [client]);

  const fetchAllMarkets = useCallback(async () => {
    if (!client) return [];
    try {
      const allMarkets = await client.program.account.market.all();
      const pdas = allMarkets.map((m: { publicKey: PublicKey }) => m.publicKey);
      return await fetchMarkets(client, pdas);
    } catch {
      return [];
    }
  }, [client]);

  const getMarketState = useCallback((market: MarketAccount): MarketState => {
    return marketStateHelper(market);
  }, []);

  const getSwapQuote = useCallback((
    market: MarketAccount,
    direction: SwapDirection,
    amountIn: number
  ): SwapQuote => {
    return quoteSwap(market, direction, amountIn);
  }, []);

  const getMinOutput = useCallback((quote: SwapQuote): number => {
    return minOutput(quote);
  }, []);

  return {
    client,
    connection,
    wallet,
    loading,
    error,
    balances,
    refreshBalances,
    claimFaucet,
    createMarket,
    swap,
    resolveMarket,
    claimWinnings,
    fetchMarket,
    fetchAllMarkets,
    getMarketState,
    getSwapQuote,
    getMinOutput,
  };
}

function loadWalletFromStorage(): WalletData | null {
  try {
    const stored = localStorage.getItem('prediction-desk-wallet');
    if (stored) return JSON.parse(stored);
  } catch {}
  return null;
}

function generateAndStoreWallet(): WalletData {
  const keypair = Keypair.generate();
  const wallet: WalletData = {
    publicKey: keypair.publicKey.toBase58(),
    secretKey: Array.from(keypair.secretKey),
  };
  localStorage.setItem('prediction-desk-wallet', JSON.stringify(wallet));
  return wallet;
}
