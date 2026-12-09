import { useEffect, useState } from 'react'
import { Activity, BarChart3, CircleDollarSign, Copy, Layers3, RefreshCw, WalletCards } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Fill, FundingPayment, Market, Order, Position, WalletRange, WalletScope, WalletSummary } from '../shared/model'
import { walletAddress } from '../shared/model'
import { endpoint, useResource } from './data'
import { Chart } from './Chart'
import { ClosedPositions } from './ClosedPositions'
import { amount, compactPrice, dateTime, direction, funding, price, shortTime, utcDate } from './format'
import { Empty, Loading, WalletTable } from './ui'

const ranges: [WalletRange, string][] = [['day', '24h'], ['week', '7d'], ['month', '30d'], ['allTime', 'All']]
const reportPeriods: Record<WalletRange, string> = { day: '24h', week: '7d', month: '30d', allTime: 'All-time' }
const chartLabels = { equity: 'Account value', pnl: 'Portfolio P&L', perpPnl: 'Perps P&L' } as const
const activity = { positions: 'Positions', closed: 'Closed positions', balances: 'Spot balances', orders: 'Open orders', fills: 'Recent fills', funding: 'Funding payments' } as const
type Activity = keyof typeof activity
type WalletChart = keyof typeof chartLabels
type CopyResult = { key: string; copied: boolean; text: string }

function accountMode(mode: string) {
  const known: Record<string, string> = { default: 'Standard account', disabled: 'Standard account', standard: 'Standard account', unifiedAccount: 'Unified account', portfolioMargin: 'Portfolio margin', dexAbstraction: 'DEX abstraction' }
  return known[mode] ?? mode
}

