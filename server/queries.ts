import { marketRanges } from '../shared/model.js'
import type { Balance, Fill, FundingPayment, FundingRate, History, Market, MarketDetail, MarketRange, Order, Point, Position, WalletRange, WalletSummary } from '../shared/model.js'
import { array, InfoClient, number, pairs, record, string } from './info.js'
import { normalizeBook, normalizeCandle, normalizeTrades } from './normalize.js'

const day = 86_400_000
const present = <T>(value: T | null): value is T => value !== null
const roundedMinute = () => Math.floor(Date.now() / 60_000) * 60_000
const descending = (a: { time: number }, b: { time: number }) => b.time - a.time
const perpRanges = { perpDay: 'day', perpWeek: 'week', perpMonth: 'month', perpAllTime: 'allTime' } as const

export async function marketDetail(info: InfoClient, market: Market, range: MarketRange): Promise<MarketDetail> {
  const spec = marketRanges[range]
  const now = roundedMinute()
  const start = now - spec.duration
  const results = await Promise.allSettled([
    info.get({ type: 'candleSnapshot', req: { coin: market.id, interval: spec.interval, startTime: start, endTime: now + 60_000 } }, 30_000, 21 + Math.ceil(spec.bars / 60)),
    info.get({ type: 'l2Book', coin: market.id }, 2500, 2),
    info.get({ type: 'recentTrades', coin: market.id }, 2500, 21),
    market.kind === 'spot' ? Promise.resolve([]) : marketFunding(info, market.id, start, now),
  ])
  const unavailable: string[] = []
  const data = results.map((entry, index) => {
    if (entry.status === 'fulfilled') return entry.value
    unavailable.push(['chart', 'order book', 'trades', 'funding'][index])
    return null
  })
  return {
    market,
    candles: [...new Map(array(data[0]).map(normalizeCandle).filter(present).map(item => [item.time, item])).values()].sort((a, b) => a.time - b.time),
    book: normalizeBook(data[1]), trades: normalizeTrades(data[2]), funding: data[3] as FundingRate[] ?? [], unavailable,
  }
}

async function marketFunding(info: InfoClient, coin: string, start: number, now: number): Promise<FundingRate[]> {
  const interval = 20 * 24 * 3_600_000
  const chunks: Promise<unknown>[] = []
  for (let time = start; time <= now; time += interval) {
    const end = Math.min(time + interval - 1, now)
    chunks.push(info.get({ type: 'fundingHistory', coin, startTime: time, endTime: end }, 55_000, 20 + Math.ceil((end - time + 1) / 3_600_000 / 20)))
  }
  return (await Promise.all(chunks)).flatMap(raw => array(raw).map(value => {
    const item = record(value)
    const time = number(item.time)
    const rate = number(item.fundingRate)
    return time === null || rate === null ? null : { time, rate }
  }).filter(present)).sort((a, b) => a.time - b.time)
}

