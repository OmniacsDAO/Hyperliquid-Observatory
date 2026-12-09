import type { Candle, Market, MarketTrends, MarginTier, SimulationMarket, TrendReading } from '../shared/model.js'
import { marketRanges } from '../shared/model.js'
import { readTrend, trendIntervals } from '../shared/trends.js'
import { array, InfoClient, number, record, RequestError } from './info.js'
import { normalizeCandle } from './normalize.js'

async function candles(info: InfoClient, coin: string, interval: string, startTime: number, endTime: number, ttl: number, weight: number): Promise<Candle[]> {
  const raw = await info.get({ type: 'candleSnapshot', req: { coin, interval, startTime, endTime } }, ttl, weight)
  return [...new Map(array(raw).map(normalizeCandle).flatMap(item => item ? [[item.time, item] as const] : [])).values()].sort((a, b) => a.time - b.time)
}

export async function marketTrends(info: InfoClient, market: Market, now = Date.now()): Promise<MarketTrends> {
  async function load(interval: TrendReading['interval']) {
    const duration = trendIntervals[interval]
    const closedAt = Math.floor(now / duration) * duration
    const result = await candles(info, market.id, interval, closedAt - 22 * duration, closedAt - 1, duration, 22)
    return readTrend(result, interval, closedAt)
  }
  const [hourly, daily] = await Promise.allSettled([load('1h'), load('1d')])
  if (hourly.status === 'rejected' && daily.status === 'rejected') throw hourly.reason
  return { hourly: hourly.status === 'fulfilled' ? hourly.value : null, daily: daily.status === 'fulfilled' ? daily.value : null }
}

const isLeverage = (value: number | null): value is number => value !== null && Number.isInteger(value) && value >= 1

export async function simulationMarket(info: InfoClient, market: Market): Promise<SimulationMarket> {
  if (market.kind === 'spot') throw new RequestError('Trade simulation is available for perpetuals.', 400)
  const metadata = record(await info.get({ type: 'meta', dex: market.venueId }, 120_000))
  const asset = array(metadata.universe).map(record).find(item => item.name === market.id)
  const tableId = number(asset?.marginTableId)
  const maxLeverage = number(asset?.maxLeverage)
  const sizeDecimals = number(asset?.szDecimals)
  if (tableId === null || !Number.isInteger(tableId) || !isLeverage(maxLeverage) || sizeDecimals === null || !Number.isInteger(sizeDecimals) || sizeDecimals < 0 || sizeDecimals > 12) {
    throw new RequestError('Hyperliquid margin rules are unavailable for this market.')
  }

  let tiers: MarginTier[]
  if (tableId > 0 && tableId < 50) {
    tiers = [{ lowerBound: 0, maxLeverage: tableId }]
  } else {
    const table = array(metadata.marginTables).find(item => Array.isArray(item) && number(item[0]) === tableId)
    const raw = Array.isArray(table) ? array(record(table[1]).marginTiers) : []
    tiers = raw.map(record).flatMap(row => {
      const lowerBound = number(row.lowerBound)
      const leverage = number(row.maxLeverage)
      return lowerBound !== null && lowerBound >= 0 && isLeverage(leverage) ? [{ lowerBound, maxLeverage: leverage }] : []
    }).sort((a, b) => a.lowerBound - b.lowerBound)
    if (tiers.length !== raw.length || tiers[0]?.lowerBound !== 0 || tiers.some((tier, index) => index > 0 && (tier.lowerBound <= tiers[index - 1].lowerBound || tier.maxLeverage > tiers[index - 1].maxLeverage))) {
      throw new RequestError('Hyperliquid margin tiers are unavailable for this market.')
    }
  }

  const now = Math.floor(Date.now() / 60_000) * 60_000
  const spec = marketRanges['24h']
  const history = await candles(info, market.id, spec.interval, now - spec.duration, now + 60_000, 30_000, 21 + Math.ceil(spec.bars / 60)).catch(() => [])
  return { market, maxLeverage, sizeDecimals, tiers, candles: history }
}
