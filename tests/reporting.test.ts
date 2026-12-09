import assert from 'node:assert/strict'
import test from 'node:test'
import type { Candle, PositionFill } from '../shared/model.js'
import { closedPositionStats, reconstructPositions } from '../shared/closedPositions.js'
import { simulateTrade } from '../shared/simulation.js'
import { readTrend, trendIntervals } from '../shared/trends.js'
import { InfoClient } from '../server/info.js'
import { closedHistoryPage } from '../server/history.js'
import { normalizeCatalog } from '../server/normalize.js'
import { simulationMarket } from '../server/analysis.js'

function fill(id: string, time: number, start: string, size: string, side: PositionFill['side'], pnl = 0): PositionFill {
  return { id, coin: 'BTC', time, start, size, side, pnl, fee: 1, feeToken: 'USDC' }
}

test('reconstructs partial closes and flips with exact position sizes and no duplicated P&L or fees', () => {
  const a = fill('a', 1, '0', '0.3', 'buy')
  const b = fill('b', 2, '0.3', '0.1', 'sell', 3)
  const c = fill('c', 2, '0.2', '0.4', 'sell', 7)
  const d = fill('d', 3, '-0.2', '0.2', 'buy', -2)
  const rows = reconstructPositions([d, a, c, b, c])
  assert.deepEqual(rows.map(row => [row.side, row.openedAt, row.closedAt, row.complete, row.pnl, row.fees.USDC]), [
    ['short', 2, 3, true, -2, 1.5],
    ['long', 1, 2, true, 10, 2.5],
  ])
  assert.deepEqual(closedPositionStats(rows), { count: 2, valued: 2, wins: 1, gains: 10, losses: -2, pnl: 8 })
  assert.equal(closedPositionStats(reconstructPositions([b, c, d])).count, 1)
})

test('excludes partial cycles and tracks complete cycles with unavailable P&L separately', () => {
  const rows = reconstructPositions([
    fill('partial', 1, '1', '1', 'sell', 100),
    fill('open', 2, '0', '1', 'buy'),
    { ...fill('close', 3, '1', '1', 'sell'), pnl: null, fee: null },
  ])
  assert.equal(rows[0].feesComplete, false)
  assert.equal(rows[1].openedAt, null)
  assert.deepEqual(closedPositionStats(rows), { count: 1, valued: 0, wins: 0, gains: 0, losses: 0, pnl: 0 })
})

test('does not hand out fills at a truncated timestamp before loading the whole boundary', async () => {
  const boundary = Date.UTC(2026, 0, 1)
  const raw = (time: number, tid: number) => ({ time, tid, oid: tid, coin: 'BTC', startPosition: '0', sz: '1', side: 'B', feeToken: 'USDC' })
  const older = [raw(boundary - 1, 1998), raw(boundary, 1999), raw(boundary, 2000), raw(boundary, 2001)]
  const recent = Array.from({ length: 1998 }, (_, tid) => raw(boundary + 1 + tid, tid))
  const client = new InfoClient('https://example.invalid', async (_url, options) => {
    const query = JSON.parse(String(options?.body))
    return Response.json(query.type === 'userFills' ? [...older.slice(2), ...recent].reverse() : older.filter(row => row.time <= query.endTime))
  })
  const first = await closedHistoryPage(client, 'example')
  assert.equal(first.sourceCount, 1998)
  assert.equal(first.fills[0].time, boundary + 1)
  const next = await closedHistoryPage(client, 'example', first.next!)
  assert.deepEqual(next.fills.map(row => row.time), [boundary - 1, boundary, boundary, boundary])
})

test('shrinks capped older windows without returning a potentially truncated result', async () => {
  const end = Date.UTC(2026, 0, 2)
  const ranges: number[] = []
  const client = new InfoClient('https://example.invalid', async (_url, options) => {
    const { startTime, endTime } = JSON.parse(String(options?.body))
    ranges.push(startTime)
    const size = endTime - startTime + 1 >= 3 ? 2000 : 1
    return Response.json(Array.from({ length: size }, (_, tid) => ({ time: endTime, tid, oid: tid, coin: 'ETH', startPosition: '0', sz: '1', side: 'B' })))
  })
  const first = await closedHistoryPage(client, 'example', end + '.8')
  assert.equal(first.sourceCount, 0)
  assert.equal(first.next, end + '.2')
  const next = await closedHistoryPage(client, 'example', first.next!)
  assert.equal(next.fills[0].time, end)
  assert.deepEqual(ranges, [end - 7, end - 3, end - 1])
})

