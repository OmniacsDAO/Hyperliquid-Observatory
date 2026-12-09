import test from 'node:test'
import assert from 'node:assert/strict'
import { InfoClient, pairs } from '../server/info.js'
import { normalizeBook, normalizeCandle, normalizeCatalog, normalizeTrades } from '../server/normalize.js'
import { marketDetail, walletSummary } from '../server/queries.js'

test('catalog preserves perp indices and joins contexts by coin across snapshots', () => {
  const native = { collateralToken: 0, universe: [{ name: 'BTC' }, { name: 'OLD', isDelisted: true }, { name: 'ETH' }] }
  const hip3 = { collateralToken: 8, universe: [{ name: 'xyz:BTC' }] }
  const nativeSnapshot = [{ universe: [native.universe[2], native.universe[0]] }, [{ markPx: '200' }, { markPx: '600', prevDayPx: '500' }]]
  const spot = [{ universe: [{ tokens: [5, 0], name: '@107' }, { tokens: [6, 8], name: '@42' }], tokens: [
    { index: 0, name: 'USDC' }, { index: 5, name: 'HYPE' }, { index: 6, name: 'ALPHA' }, { index: 8, name: 'USDH' },
  ] }, [{ coin: '#outcome', markPx: '0.80' }, { coin: '@42', markPx: '0.10' }, { coin: '@107', markPx: '21.3', openInterest: '99' }]]
  const { markets, perps } = normalizeCatalog([native, hip3], [null, { name: 'xyz', fullName: 'XYZ' }], spot, nativeSnapshot, 1)
  assert.deepEqual(perps.get(''), ['BTC', 'OLD', 'ETH'])
  assert.equal(markets.size, 5)
  assert.equal(markets.has('OLD'), false)
  assert.equal(markets.get('BTC')?.price, 600)
  assert.equal(markets.get('ETH')?.price, 200)
  assert.equal(markets.get('xyz:BTC')?.collateral, 'USDH')
  assert.equal(markets.get('@107')?.symbol, 'HYPE/USDC')
  assert.equal(markets.get('@107')?.price, 21.3)
  assert.equal(markets.get('@107')?.openInterest, null)
  assert.equal(markets.get('@42')?.symbol, 'ALPHA/USDH')
})

test('venue updates accept the documented record and the observed tuple representation', () => {
  assert.deepEqual(pairs({ '': [{ markPx: '3' }], xyz: [{ markPx: '2' }] }), pairs([['', [{ markPx: '3' }]], ['xyz', [{ markPx: '2' }]]]))
})

test('live market data uses typed timestamps, prices, and distinct trade IDs', () => {
  assert.deepEqual(normalizeCandle({ t: 10, o: '2', h: '3', l: '1', c: '2.3', v: '12' }), { time: 10, open: 2, high: 3, low: 1, close: 2.3, volume: 12 })
  assert.equal(normalizeCandle({ t: 10, o: 'not a price' }), null)
  assert.equal(normalizeBook({ time: 10, levels: [Array.from({ length: 22 }, () => ({ px: '2', sz: '5', n: 3 })), []] })?.bids.length, 20)
  const trades = normalizeTrades([
    { time: 10, coin: 'BTC', px: '20', sz: '4', side: 'B', tid: 5 },
    { time: 15, coin: 'BTC', px: '21', sz: '3', side: 'A', tid: 5 },
  ])
  assert.deepEqual(trades.map(item => [item.id, item.side]), [['15/BTC/5', 'sell'], ['10/BTC/5', 'buy']])
})

test('duplicate upstream requests share one read and preserve the request budget', async () => {
  let clock = 100
  let calls = 0
  const client = new InfoClient('https://example.invalid', async () => {
    calls++
    return Response.json({ calls })
  }, 20, () => clock)
  const body = { type: 'portfolio', user: 'example' }
  const results = await Promise.all([client.get(body, 1000), client.get(body, 1000), client.get(body, 1000)])
  assert.deepEqual(results, [{ calls: 1 }, { calls: 1 }, { calls: 1 }])
  assert.deepEqual(await client.get(body, 1000), { calls: 1 })
  await assert.rejects(client.get({ type: 'recentTrades' }, 1000), { statusCode: 429 })
  clock += 60_001
  assert.deepEqual(await client.get(body, 1000), { calls: 2 })
})

