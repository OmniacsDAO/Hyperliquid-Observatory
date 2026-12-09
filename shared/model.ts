export type MarketKind = 'native' | 'hip3' | 'spot'
export type FeedState = 'live' | 'snapshot' | 'stale' | 'connecting'
export type MarketRange = '24h' | '7d' | '30d'
export const marketRanges = {
  '24h': { interval: '5m', duration: 86_400_000, bars: 288 },
  '7d': { interval: '15m', duration: 604_800_000, bars: 672 },
  '30d': { interval: '1h', duration: 2_592_000_000, bars: 720 },
} as const

export interface Market {
  id: string
  symbol: string
  venue: string
  venueId: string
  kind: MarketKind
  collateral: string | null
  price: number | null
  mark?: number | null
  change: number | null
  volume: number | null
  funding: number | null
  openInterest: number | null
  oracle: number | null
  updatedAt: number | null
}

export interface MarketList {
  markets: Market[]
  state: FeedState
  updatedAt: number | null
}
export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}
export interface BookLevel { price: number; size: number; orders: number }
export interface Book { time: number; bids: BookLevel[]; asks: BookLevel[] }
export interface Trade { id: string; time: number; price: number; size: number; side: 'buy' | 'sell' }
export interface FundingRate { time: number; rate: number }
export interface MarketDetail {
  market: Market
  candles: Candle[]
  book: Book | null
  trades: Trade[]
  funding: FundingRate[]
  unavailable: string[]
}
export interface Point { time: number; value: number }
export type WalletRange = 'day' | 'week' | 'month' | 'allTime'
export type WalletScope = 'portfolio' | 'perps'
export interface History { equity: Point[]; pnl: Point[] }
export interface Position {
  coin: string
  venue: string
  venueId: string
  size: number
  notional: number | null
  entry: number | null
  pnl: number | null
  leverage: number | null
  marginMode: string
  liquidation: number | null
}
export interface Balance { token: string; index: number; total: number; available: number | null }
export interface WalletSummary {
  address: string
  equity: number | null
  equityAt: number | null
  histories: Partial<Record<WalletRange, History>>
  perpPnlHistory: Partial<Record<WalletRange, Point[]>>
  tradingVolume: Record<WalletScope, Partial<Record<WalletRange, number | null>>>
  mode: string | null
  positions: Position[]
  balances: Balance[]
  venues: { id: string; label: string }[]
  unavailable: string[]
  updatedAt: number
}
export interface Fill {
  id: string; time: number; coin: string; direction: string; price: number | null
  size: number | null; pnl: number | null; fee: number | null; feeToken: string
}
export interface Order {
  id: string; time: number; coin: string; side: string; type: string
  price: number | null; triggerPrice: number | null; size: number | null
}
export interface FundingPayment { id: string; time: number; coin: string; amount: number | null; rate: number | null }
export const walletAddress = /^0x[0-9a-fA-F]{40}$/

export interface PositionFill {
  id: string
  coin: string
  time: number
  side: 'buy' | 'sell'
  start: string
  size: string
  pnl: number | null
  fee: number | null
  feeToken: string
}

export interface ClosedHistoryPage {
  fills: PositionFill[]
  sourceCount: number
  next: string | null
  endReason: 'source' | 'boundary' | null
  progress?: 'narrowing' | 'gap'
}

export interface ClosedPosition {
  id: string
  coin: string
  side: 'long' | 'short'
  openedAt: number | null
  closedAt: number
  complete: boolean
  pnl: number | null
  fees: Record<string, number>
  feesComplete: boolean
}

export interface MarginTier { lowerBound: number; maxLeverage: number }
export interface SimulationMarket {
  market: Market
  maxLeverage: number
  sizeDecimals: number
  tiers: MarginTier[]
  candles: Candle[]
}

export interface TrendReading {
  interval: '1h' | '1d'
  direction: 'Up' | 'Down' | 'Mixed'
  close: number
  average: number
  closedAt: number
}

export interface MarketTrends {
  hourly: TrendReading | null
  daily: TrendReading | null
}
