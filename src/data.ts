import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Book, Candle, MarketDetail, MarketList, MarketRange, Trade } from '../shared/model'

export const endpoint = (path: string, params: Record<string, string> = {}) =>
  path + (Object.keys(params).length ? '?' + new URLSearchParams(params) : '')

export class DataRequestError extends Error {
  constructor(message: string, public status: number, public retryAfter: number) { super(message) }
}

export async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    const retryAfter = Number(response.headers.get('Retry-After'))
    throw new DataRequestError(data.error || 'Data could not be loaded.', response.status, retryAfter > 0 ? retryAfter : 30)
  }
  return await response.json() as T
}

export function useResource<T>(path: string | null, interval = 0) {
  const [value, setValue] = useState<{ path: string; data?: T; error?: string }>()
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => setRevision(value => value + 1), [])
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    let busy = false
    const request = async () => {
      if (busy || controller.signal.aborted) return
      busy = true
      try {
        const data = await get<T>(path, controller.signal)
        if (!controller.signal.aborted) setValue({ path, data })
      } catch (error) {
        if (!controller.signal.aborted) setValue(previous => ({
          path, data: previous?.path === path ? previous.data : undefined,
          error: error instanceof Error ? error.message : 'Data could not be loaded.',
        }))
      } finally { busy = false }
    }
    void request()
    const timer = interval ? setInterval(() => { if (!document.hidden) void request() }, interval) : undefined
    return () => { controller.abort(); clearInterval(timer) }
  }, [path, revision, interval])
  return { data: value?.path === path ? value?.data : undefined, error: value?.path === path ? value?.error : undefined, reload }
}

const merge = <T,>(old: T[], next: T[], key: (item: T) => string | number) =>
  [...new Map([...old, ...next].map(item => [key(item), item])).values()]

interface LiveDetail {
  key: string
  candles: Candle[]
  book?: Book
  trades: Trade[]
}
export function useMarketData(id: string | null, range: MarketRange, enabled: boolean) {
  const [liveList, setLiveList] = useState<MarketList>()
  const [transport, setTransport] = useState<{ key: string; connected: boolean }>()
  const [detail, setDetail] = useState<LiveDetail>()
  const key = id ? id + '/' + range : ''
  const connected = enabled && transport?.key === key && transport.connected
  const markets = useResource<MarketList>('/api/markets', connected ? 0 : 15_000)
  const market = useResource<MarketDetail>(id ? endpoint('/api/market', { id, range }) : null, connected ? 0 : 30_000)
  const loadMarket = market.reload

  useEffect(() => {
    if (!enabled) return
    let active = true
    let connectedBefore = false
    let source: EventSource | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    const change = (edit: (previous: LiveDetail) => LiveDetail) => {
      setDetail(previous => edit(previous?.key === key ? previous : { key, candles: [], trades: [] }))
    }
    const connect = () => {
      const stream = new EventSource(endpoint('/api/events', id ? { market: id, range } : {}))
      source = stream
      const receive = <T,>(event: string, fn: (data: T) => void) => {
        stream.addEventListener(event, value => {
          if (active && source === stream) fn(JSON.parse((value as MessageEvent<string>).data) as T)
        })
      }
      stream.onopen = () => {
        if (!active) return
        setTransport({ key, connected: true })
        if (connectedBefore) loadMarket()
        connectedBefore = true
      }
      stream.onerror = () => {
        if (!active || source !== stream) return
        stream.close()
        setTransport({ key, connected: false })
        retry = setTimeout(connect, 3000)
      }
      stream.addEventListener('resync', () => { if (active) loadMarket() })
      receive<MarketList>('markets', data => setLiveList(data))
      receive<Candle>('candle', candle => change(previous => ({
        ...previous, candles: merge(previous.candles, [candle], item => item.time).sort((a, b) => a.time - b.time).slice(-800),
      })))
      receive<Book>('book', book => change(previous => ({ ...previous, book })))
      receive<Trade[]>('trades', trades => change(previous => ({
        ...previous, trades: merge(previous.trades, trades, item => item.id).sort((a, b) => b.time - a.time).slice(0, 50),
      })))
    }
    connect()
    return () => { active = false; clearTimeout(retry); source?.close() }
  }, [enabled, id, key, range, loadMarket])

  const list = (liveList?.updatedAt ?? 0) >= (markets.data?.updatedAt ?? 0) ? liveList ?? markets.data : markets.data
  const current = detail?.key === key ? detail : undefined
  const candles = useMemo(() => merge(market.data?.candles ?? [], current?.candles ?? [], item => item.time).sort((a, b) => a.time - b.time), [market.data?.candles, current?.candles])
  const trades = useMemo(() => merge(market.data?.trades ?? [], current?.trades ?? [], item => item.id).sort((a, b) => b.time - a.time).slice(0, 50), [market.data?.trades, current?.trades])
  return {
    list, connected, listError: markets.error, reloadList: markets.reload, error: market.error, reload: market.reload,
    snapshot: market.data, candles, trades,
    book: (current?.book?.time ?? 0) >= (market.data?.book?.time ?? 0) ? current?.book ?? market.data?.book : market.data?.book,
  }
}