test('wallet summary separates portfolio and perps performance and preserves unified collateral', async () => {
  const client = new InfoClient('https://example.invalid', async (_url, options) => {
    const { type } = JSON.parse(String(options?.body))
    if (type === 'portfolio') return Response.json([
      ['week', { accountValueHistory: [[2, '80']], pnlHistory: [[2, '-7']], vlm: '100.5' }],
      ['month', { accountValueHistory: [[1, '70']], pnlHistory: [[1, '20']] }],
      ['allTime', { accountValueHistory: [[1, '75']], pnlHistory: [[1, '30']], vlm: '8200' }],
      ['perpWeek', { accountValueHistory: [[3, '0']], pnlHistory: [[3, '0']], vlm: '0.0' }],
      ['perpMonth', { accountValueHistory: [[3, '0']], pnlHistory: [[3, '55'], [1, '0']], vlm: '240' }],
      ['perpAllTime', { accountValueHistory: [[3, '0']], pnlHistory: [[3, '80']], vlm: '7500' }],
    ])
    if (type === 'userAbstraction') return Response.json('unifiedAccount')
    if (type === 'spotClearinghouseState') return Response.json({ balances: [
      { coin: 'USDC', token: 0, total: '60', hold: '5' }, { coin: 'HYPE', token: 3, total: '20', hold: '10' },
    ], tokenToAvailableAfterMaintenance: [[0, '42']] })
    return Response.json({ assetPositions: [{ position: { coin: 'XYZ', szi: '-1', positionValue: '30', liquidationPx: null } }] })
  })
  const wallet = await walletSummary(client, 'example', [{ id: '', label: 'Hyperliquid' }])
  assert.equal(wallet.equity, 80)
  assert.equal(wallet.equityAt, 2)
  assert.deepEqual(wallet.histories.week?.pnl, [{ time: 2, value: -7 }])
  assert.deepEqual(wallet.histories.month?.pnl, [{ time: 1, value: 20 }])
  assert.deepEqual(wallet.perpPnlHistory.week, [{ time: 3, value: 0 }])
  assert.deepEqual(wallet.perpPnlHistory.month, [{ time: 1, value: 0 }, { time: 3, value: 55 }])
  assert.deepEqual(wallet.tradingVolume, {
    portfolio: { week: 100.5, month: null, allTime: 8200 },
    perps: { week: 0, month: 240, allTime: 7500 },
  })
  assert.equal(wallet.balances[0].available, 42)
  assert.equal(wallet.balances[1].available, null)
  assert.equal(wallet.positions[0].size, -1)
  assert.equal(wallet.positions[0].liquidation, null)
  assert.deepEqual(wallet.unavailable, [])
})

test('market detail preserves available panels when one read fails and pages 30-day funding', async () => {
  const chunks: { startTime: number; endTime: number }[] = []
  const client = new InfoClient('https://example.invalid', async (_url, options) => {
    const request = JSON.parse(String(options?.body))
    if (request.type === 'fundingHistory') {
      chunks.push(request)
      return Response.json([{ time: request.startTime, fundingRate: '0.0001' }])
    }
    if (request.type === 'l2Book') return new Response(null, { status: 503 })
    return Response.json([])
  })
  const market = normalizeCatalog([{ universe: [{ name: 'BTC' }] }], [], [], [], 1).markets.get('BTC')!
  const detail = await marketDetail(client, market, '30d')
  assert.equal(detail.funding.length, 2)
  assert.equal(chunks[0].endTime + 1, chunks[1].startTime)
  assert.deepEqual(detail.unavailable, ['order book'])
})
