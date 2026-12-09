import { useEffect, useMemo, useState } from 'react'
import type { ClosedHistoryPage, ClosedPosition, PositionFill } from '../shared/model'
import { closedPositionStats, reconstructPositions } from '../shared/closedPositions'
import { DataRequestError, endpoint, get } from './data'
import { amount, dateTime, direction, price, utcDate } from './format'
import { Empty, Loading, WalletTable } from './ui'

const pageSize = 20
interface History {
  fills: PositionFill[]
  sourceCount: number
  next: string | null
  endReason: ClosedHistoryPage['endReason']
  progress?: ClosedHistoryPage['progress']
}
interface HistoryError { message: string; retryAt: number }

function holdTime(position: ClosedPosition) {
  if (position.openedAt === null) return '—'
  const minutes = Math.max(0, Math.floor((position.closedAt - position.openedAt) / 60_000))
  if (minutes === 0) return '<1 min'
  if (minutes < 60) return minutes + ' min'
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours + 'h ' + minutes % 60 + 'm'
  return Math.floor(hours / 24) + 'd ' + hours % 24 + 'h'
}

function feeText(row: ClosedPosition) {
  const fees = Object.entries(row.fees).map(([token, fee]) => amount(fee) + ' ' + token).join(' + ')
  return row.feesComplete ? fees || '—' : fees ? fees + ' (partial)' : '—'
}

function fullTime(time: number) {
  return utcDate(time) + ', ' + new Date(time).toISOString().slice(11, 16)
}