test('includes a server retry delay when the local budget or upstream API is exhausted', async () => {
  let now = 1000
  let requests = 0
  const client = new InfoClient('https://example.invalid', async () => {
    requests++
    return requests === 2 ? new Response(null, { status: 429, headers: { 'Retry-After': '12' } }) : Response.json([])
  }, 130, () => now)
  await client.get({ type: 'a' }, 5000, 50)
  await assert.rejects(client.get({ type: 'b' }, 5000, 100), { statusCode: 429, retryAfter: 60 })
  now += 60_000
  await assert.rejects(client.get({ type: 'b' }, 5000, 100), { statusCode: 429, retryAfter: 12 })
  await assert.rejects(client.get({ type: 'c' }, 5000, 20), { statusCode: 429, retryAfter: 12 })
  assert.equal(requests, 2)
})

test('uses hypothetical liquidation notional to choose a tier and validates maximum entry leverage', () => {
  const tiers = [{ lowerBound: 0, maxLeverage: 20 }, { lowerBound: 1100, maxLeverage: 10 }]
  const inputs = { side: 'short' as const, entry: 100, size: 10, leverage: 5, exit: 110, reference: 105 }
  const result = simulateTrade(inputs, tiers, 20)?.estimate
  assert.ok(result?.liquidation)
  assert.equal(result.margin, 200)
  assert.equal(result.pnl, -100)
  assert.ok(Math.abs(result.liquidation - (1200 + 27.5) / 10.5) < 1e-10)
  assert.ok(Math.abs(result.distance! - 100 * (result.liquidation - 105) / 105) < 1e-10)
  assert.deepEqual(simulateTrade({ ...inputs, size: 11, leverage: 11 }, tiers, 20), { maxLeverage: 10, estimate: null })
  assert.equal(simulateTrade({ ...inputs, side: 'long', leverage: 1 }, tiers, 20)?.estimate?.liquidation, null)
})

test('loads explicit HIP-3 margin tiers and implicit single tiers', async () => {
  const market = normalizeCatalog([{}, { universe: [{ name: 'xyz:ABC' }] }], [null, { name: 'xyz' }], [], [], 1).markets.get('xyz:ABC')!
  for (const marginTableId of [20, 55]) {
    const client = new InfoClient('https://example.invalid', async (_url, options) => {
      const request = JSON.parse(String(options?.body))
      if (request.type === 'meta') {
        assert.equal(request.dex, 'xyz')
        return Response.json({
          universe: [{ name: 'xyz:ABC', marginTableId, maxLeverage: 20, szDecimals: 2 }],
          marginTables: [[55, { marginTiers: [{ lowerBound: '0', maxLeverage: 20 }, { lowerBound: '1000', maxLeverage: 10 }] }]],
        })
      }
      return Response.json([])
    })
    const result = await simulationMarket(client, market)
    assert.equal(result.tiers.length, marginTableId === 20 ? 1 : 2)
    assert.equal(result.tiers[0].maxLeverage, 20)
  }
})

test('trend ignores the open candle and discloses missing history', () => {
  const hour = trendIntervals['1h']
  const candle = (i: number, close: number): Candle => ({ time: i * hour, open: close, high: close, low: close, close, volume: 1 })
  const up = Array.from({ length: 21 }, (_, i) => candle(i, 100 + i))
  const down = Array.from({ length: 21 }, (_, i) => candle(i, 100 - i))
  assert.equal(readTrend([...up, candle(21, 1)], '1h', 21 * hour)?.direction, 'Up')
  assert.equal(readTrend(down, '1h', 21 * hour)?.direction, 'Down')
  assert.equal(readTrend([...up.slice(0, -1), candle(20, 106)], '1h', 21 * hour)?.direction, 'Mixed')
  assert.equal(readTrend(up.slice(1), '1h', 21 * hour), null)
})
