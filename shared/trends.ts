import type { Candle, TrendReading } from './model.js'

export const trendIntervals = { '1h': 3_600_000, '1d': 86_400_000 } as const

export function readTrend(candles: Candle[], interval: TrendReading['interval'], closedAt: number): TrendReading | null {
  const duration = trendIntervals[interval]
  const size = 20
  const byTime = new Map(candles.map(candle => [candle.time, candle.close]))
  const closes = Array.from({ length: size + 1 }, (_, index) => byTime.get(closedAt - (size + 1 - index) * duration))
  if (!closes.every((value): value is number => value !== undefined && value > 0)) return null
  const close = closes[size]
  const average = closes.slice(1).reduce((sum, value) => sum + value, 0) / size
  const slope = close - closes[0]
  const direction = close > average && slope > 0 ? 'Up' : close < average && slope < 0 ? 'Down' : 'Mixed'
  return { interval, direction, close, average, closedAt }
}
