import type { Book, BookLevel, Candle, Market, Trade } from '../shared/model.js'
import { array, number, record, string } from './info.js'

export function applyContext(market: Market, value: unknown, time: number): Market {
  const item = record(value)
  if (!Object.keys(item).length) return market
  const mark = number(item.markPx)
  const price = mark ?? number(item.midPx)
  const previous = number(item.prevDayPx)
  return {
    ...market, price, mark: market.kind === 'spot' ? null : mark, updatedAt: time, volume: number(item.dayNtlVlm),
    change: price !== null && previous !== null && previous > 0 ? (price / previous - 1) * 100 : null,
    funding: market.kind === 'spot' ? null : number(item.funding),
    openInterest: market.kind === 'spot' ? null : number(item.openInterest),
    oracle: market.kind === 'spot' ? null : number(item.oraclePx),
  }
}

export function normalizeCatalog(metas: unknown, dexList: unknown, spotResult: unknown, nativeResult: unknown, time: number) {
  const [spotMeta, spotContexts] = array(spotResult)
  const tokenNames = new Map(array(record(spotMeta).tokens).map(value => {
    const token = record(value)
    return [number(token.index), string(token.name)]
  }))
  const markets = new Map<string, Market>()
  const perps = new Map<string, string[]>()
  const dexes = array(dexList)
  const [nativeMeta, nativeContexts] = array(nativeResult)
  const nativeByCoin = new Map(array(record(nativeMeta).universe).map((item, index) =>
    [string(record(item).name), array(nativeContexts)[index]],
  ))
  for (const [index, rawMeta] of array(metas).entries()) {
    const meta = record(rawMeta)
    const universe = array(meta.universe).map(record)
    const dex = record(dexes[index])
    const venueId = index === 0 ? '' : string(dex.name) || string(universe[0]?.name).split(':')[0]
    if (index > 0 && !venueId) continue
    const venue = index === 0 ? 'Hyperliquid' : string(dex.fullName) || venueId.toUpperCase()
    perps.set(venueId, universe.map(item => string(item.name)))
    for (const item of universe) {
      const id = string(item.name)
      if (!id || item.isDelisted === true) continue
      const market: Market = {
        id, symbol: id.split(':').at(-1)!, venue, venueId, kind: index === 0 ? 'native' : 'hip3',
        collateral: tokenNames.get(number(meta.collateralToken)) || null,
        price: null, volume: null, change: null, funding: null, oracle: null, openInterest: null, updatedAt: null,
      }
      const nativeContext = nativeByCoin.get(id)
      markets.set(id, index === 0 ? applyContext(market, nativeContext, time) : market)
    }
  }
  const spotByCoin = new Map(array(spotContexts).map(item => [string(record(item).coin), item]))
  for (const pair of array(record(spotMeta).universe).map(record)) {
    const id = string(pair.name)
    const [base, quote] = array(pair.tokens).map(number)
    const baseName = tokenNames.get(base)
    const quoteName = tokenNames.get(quote)
    if (!id || !baseName || !quoteName) continue
    markets.set(id, applyContext({
      id, symbol: baseName + '/' + quoteName, venue: 'Hyperliquid Spot', venueId: 'spot', kind: 'spot',
      collateral: quoteName, price: null, volume: null, change: null, funding: null, oracle: null, openInterest: null, updatedAt: null,
    }, spotByCoin.get(id), time))
  }
  return { markets, perps }
}

export function normalizeCandle(value: unknown): Candle | null {
  const row = record(value)
  const time = number(row.t)
  const open = number(row.o)
  const high = number(row.h)
  const low = number(row.l)
  const close = number(row.c)
  const volume = number(row.v)
  if (time === null || open === null || high === null || low === null || close === null || volume === null) return null
  return { time, open, high, low, close, volume }
}
const present = <T>(value: T | null): value is T => value !== null
export function normalizeBook(value: unknown): Book | null {
  const row = record(value)
  const time = number(row.time)
  if (time === null) return null
  const levels = (x: unknown): BookLevel[] => array(x).slice(0, 20).map(value => {
    const item = record(value)
    const price = number(item.px)
    const size = number(item.sz)
    return price !== null && size !== null ? { price, size, orders: number(item.n) ?? 0 } : null
  }).filter(present)
  const [bids, asks] = array(row.levels).map(levels)
  return { time, bids: bids ?? [], asks: asks ?? [] }
}
export function normalizeTrades(value: unknown): Trade[] {
  return array(value).map((raw): Trade | null => {
    const item = record(raw)
    const time = number(item.time)
    const price = number(item.px)
    const size = number(item.sz)
    const tid = number(item.tid)
    if (time === null || price === null || size === null || tid === null) return null
    return { id: `${time}/${string(item.coin)}/${tid}`, time, price, size, side: item.side === 'B' ? 'buy' : 'sell' }
  }).filter(present).sort((a, b) => b.time - a.time)
}