export function Wallet({ address, onAddress, markets, onSimulate }: {
  address: string | null; onAddress: (address: string) => void; markets: Market[]; onSimulate: (position: Position) => void
}) {
  const [input, setInput] = useState(address ?? '')
  const [validation, setValidation] = useState('')
  const [range, setRange] = useState<WalletRange>('allTime')
  const [chart, setChart] = useState<WalletChart>('pnl')
  const [copyResult, setCopyResult] = useState<CopyResult>()
  const [tab, setTab] = useState<Activity>('positions')
  const [closedWallet, setClosedWallet] = useState<string | null>(null)
  const [venue, setVenue] = useState('')
  const [fundingRange, setFundingRange] = useState<'1d' | '7d'>('7d')
  const info = useResource<WalletSummary>(address ? endpoint('/api/wallet', { address }) : null, 60_000)
  const fills = useResource<Fill[]>(tab === 'fills' && address ? endpoint('/api/wallet/fills', { address }) : null, 60_000)
  const orders = useResource<Order[]>(tab === 'orders' && address ? endpoint('/api/wallet/orders', { address, venue }) : null, 45_000)
  const payments = useResource<FundingPayment[]>(tab === 'funding' && address ? endpoint('/api/wallet/funding', { address, range: fundingRange }) : null, 60_000)
  useEffect(() => { if (address) { setInput(address); setValidation(''); setVenue(''); setTab('positions'); setClosedWallet(null) } }, [address])
  const data = info.data
  const skippedVenues = data?.unavailable.filter(item => item.endsWith(' positions')).length ?? 0
  const checkedVenues = (data?.venues.length ?? 0) - skippedVenues
  const hasIncompletePositions = skippedVenues > 0
  const exposure = data && checkedVenues > 0 && !hasIncompletePositions && data.positions.every(position => position.notional !== null)
    ? data.positions.reduce((sum, position) => sum + Math.abs(position.notional ?? 0), 0)
    : null
  const scope: WalletScope = chart === 'perpPnl' ? 'perps' : 'portfolio'
  const scopeLabel = scope === 'perps' ? 'Perps' : 'Portfolio'
  const period = reportPeriods[range]
  const pnlPoints = scope === 'perps' ? data?.perpPnlHistory?.[range] : data?.histories[range]?.pnl
  const pnlSample = pnlPoints?.at(-1)
  const volume = data?.tradingVolume?.[scope]?.[range] ?? null
  const points = (chart === 'equity' ? data?.histories[range]?.equity : pnlPoints) ?? []
  const lastPoint = points.at(-1)
  const positionCount = checkedVenues ? amount(data?.positions.length) + (hasIncompletePositions ? '+' : '') : '—'
  const copyKey = [data?.address, data?.updatedAt, range, scope].join('/')
  const copy = copyResult?.key === copyKey ? copyResult : undefined
  const coinName = (coin: string) => markets.find(market => market.id === coin)?.symbol ?? coin
  const refresh = () => {
    info.reload()
    if (tab === 'fills') fills.reload()
    if (tab === 'orders') orders.reload()
    if (tab === 'funding') payments.reload()
  }
  const copyReport = async () => {
    if (!data) return
    const lines = [
      'Hyperliquid wallet report',
      data.address,
      period + ' · ' + scopeLabel,
      'Account value · ' + price(data.equity),
      scopeLabel + ' P&L · ' + pnlMoney(pnlSample?.value),
      'Trading volume · ' + price(volume),
      'Open positions · ' + positionCount,
      'Gross perp exposure · ' + price(exposure),
      'Fetched · ' + sampleTime(data.updatedAt),
    ]
    if (data.equityAt != null) lines.push('Account value sampled · ' + sampleTime(data.equityAt))
    if (pnlSample) lines.push('P&L sampled · ' + sampleTime(pnlSample.time))
    if (info.error) lines.push('Source status · Last available snapshot')
    if (data.unavailable.length) lines.push('Unavailable · ' + data.unavailable.join(', '))
    const text = lines.join('\n')
    setCopyResult({ key: copyKey, text, copied: await copyText(text) })
  }

  return <>
    <div className="page-heading wallet-page-heading">
      <div><h1>Wallet lookup</h1><p>Inspect performance, positions and balances by public address.</p></div>
      {data && <div className="wallet-report-actions">
        <button className="secondary" onClick={copyReport}><Copy size={16} /> Copy report</button>
        <button className="secondary" onClick={refresh}><RefreshCw size={16} /> Refresh</button>
      </div>}
    </div>
    <section className="panel wallet-input-panel">
      <WalletCards className="wallet-illustration" size={23} />
      <form onSubmit={event => {
        event.preventDefault()
        const next = input.trim()
        if (!walletAddress.test(next)) { setValidation('Enter a valid 42-character Ethereum address.'); return }
        setValidation('')
        if (next.toLowerCase() === address) refresh()
        else onAddress(next.toLowerCase())
      }}>
        <label htmlFor="wallet-address">Public Hyperliquid address</label>
        <div className="wallet-input-row"><input autoComplete="off" autoCapitalize="none" spellCheck="false" id="wallet-address" value={input} placeholder="0x…" onChange={event => { setInput(event.target.value); setValidation('') }} aria-invalid={Boolean(validation)} aria-describedby={validation ? 'wallet-error' : undefined} /><button className="primary" type="submit">Look up wallet</button></div>
        {validation && <p role="alert" className="negative form-error" id="wallet-error">{validation}</p>}
      </form>
    </section>
    {!address ? <section className="panel"><Empty title="Enter a public address to get started" detail="Balances, P&L and open exposure appear here." /></section> :
      !data ? info.error ? <section className="panel"><Empty error title="Wallet unavailable" detail={info.error} action={<button className="secondary" onClick={info.reload}>Retry</button>} /></section> : <section className="panel"><Loading label="Looking up wallet" /></section> :
      <>
        <div className="wallet-heading"><span className="wallet-address" title={data.address}>{data.address}</span><span>{data.mode ? accountMode(data.mode) + ' · ' : ''}Fetched {shortTime(data.updatedAt)} UTC</span></div>
        {(info.error || data.unavailable.length > 0) && <p className="notice" role="status">{info.error ? 'Showing the last wallet snapshot. ' + info.error : 'Some wallet data is unavailable: ' + data.unavailable.join(', ') + '.'}</p>}
        {copy?.copied && <p className="data-note wallet-copy-status" role="status">Report copied.</p>}
        {copy && !copy.copied && <div className="panel wallet-copy">
          <label htmlFor="wallet-report-text">Copy the selected report</label>
          <textarea id="wallet-report-text" value={copy.text} readOnly rows={8} autoFocus onFocus={event => event.currentTarget.select()} />
        </div>}
        <section className="metrics-grid wallet-metrics" aria-label="Wallet summary">
          <WalletMetric label="Account value" icon={<CircleDollarSign />} value={compactPrice(data.equity)} exact={price(data.equity)}>
            {data.equityAt != null ? 'Sampled ' + dateTime(data.equityAt) + ' UTC' : 'Latest account value'}
          </WalletMetric>
          <WalletMetric label={scopeLabel + ' P&L'} icon={<Activity />} value={pnlMoney(pnlSample?.value, true)} exact={pnlMoney(pnlSample?.value)} tone={direction(pnlSample?.value)}>
            {period}
          </WalletMetric>
          <WalletMetric label="Trading volume" icon={<BarChart3 />} value={compactPrice(volume)} exact={price(volume)}>
            {period} · {scopeLabel}
          </WalletMetric>
          <WalletMetric label="Open positions" icon={<Layers3 />} value={positionCount}>
            <span title={exposure != null ? price(exposure) : undefined}>{compactPrice(exposure)} gross exposure</span>
            <span>{checkedVenues} {checkedVenues === 1 ? 'venue' : 'venues'} checked{hasIncompletePositions ? ' · partial result' : ''}</span>
          </WalletMetric>
        </section>
        <section className="panel wallet-history">
          <div className="panel-heading">
            <div className="filter-tabs" aria-label="Wallet history series">{(Object.keys(chartLabels) as WalletChart[]).map(key => <button key={key} aria-pressed={chart === key} onClick={() => setChart(key)}>{chartLabels[key]}</button>)}</div>
            <div className="segments" aria-label="Wallet history range">{ranges.map(([key,label]) => <button key={key} onClick={() => setRange(key)} aria-pressed={range === key}>{label}</button>)}</div>
          </div>
          <div className="chart-wrap wallet-chart">{points.length ? <Chart key={data.address + range + chart} points={points} label={chartLabels[chart] + ' history'} color={chart === 'equity' ? '#ffc075' : '#82dfc5'} /> : <Empty title="No history in this range" />}</div>
          <p className="data-note chart-note">
            Sampled wallet history from Hyperliquid · USD
            {range === 'allTime' && lastPoint && <> · Coverage {utcDate(points[0].time)} to {utcDate(lastPoint.time)}</>}
            {lastPoint && <> · Latest sample <strong>{price(lastPoint.value)}</strong> on {dateTime(lastPoint.time)} UTC</>}
          </p>
        </section>
        <section className="panel wallet-activity">
          <div className="panel-heading"><div><h2>Account activity</h2><p>Positions, orders and recent wallet events.</p></div>
            {tab === 'orders' && <label className="select-wrap"><span className="sr-only">Order venue</span><select value={venue} onChange={event => setVenue(event.target.value)}>{data.venues.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
            {tab === 'funding' && <div className="segments" aria-label="Funding payment range"><button aria-pressed={fundingRange === '1d'} onClick={() => setFundingRange('1d')}>24h</button><button aria-pressed={fundingRange === '7d'} onClick={() => setFundingRange('7d')}>7d</button></div>}
          </div>
          <div className="activity-tabs filter-tabs">{Object.entries(activity).map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => { setTab(key as Activity); if (key === 'closed') setClosedWallet(address) }}>{label}</button>)}</div>
          {tab === 'positions' && (data.positions.length ? <WalletTable headers={['Market', 'Side / leverage', 'Size', 'Value', 'Entry', 'Unrealized P&L', 'Est. liquidation', 'Simulator']} rows={data.positions.map(item => ({ id: item.venueId + '/' + item.coin, cells: [
            <div className="stack"><b>{coinName(item.coin)}</b><small>{item.venue}</small></div>,
            <div className="stack"><span className={direction(item.size)}>{item.size > 0 ? 'Long' : 'Short'}{item.leverage === null ? '' : ' · ' + item.leverage + '×'}</span><small>{item.marginMode}</small></div>,
            amount(Math.abs(item.size)), price(item.notional), price(item.entry), <span className={direction(item.pnl)}>{price(item.pnl)}</span>, price(item.liquidation),
            <button className="secondary compact-button" aria-label={'Simulate ' + coinName(item.coin) + ' position'} onClick={() => onSimulate(item)}>Simulate</button>,
          ] }))} /> : <Empty title={hasIncompletePositions ? 'Positions could not be fully loaded' : 'No open positions'} />)}
          {address && closedWallet === address && <div hidden={tab !== 'closed'}><ClosedPositions key={address} address={address} coinName={coinName} /></div>}
          {tab === 'balances' && (data.balances.length ? <WalletTable headers={['Token', 'Total', 'Available']} rows={data.balances.map(item => ({ id: '' + item.index, cells: [item.token, amount(item.total), amount(item.available)] }))} /> : <Empty title={data.unavailable.includes('balances') ? 'Spot balances unavailable' : 'No spot balances'} />)}
          {tab === 'orders' && <ActivityData resource={orders} empty="No open orders on this venue">{items => <WalletTable headers={['Market', 'Side', 'Type', 'Limit price', 'Trigger price', 'Size', 'Time UTC']} rows={items.map(item => ({ id: item.id, cells: [coinName(item.coin), item.side, item.type, amount(item.price), amount(item.triggerPrice), amount(item.size), dateTime(item.time)] }))} />}</ActivityData>}
          {tab === 'fills' && <ActivityData resource={fills} empty="No recent fills">{items => <WalletTable headers={['Market', 'Direction', 'Price', 'Size', 'Closed P&L', 'Fee', 'Time UTC']} rows={items.map(item => ({ id: item.id, cells: [coinName(item.coin), item.direction, amount(item.price), amount(item.size), price(item.pnl), item.fee === null ? '—' : amount(item.fee) + ' ' + item.feeToken, dateTime(item.time)] }))} />}</ActivityData>}
          {tab === 'funding' && <ActivityData resource={payments} empty="No funding payments in this range">{items => <WalletTable headers={['Market', 'Payment', 'Funding rate', 'Time UTC']} rows={items.map(item => ({ id: item.id, cells: [coinName(item.coin), <span className={direction(item.amount)}>{price(item.amount)}</span>, funding(item.rate), dateTime(item.time)] }))} />}</ActivityData>}
        </section>
      </>}
  </>
}