export function ClosedPositions({ address, coinName }: { address: string; coinName: (id: string) => string }) {
  const [history, setHistory] = useState<History>()
  const [query, setQuery] = useState<{ cursor?: string }>({})
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<HistoryError>()
  const [clock, setClock] = useState(Date.now)
  const [visible, setVisible] = useState(pageSize)

  useEffect(() => {
    const controller = new AbortController()
    const { cursor } = query
    const params: Record<string, string> = cursor ? { address, cursor } : { address }
    void get<ClosedHistoryPage>(endpoint('/api/wallet/closed', params), controller.signal).then(page => {
      if (controller.signal.aborted) return
      setHistory(previous => ({
        fills: cursor ? [...(previous?.fills ?? []), ...page.fills] : page.fills,
        sourceCount: (cursor ? previous?.sourceCount ?? 0 : 0) + page.sourceCount,
        next: page.next,
        endReason: page.endReason,
        progress: page.progress,
      }))
      setBusy(false)
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return
      const now = Date.now()
      setClock(now)
      setError({
        message: cause instanceof Error ? cause.message : 'History could not be loaded.',
        retryAt: cause instanceof DataRequestError && cause.status === 429 ? now + cause.retryAfter * 1000 : 0,
      })
      setBusy(false)
    })
    return () => controller.abort()
  }, [address, query])

  const seconds = error ? Math.max(0, Math.ceil((error.retryAt - clock) / 1000)) : 0
  useEffect(() => {
    if (!seconds) return
    const timer = setTimeout(() => setClock(Date.now()), 1000)
    return () => clearTimeout(timer)
  }, [seconds, clock])

  const rows = useMemo(() => reconstructPositions(history?.fills ?? []), [history?.fills])
  const stats = useMemo(() => closedPositionStats(rows), [rows])
  const bounds = useMemo(() => {
    if (!history?.fills.length) return null
    let oldest = Infinity
    let newest = 0
    for (const fill of history.fills) {
      oldest = Math.min(oldest, fill.time)
      newest = Math.max(newest, fill.time)
    }
    return { oldest, newest }
  }, [history?.fills])

  const load = (cursor?: string) => {
    setError(undefined)
    setBusy(true)
    setQuery({ cursor })
  }

  const cap = (history?.sourceCount ?? 0) >= 10_000
  const older = history?.next && !cap ? history.next : null
  const partial = rows.length - stats.count
  const showRetry = Boolean(error)
  return <div className="closed-activity">
    {history && <>
      <div className="report-grid">
        <div><small>Complete positions</small><strong>{amount(stats.count)}</strong></div>
        <div><small>Win rate</small><strong>{stats.valued ? (100 * stats.wins / stats.valued).toFixed(1) + '%' : '—'}</strong></div>
        <div><small>Winning P&amp;L</small><strong className={direction(stats.valued ? stats.gains : null)}>{price(stats.valued ? stats.gains : null)}</strong></div>
        <div><small>Losing P&amp;L</small><strong className={direction(stats.valued ? stats.losses : null)}>{price(stats.valued ? stats.losses : null)}</strong></div>
        <div><small>Realized P&amp;L</small><strong className={direction(stats.valued ? stats.pnl : null)}>{price(stats.valued ? stats.pnl : null)}</strong></div>
      </div>
      <div className="history-coverage">
        {history.progress && <p role="status">{history.progress === 'narrowing' ? 'This window exceeded the API page limit. Load older history to continue with a narrower window.' : 'No additional fills in the last window checked.'}</p>}
        <p>{bounds ? 'Perp fills loaded from ' + fullTime(bounds.oldest) + ' to ' + fullTime(bounds.newest) + ' UTC.' : 'No perpetual fills in the loaded windows.'} {history.endReason === 'boundary'
          ? 'Hyperliquid capped fills at a single timestamp. Older history could not be verified.'
          : cap ? 'The public API’s recent-fill limit has been reached.' : older ? 'Older windows can be checked.' : 'End of available API history.'}</p>
        <p>Stats use complete flat-to-flat positions in the loaded fills. Realized P&amp;L comes from Hyperliquid’s fills, fees are shown by token, and funding is listed separately.
          {partial > 0 && ' ' + partial + ' partial ' + (partial === 1 ? 'position excluded.' : 'positions excluded.')}
          {stats.count > stats.valued && ' ' + (stats.count - stats.valued) + ' complete positions are missing P&L.'}</p>
      </div>
      {rows.length ? <WalletTable headers={['Market', 'Side', 'Opened UTC', 'Closed UTC', 'Held', 'Realized P&L', 'Fees']} rows={rows.slice(0, visible).map(row => ({
        id: row.id, cells: [
          <div className="stack"><b>{coinName(row.coin)}</b>{!row.complete && <small>Partial history</small>}</div>,
          <span className={row.side === 'long' ? 'positive' : 'negative'}>{row.side === 'long' ? 'Long' : 'Short'}</span>,
          row.openedAt === null ? '—' : <time dateTime={new Date(row.openedAt).toISOString()} title={fullTime(row.openedAt)}>{dateTime(row.openedAt)}</time>,
          <time dateTime={new Date(row.closedAt).toISOString()} title={fullTime(row.closedAt)}>{dateTime(row.closedAt)}</time>,
          holdTime(row), <span className={direction(row.pnl)}>{price(row.pnl)}</span>, feeText(row),
        ],
      }))} /> : !busy && <Empty title="No closed perpetual positions in loaded fills" />}
    </>}
    {busy && <Loading label={history ? 'Checking older fill windows' : 'Loading closed positions'} />}
    {error && <p className="activity-notice" role="status">{error.message} {seconds > 0 && 'Retry in ' + seconds + 's.'}</p>}
    {(showRetry || older || rows.length > visible) && <div className="history-actions">
      {rows.length > visible && <button className="secondary" onClick={() => setVisible(visible + pageSize)}>Show more loaded positions</button>}
      {(showRetry || older) && <button className="secondary" disabled={busy || seconds > 0} onClick={() => load(showRetry ? query.cursor : older ?? undefined)}>
        {seconds > 0 ? 'Retry in ' + seconds + 's' : showRetry ? 'Retry history' : 'Load older history'}
      </button>}
    </div>}
  </div>
}
