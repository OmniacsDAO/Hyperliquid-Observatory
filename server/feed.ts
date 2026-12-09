import { marketRanges } from '../shared/model.js'
import type { Market, MarketList, MarketRange } from '../shared/model.js'
import { array, InfoClient, number, pairs, record, string } from './info.js'
import { applyContext, normalizeBook, normalizeCandle, normalizeCatalog, normalizeTrades } from './normalize.js'

type Subscription = Record<string, string>
type Listener = (event: string, payload: unknown) => void

export class MarketFeed {
  private socket?: WebSocket
  private heartbeat?: ReturnType<typeof setInterval>
  private retry?: ReturnType<typeof setTimeout>
  private timer?: ReturnType<typeof setInterval>
  private stopped = false
  private attempts = 0
  private opened = false
  private catalogAt = 0
  private nextRefresh = 0
  private updatesAt = 0
  private perpAt = 0
  private lastFrame = 0
  private lastBroadcast = 0
  private markets = new Map<string, Market>()
  private perps = new Map<string, string[]>()
  private contexts = new Map<string, unknown>()
  private clients = new Set<{ listen: Listener; market?: string; interval?: string }>()
  private subscriptions = new Map<string, { value: Subscription; count: number }>()
  private loading?: Promise<void>

  constructor(private info: InfoClient, private url = 'wss://api.hyperliquid.xyz/ws') {}

  start() {
    this.connect()
    this.timer = setInterval(() => {
      void this.refresh().catch(() => undefined)
      this.publish()
    }, 5000)
    void this.refresh().catch(() => undefined)
  }

  stop() {
    this.stopped = true
    clearInterval(this.timer)
    clearInterval(this.heartbeat)
    clearTimeout(this.retry)
    this.socket?.close()
  }

  snapshot(): MarketList {
    const age = Date.now() - this.updatesAt
    const live = this.socket?.readyState === WebSocket.OPEN && Date.now() - this.perpAt < 45_000
    return {
      markets: [...this.markets.values()],
      updatedAt: this.updatesAt || null,
      state: !this.markets.size ? 'connecting' : age > 95_000 ? 'stale' : live ? 'live' : 'snapshot',
    }
  }

  market(id: string) { return this.markets.get(id) }
  venues() {
    return [...this.perps].map(([id, ids]) => ({
      id, label: id === '' ? 'Hyperliquid' : ids.map(key => this.markets.get(key)?.venue).find(Boolean) ?? id.toUpperCase(),
    }))
  }
  get clientCount() { return this.clients.size }

  async ready() {
    if (!this.markets.size) await this.refresh()
  }

  subscribe(listen: Listener, market?: string, range?: MarketRange) {
    const interval = range && marketRanges[range].interval
    const client = { listen, market, interval }
    this.clients.add(client)
    const wanted: Subscription[] = market && interval ? [
      { type: 'candle', coin: market, interval }, { type: 'trades', coin: market },
      { type: 'l2Book', coin: market }, { type: 'activeAssetCtx', coin: market },
    ] : []
    for (const item of wanted) {
      const key = JSON.stringify(item)
      const existing = this.subscriptions.get(key)
      if (existing) existing.count++
      else {
        this.subscriptions.set(key, { value: item, count: 1 })
        this.send('subscribe', item)
      }
    }
    listen('markets', this.snapshot())
    return () => {
      if (!this.clients.delete(client)) return
      for (const item of wanted) {
        const key = JSON.stringify(item)
        const existing = this.subscriptions.get(key)
        if (existing && --existing.count === 0) {
          this.subscriptions.delete(key)
          this.send('unsubscribe', item)
        }
      }
    }
  }

  private refresh() {
    if (this.loading) return this.loading
    if (Date.now() < this.nextRefresh || Date.now() - this.catalogAt < 25_000) return Promise.resolve()
    this.loading = this.load().catch(error => {
      this.nextRefresh = Date.now() + 20_000
      throw error
    }).finally(() => { this.loading = undefined })
    return this.loading
  }