export async function walletSummary(info: InfoClient, address: string, venues: WalletSummary['venues']): Promise<WalletSummary> {
  const requests = [
    { label: 'portfolio', result: info.get({ type: 'portfolio', user: address }, 25_000) },
    { label: 'balances', result: info.get({ type: 'spotClearinghouseState', user: address }, 18_000, 2) },
    { label: 'account mode', result: info.get({ type: 'userAbstraction', user: address }, 300_000) },
    ...venues.map(venue => ({ label: venue.label + ' positions', result: info.get({ type: 'clearinghouseState', user: address, dex: venue.id }, 18_000, 2) })),
  ]
  const unavailable: string[] = []
  const data = (await Promise.allSettled(requests.map(item => item.result))).map((entry, index) => {
    if (entry.status === 'fulfilled') return entry.value
    unavailable.push(requests[index].label)
    return null
  })
  if (unavailable.length === requests.length) throw new Error('The wallet data source is temporarily unavailable.')
  const histories: Partial<Record<WalletRange, History>> = {}
  const perpPnlHistory: Partial<Record<WalletRange, Point[]>> = {}
  const tradingVolume: WalletSummary['tradingVolume'] = { portfolio: {}, perps: {} }
  for (const [range, value] of pairs(data[0])) {
    const item = record(value)
    if (range === 'day' || range === 'week' || range === 'month' || range === 'allTime') {
      histories[range] = { equity: walletPoints(item.accountValueHistory), pnl: walletPoints(item.pnlHistory) }
      tradingVolume.portfolio[range] = number(item.vlm)
    } else if (Object.hasOwn(perpRanges, range)) {
      const period = perpRanges[range as keyof typeof perpRanges]
      perpPnlHistory[period] = walletPoints(item.pnlHistory)
      tradingVolume.perps[period] = number(item.vlm)
    }
  }
  const equitySample = Object.values(histories).flatMap(history => history.equity.slice(-1)).sort(descending)[0]
  const account = record(data[1])
  const mode = string(data[2]) || null
  const unified = mode === 'unifiedAccount' || mode === 'portfolioMargin'
  const availableByToken = new Map(array(account.tokenToAvailableAfterMaintenance).flatMap(item => {
    if (!Array.isArray(item)) return []
    const index = number(item[0])
    const value = number(item[1])
    return index === null || value === null ? [] : [[index, value] as const]
  }))
  const balances: Balance[] = array(account.balances).map(record).flatMap(item => {
    const total = number(item.total)
    const index = number(item.token)
    const hold = number(item.hold)
    if (total === null || index === null || total === 0) return []
    const available = availableByToken.get(index) ?? (unified || hold === null || !mode ? null : total - hold)
    return [{ index, token: string(item.coin), total, available }]
  })
  const positions: Position[] = venues.flatMap((venue, index) =>
    array(record(data[index + 3]).assetPositions).map(record).flatMap(wrapper => {
      const item = record(wrapper.position)
      const leverage = record(item.leverage)
      const size = number(item.szi)
      if (!size) return []
      return [{
        coin: string(item.coin), venue: venue.label, venueId: venue.id, size, notional: number(item.positionValue),
        entry: number(item.entryPx), pnl: number(item.unrealizedPnl), leverage: number(leverage.value),
        marginMode: string(leverage.type), liquidation: number(item.liquidationPx),
      }]
    })).sort((a, b) => (b.notional ?? 0) - (a.notional ?? 0))
  return {
    address, equity: equitySample?.value ?? null, equityAt: equitySample?.time ?? null,
    histories, perpPnlHistory, tradingVolume, mode, positions, balances, venues, unavailable, updatedAt: Date.now(),
  }
}

function walletPoints(value: unknown): Point[] {
  const points = new Map<number, Point>()
  for (const row of array(value)) {
    if (!Array.isArray(row)) continue
    const time = number(row[0])
    const value = number(row[1])
    if (time !== null && value !== null) points.set(time, { time, value })
  }
  return [...points.values()].sort((a, b) => a.time - b.time)
}

export async function walletFills(info: InfoClient, address: string): Promise<Fill[]> {
  const value = await info.get({ type: 'userFills', user: address, aggregateByTime: false }, 20_000, 120)
  return array(value).map(record).flatMap(item => {
    const time = number(item.time)
    if (time === null) return []
    const coin = string(item.coin)
    return [{
      id: `${time}/${coin}/${item.tid}/${item.oid}`, time, coin, direction: string(item.dir) || (item.side === 'B' ? 'Buy' : 'Sell'),
      price: number(item.px), size: number(item.sz), pnl: number(item.closedPnl), fee: number(item.fee), feeToken: string(item.feeToken),
    }]
  }).sort(descending).slice(0, 100)
}

export async function walletOrders(info: InfoClient, address: string, dex: string): Promise<Order[]> {
  const value = await info.get({ type: 'frontendOpenOrders', user: address, dex }, 15_000)
  return array(value).map(record).flatMap(item => {
    const time = number(item.timestamp)
    if (time === null) return []
    const trigger = number(item.triggerPx)
    return [{
      id: String(item.oid), time, coin: string(item.coin), side: item.side === 'B' ? 'Buy' : 'Sell', type: string(item.orderType),
      price: number(item.limitPx), triggerPrice: trigger && trigger > 0 ? trigger : null, size: number(item.sz),
    }]
  }).sort(descending).slice(0, 100)
}

export async function walletFunding(info: InfoClient, address: string, range: '1d' | '7d'): Promise<FundingPayment[]> {
  const now = roundedMinute()
  const value = await info.get({ type: 'userFunding', user: address, startTime: now - (range === '1d' ? day : 7 * day) }, 50_000, 45)
  return array(value).map(record).flatMap(item => {
    const delta = record(item.delta)
    const time = number(item.time)
    if (time === null) return []
    const coin = string(delta.coin)
    return [{ id: `${time}/${coin}/${string(item.hash)}`, time, coin, amount: number(delta.usdc), rate: number(delta.fundingRate) }]
  }).sort(descending).slice(0, 100)
}
