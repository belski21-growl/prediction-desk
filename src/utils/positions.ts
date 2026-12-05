import type { PositionData } from '../types';

const POSITIONS_STORAGE_KEY = 'prediction-desk-positions';

export function loadPositions(): Record<string, PositionData> {
  try {
    const stored = localStorage.getItem(POSITIONS_STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored) as Record<string, PositionData>;
    }
  } catch {
    // Ignore parse errors
  }
  return {};
}

export function savePositions(positions: Record<string, PositionData>): void {
  localStorage.setItem(POSITIONS_STORAGE_KEY, JSON.stringify(positions));
}

export function getPosition(marketPda: string): PositionData {
  const positions = loadPositions();
  return positions[marketPda] || {
    yesBalance: 0,
    noBalance: 0,
    costBasisYes: 0,
    costBasisNo: 0,
  };
}

export function updatePositionAfterBuyYes(
  marketPda: string,
  usdcSpent: number,
  yesReceived: number
): PositionData {
  const positions = loadPositions();
  const current = positions[marketPda] || {
    yesBalance: 0,
    noBalance: 0,
    costBasisYes: 0,
    costBasisNo: 0,
  };
  
  const newYesBalance = current.yesBalance + yesReceived;
  const newCostBasisYes = current.costBasisYes + usdcSpent;
  
  const updated = {
    ...current,
    yesBalance: newYesBalance,
    costBasisYes: newCostBasisYes,
  };
  
  positions[marketPda] = updated;
  savePositions(positions);
  return updated;
}

export function updatePositionAfterBuyNo(
  marketPda: string,
  usdcSpent: number,
  noReceived: number
): PositionData {
  const positions = loadPositions();
  const current = positions[marketPda] || {
    yesBalance: 0,
    noBalance: 0,
    costBasisYes: 0,
    costBasisNo: 0,
  };
  
  const newNoBalance = current.noBalance + noReceived;
  const newCostBasisNo = current.costBasisNo + usdcSpent;
  
  const updated = {
    ...current,
    noBalance: newNoBalance,
    costBasisNo: newCostBasisNo,
  };
  
  positions[marketPda] = updated;
  savePositions(positions);
  return updated;
}

export function updatePositionAfterSellYes(
  marketPda: string,
  yesSold: number,
  _usdcReceived: number
): PositionData {
  const positions = loadPositions();
  const current = positions[marketPda] || {
    yesBalance: 0,
    noBalance: 0,
    costBasisYes: 0,
    costBasisNo: 0,
  };
  
  if (current.yesBalance <= 0) return current;
  
  const sellRatio = yesSold / current.yesBalance;
  const costBasisReduction = current.costBasisYes * sellRatio;
  
  const updated = {
    ...current,
    yesBalance: current.yesBalance - yesSold,
    costBasisYes: current.costBasisYes - costBasisReduction,
  };
  
  positions[marketPda] = updated;
  savePositions(positions);
  return updated;
}

export function updatePositionAfterSellNo(
  marketPda: string,
  noSold: number,
  _usdcReceived: number
): PositionData {
  const positions = loadPositions();
  const current = positions[marketPda] || {
    yesBalance: 0,
    noBalance: 0,
    costBasisYes: 0,
    costBasisNo: 0,
  };
  
  if (current.noBalance <= 0) return current;
  
  const sellRatio = noSold / current.noBalance;
  const costBasisReduction = current.costBasisNo * sellRatio;
  
  const updated = {
    ...current,
    noBalance: current.noBalance - noSold,
    costBasisNo: current.costBasisNo - costBasisReduction,
  };
  
  positions[marketPda] = updated;
  savePositions(positions);
  return updated;
}

export function calculatePnl(
  position: PositionData,
  yesPrice: number
): { pnlYes: number; pnlNo: number; totalPnl: number } {
  const yesValue = position.yesBalance * yesPrice;
  const noValue = position.noBalance * (1 - yesPrice);
  const totalValue = yesValue + noValue;
  const totalCost = position.costBasisYes + position.costBasisNo;
  const totalPnl = totalValue - totalCost;
  
  return {
    pnlYes: yesValue - position.costBasisYes,
    pnlNo: noValue - position.costBasisNo,
    totalPnl,
  };
}

export function resetPosition(marketPda: string): void {
  const positions = loadPositions();
  delete positions[marketPda];
  savePositions(positions);
}
