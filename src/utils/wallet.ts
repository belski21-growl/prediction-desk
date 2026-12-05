import { Keypair } from '@solana/web3.js';
import type { WalletData } from '../types';

const WALLET_STORAGE_KEY = 'prediction-desk-wallet';

export function generateWallet(): WalletData {
  const keypair = Keypair.generate();
  return {
    publicKey: keypair.publicKey.toBase58(),
    secretKey: Array.from(keypair.secretKey),
  };
}

export function loadWallet(): WalletData | null {
  try {
    const stored = localStorage.getItem(WALLET_STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored) as WalletData;
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

export function saveWallet(wallet: WalletData): void {
  localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(wallet));
}

export function clearWallet(): void {
  localStorage.removeItem(WALLET_STORAGE_KEY);
}

export function getKeypair(wallet: WalletData): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(wallet.secretKey));
}

export function shortenAddress(address: string, chars = 4): string {
  if (address.length <= chars * 2) return address;
  return `${address.slice(0, chars)}...${address.slice(-chars)}`;
}