function WalletMetric({ label, icon, value, exact, tone, children }: {
  label: string; icon: ReactNode; value: string; exact?: string; tone?: string; children: ReactNode
}) {
  return <div className="metric">
    <div className="metric-label"><span>{label}</span>{icon}</div>
    <strong className={tone} title={value === exact ? undefined : exact}>{value}</strong>
    <small>{children}</small>
  </div>
}

const sampleTime = (time: number) => utcDate(time) + ' ' + shortTime(time) + ' UTC'

function pnlMoney(value: number | null | undefined, compact = false) {
  return (value != null && value > 0 ? '+' : '') + (compact ? compactPrice(value) : price(value))
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch { /* Try a selection-based copy for browsers with denied clipboard access. */ }
  }
  const previousFocus = document.activeElement
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
  document.body.appendChild(field)
  try {
    field.focus({ preventScroll: true })
    field.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true })
  }
}

function ActivityData<T>({ resource, empty, children }: { resource: { data?: T[]; error?: string; reload: () => void }; empty: string; children: (items: T[]) => React.ReactNode }) {
  return <>{resource.error && <div className="notice activity-notice" role="status">{resource.error} <button className="secondary" onClick={resource.reload}>Retry</button></div>}{resource.data ? resource.data.length ? children(resource.data) : <Empty title={empty} /> : !resource.error ? <Loading label="Loading activity" /> : null}</>
}
