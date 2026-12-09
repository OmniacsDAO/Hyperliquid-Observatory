import Fastify, { LogController } from 'fastify'
import staticFiles from '@fastify/static'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { marketRanges, walletAddress } from '../shared/model.js'
import type { MarketRange } from '../shared/model.js'
import { InfoClient, RequestError } from './info.js'
import { MarketFeed } from './feed.js'
import { closedHistoryPage } from './history.js'
import { marketTrends, simulationMarket } from './analysis.js'
import { marketDetail, walletFills, walletFunding, walletOrders, walletSummary } from './queries.js'

const info = new InfoClient()
const feed = new MarketFeed(info)
const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
  logController: new LogController({ disableRequestLogging: true }),
})
const activeStreams = new Set<() => void>()
const root = resolve('dist/web')

app.addHook('onRequest', async (_request, reply) => {
  reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer')
})

app.setErrorHandler((error, _request, reply) => {
  if (error instanceof RequestError) {
    if (error.retryAfter) reply.header('Retry-After', String(error.retryAfter))
    return reply.code(error.statusCode).send({ error: error.message })
  }
  app.log.warn({ kind: error instanceof Error ? error.name : 'unknown' }, 'Request failed')
  return reply.code(502).send({ error: 'Data is temporarily unavailable. Try again shortly.' })
})

app.get('/healthz', async () => ({ ok: true }))
app.get('/api/markets', async (_request, reply) => {
  await feed.ready()
  return reply.header('Cache-Control', 'no-store').send(feed.snapshot())
})
app.get<{ Querystring: { id?: string; range?: string } }>('/api/market', async (request, reply) => {
  const { id, range = '24h' } = request.query
  if (!Object.hasOwn(marketRanges, range)) throw new RequestError('Choose a supported chart range.', 400)
  await feed.ready()
  const market = id && feed.market(id)
  if (!market) throw new RequestError('That market is unavailable.', 404)
  return reply.header('Cache-Control', 'no-store').send(await marketDetail(info, market, range as MarketRange))
})
for (const [path, load] of [['simulation', simulationMarket], ['trends', marketTrends]] as const) {
  app.get<{ Querystring: { id?: string } }>('/api/market/' + path, async (request, reply) => {
    const { id } = request.query
    await feed.ready()
    const market = typeof id === 'string' && feed.market(id)
    if (!market) throw new RequestError('That market is unavailable.', 404)
    return reply.header('Cache-Control', 'no-store').send(await load(info, market))
  })
}
app.get<{ Querystring: { market?: string; range?: string } }>('/api/events', async (request, reply) => {
  const { market, range = '24h' } = request.query
  if (!Object.hasOwn(marketRanges, range)) throw new RequestError('Choose a supported chart range.', 400)
  if (market) {
    await feed.ready()
    if (!feed.market(market)) throw new RequestError('That market is unavailable.', 404)
  }
  if (feed.clientCount >= 35) throw new RequestError('Too many live viewers. Try again shortly.', 429)

  reply.hijack()
  const stream = reply.raw
  stream.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff', Connection: 'keep-alive',
  })
  stream.write('retry: 3000\n\n')
  let unsubscribe: (() => void) | undefined
  const ping = setInterval(() => {
    if (!stream.destroyed) stream.write(': heartbeat\n\n')
  }, 15_000)
  const close = () => {
    clearInterval(ping)
    unsubscribe?.()
    activeStreams.delete(close)
    if (!stream.writableEnded) stream.end()
  }
  activeStreams.add(close)
  stream.on('close', close)
  unsubscribe = feed.subscribe((event, payload) => {
    if (stream.destroyed || stream.writableEnded) return
    if (stream.writableLength > 512_000) {
      stream.destroy()
      return
    }
    stream.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
  }, market, range as MarketRange)
})

type WalletQuery = { address?: string; venue?: string; range?: string; cursor?: string }
function cleanAddress(address?: string) {
  if (typeof address !== 'string' || !walletAddress.test(address)) throw new RequestError('Enter a valid public Hyperliquid wallet address.', 400)
  return address.toLowerCase()
}
app.get<{ Querystring: WalletQuery }>('/api/wallet', async (request, reply) => {
  const address = cleanAddress(request.query.address)
  await feed.ready()
  const venues = feed.venues()
  return reply.header('Cache-Control', 'no-store').send(await walletSummary(info, address, venues.length ? venues : [{ id: '', label: 'Hyperliquid' }]))
})
app.get<{ Querystring: WalletQuery; Params: { tab: string } }>('/api/wallet/:tab', async (request, reply) => {
  const address = cleanAddress(request.query.address)
  const { venue = '', range = '7d' } = request.query
  reply.header('Cache-Control', 'no-store')
  switch (request.params.tab) {
    case 'closed': return await closedHistoryPage(info, address, request.query.cursor)
    case 'fills': return await walletFills(info, address)
    case 'orders':
      await feed.ready()
      if (venue !== '' && !feed.venues().some(item => item.id === venue)) throw new RequestError('Unknown venue.', 400)
      return await walletOrders(info, address, venue)
    case 'funding':
      if (range !== '1d' && range !== '7d') throw new RequestError('Choose a supported funding range.', 400)
      return await walletFunding(info, address, range)
    default: throw new RequestError('Unknown activity view.', 404)
  }
})

if (existsSync(root)) await app.register(staticFiles, { root, maxAge: 0 })
app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'Not found.' }))

feed.start()
try {
  await app.listen({ host: process.env.BIND_HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 8000) })
} catch (error) {
  feed.stop()
  app.log.error(error)
  process.exitCode = 1
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    feed.stop()
    for (const close of activeStreams) close()
    void app.close().catch(() => { process.exitCode = 1 })
  })
}
