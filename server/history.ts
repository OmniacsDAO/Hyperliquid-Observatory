import type { ClosedHistoryPage, PositionFill } from '../shared/model.js'
import { InfoClient, RequestError, number, record, string } from './info.js'

const pageLimit = 2000
const week = 7 * 86_400_000
const minute = 60_000
const cursorPattern = /^([0-9]{1,13})\.([0-9]{1,13})$/
const perpSymbol = /^[a-z0-9._-]+(?::[a-z0-9._-]+)?$/i

function fillTime(value: unknown) {
  const time = number(record(value).time)
  if (time === null || !Number.isSafeInteger(time) || time < 0) throw new RequestError('Hyperliquid returned an invalid fill timestamp.')
  return time
}

function normalizePositionFill(value: unknown): PositionFill | null {
  const row = record(value)
  const coin = string(row.coin)
  if (!perpSymbol.test(coin)) return null
  const time = fillTime(row)
  const start = String(row.startPosition)
  const size = String(row.sz)
  const direction = row.side === 'B' ? 'buy' : row.side === 'A' ? 'sell' : null
  if (!direction || !/^-?\d+(?:\.\d{1,12})?$/.test(start) || !/^\d+(?:\.\d{1,12})?$/.test(size) || Number(size) <= 0
    || number(row.oid) === null || number(row.tid) === null) {
    throw new RequestError('Hyperliquid returned an incomplete perpetual fill.')
  }
  return {
    id: `${time}/${coin}/${row.tid}/${row.oid}/${row.side}`,
    coin, time, side: direction, start, size, pnl: number(row.closedPnl), fee: number(row.fee), feeToken: string(row.feeToken).trim(),
  }
}

function materialize(rows: unknown[], next: string | null, endReason: ClosedHistoryPage['endReason'], progress?: ClosedHistoryPage['progress']): ClosedHistoryPage {
  const fills = rows.map(normalizePositionFill).filter((row): row is PositionFill => row !== null)
  return { fills, sourceCount: rows.length, next, endReason, progress }
}

export async function closedHistoryPage(info: InfoClient, address: string, cursor?: string): Promise<ClosedHistoryPage> {
  const get = async (params: Record<string, unknown>, ttl: number) => {
    const raw = await info.get({ ...params, user: address, aggregateByTime: false }, ttl, 120, 100)
    if (!Array.isArray(raw) || raw.length > pageLimit) throw new RequestError('Hyperliquid returned an invalid fills page.')
    return raw
  }

  if (cursor === undefined) {
    const raw = await get({ type: 'userFills' }, 25_000)
    const newestFirst = raw.length > 1 && fillTime(raw[0]) > fillTime(raw.at(-1))
    const rows = newestFirst ? [...raw].reverse() : raw
    if (rows.length < pageLimit) return materialize(rows, null, 'source')

    // The latest-fills endpoint may truncate a block at the old edge. Re-read that whole
    // millisecond with the first older time window and hold its fills back until then.
    const boundary = Math.min(...rows.map(fillTime))
    const complete = rows.filter(row => fillTime(row) > boundary)
    // Size the first older read using the density near the oldest loaded fills.
    const observedSpan = fillTime(rows[Math.floor(pageLimit / 4)]) - boundary + 1
    const span = Math.min(week, Math.max(minute, observedSpan))
    return materialize(complete, boundary + '.' + span, null)
  }

  const match = typeof cursor === 'string' && cursorPattern.exec(cursor)
  if (!match) throw new RequestError('Invalid history cursor. Reload the wallet to start again.', 400)
  let end = Number(match[1])
  let span = Number(match[2])
  if (end > Date.now() || span < 1) throw new RequestError('Invalid history window.', 400)

  // Older windows are disjoint. A saturated response can contain the oldest portion
  // of its window, so narrow from the new edge until we have an uncapped response.
  let progress: ClosedHistoryPage['progress'] = 'gap'
  for (let attempt = 0; attempt < 2; attempt++) {
    const start = Math.max(0, end - span + 1)
    const rows = await get({ type: 'userFillsByTime', startTime: start, endTime: end }, 120_000)
    const times = rows.map(fillTime)
    if (times.some(time => time < start || time > end)) throw new RequestError('Hyperliquid returned fills outside the requested window.')
    if (rows.length >= pageLimit) {
      if (start === end) return materialize([], null, 'boundary')
      progress = 'narrowing'
      const observedSpan = Math.max(...times) - Math.min(...times) + 1
      const half = Math.floor((end - start + 1) / 2)
      span = Math.min(half, Math.max(minute, Math.ceil(observedSpan / 2)))
      continue
    }
    if (start === 0) return materialize(rows, null, 'source')
    if (rows.length) return materialize(rows, (start - 1) + '.' + Math.max(span, minute), null)

    // An empty window can be a trading gap. Widen the next search further back.
    progress = 'gap'
    end = start - 1
    span = Math.min(end + 1, Math.max(week, span * 4))
  }
  return materialize([], end + '.' + span, null, progress)
}