  private async load() {
    const [metas, dexes, spot, native] = await Promise.all([
      this.info.get({ type: 'allPerpMetas' }, 120_000),
      this.info.get({ type: 'perpDexs' }, 120_000),
      this.info.get({ type: 'spotMetaAndAssetCtxs' }, 24_000),
      this.info.get({ type: 'metaAndAssetCtxs' }, 24_000),
    ])
    const now = Date.now()
    const { markets, perps } = normalizeCatalog(metas, dexes, spot, native, now)
    if (!markets.size) throw new Error('Hyperliquid returned an empty market catalog.')
    for (const [id, previous] of this.markets) {
      const item = markets.get(id)
      if (item?.kind === 'hip3' && previous.updatedAt) markets.set(id, { ...previous, venue: item.venue, collateral: item.collateral })
    }
    this.markets = markets
    this.perps = perps
    this.catalogAt = now
    this.updatesAt = now
    for (const [dex, context] of this.contexts) this.applyVenue(dex, context, this.perpAt)
    this.publish(true)
    if (now - this.perpAt > 45_000) {
      await Promise.allSettled(this.venues().filter(venue => venue.id).map(async venue => {
        const response = await this.info.get({ type: 'metaAndAssetCtxs', dex: venue.id }, 85_000)
        if (Date.now() - this.perpAt < 45_000 || this.stopped) return
        const [meta, rows] = array(response)
        for (const [index, asset] of array(record(meta).universe).entries()) {
          const id = string(record(asset).name)
          const market = this.markets.get(id)
          if (market) this.markets.set(id, applyContext(market, array(rows)[index], now))
        }
      }))
      this.publish(true)
    }
  }

  private applyVenue(venue: string, raw: unknown, time: number) {
    const ids = this.perps.get(venue)
    const rows = array(raw)
    if (!ids || ids.length !== rows.length) return
    for (const [index, id] of ids.entries()) {
      const market = this.markets.get(id)
      if (market && (market.updatedAt ?? 0) <= time) this.markets.set(id, applyContext(market, rows[index], time))
    }
    if (time > this.updatesAt) this.updatesAt = time
  }

  private publish(force = false) {
    if (!this.clients.size || (!force && Date.now() - this.lastBroadcast < 4000)) return
    this.lastBroadcast = Date.now()
    const data = this.snapshot()
    for (const client of this.clients) client.listen('markets', data)
  }

  private send(method: string, subscription: Subscription) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ method, subscription }))
  }

  private connect() {
    if (this.stopped) return
    const socket = new WebSocket(this.url)
    this.socket = socket
    socket.addEventListener('open', () => {
      this.lastFrame = Date.now()
      this.send('subscribe', { type: 'allDexsAssetCtxs' })
      for (const item of this.subscriptions.values()) this.send('subscribe', item.value)
      if (this.opened) for (const client of this.clients) client.listen('resync', {})
      this.opened = true
      this.heartbeat = setInterval(() => {
        if (Date.now() - this.lastFrame > 70_000) socket.close()
        else if (socket.readyState === WebSocket.OPEN) socket.send('{"method":"ping"}')
      }, 20_000)
    })
    socket.addEventListener('message', event => {
      this.lastFrame = Date.now()
      try { this.onMessage(JSON.parse(String(event.data))) }
      catch { /* Discard malformed payloads and keep the other subscriptions active. */ }
    })
    socket.addEventListener('error', () => socket.close())
    socket.addEventListener('close', () => {
      clearInterval(this.heartbeat)
      if (this.stopped) return
      this.publish(true)
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.attempts++, 5))
      this.retry = setTimeout(() => this.connect(), delay + Math.random() * 400)
    })
  }

  private onMessage(message: unknown) {
    const { channel, data } = record(message)
    const row = record(data)
    if (channel === 'allDexsAssetCtxs') {
      this.attempts = 0
      this.perpAt = Date.now()
      for (const [venue, context] of pairs(row.ctxs)) {
        this.contexts.set(venue, context)
        this.applyVenue(venue, context, this.perpAt)
      }
      this.publish()
    } else if (channel === 'activeAssetCtx' || channel === 'activeSpotAssetCtx') {
      const market = this.markets.get(string(row.coin))
      if (market) this.markets.set(market.id, applyContext(market, row.ctx, Date.now()))
    } else if (channel === 'candle' || channel === 'l2Book' || channel === 'trades') {
      const coin = channel === 'candle' ? row.s : channel === 'trades' ? record(array(data)[0]).coin : row.coin
      const value = channel === 'candle' ? normalizeCandle(data) : channel === 'l2Book' ? normalizeBook(data) : normalizeTrades(data)
      if (!value) return
      const event = channel === 'l2Book' ? 'book' : channel
      for (const client of this.clients) {
        if (client.market === coin && (channel !== 'candle' || client.interval === row.i)) client.listen(event, value)
      }
    }
  }
}
