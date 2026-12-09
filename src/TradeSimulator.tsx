import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { Market, Position, SimulationMarket } from '../shared/model'
import { simulateTrade } from '../shared/simulation'
import { Chart } from './Chart'
import type { ChartLevel } from './Chart'
import { endpoint, useResource } from './data'
import { direction, price, signed } from './format'
import { Empty, Loading } from './ui'

export interface SimulationSeed { marketId: string; position?: Position }

export function TradeSimulator({ seed, live, onClose }: { seed: SimulationSeed; live?: Market; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const resource = useResource<SimulationMarket>(endpoint('/api/market/simulation', { id: seed.marketId }))
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return <dialog ref={ref} className="preview-dialog simulator-dialog" aria-labelledby="simulator-title" onCancel={event => { event.preventDefault(); onClose() }}>
    <div className="preview-bar"><h2 id="simulator-title">Trade simulator</h2><button className="icon-button" aria-label="Close trade simulator" autoFocus onClick={onClose}><X size={21} /></button></div>
    {resource.data ? <SimulatorForm data={resource.data} live={live} position={seed.position} />
      : resource.error ? <Empty error title="Simulation data unavailable" detail={resource.error} action={<button className="secondary" onClick={resource.reload}>Retry</button>} /> : <Loading label="Loading market margin tiers" />}
  </dialog>
}

function SimulatorForm({ data, live, position }: { data: SimulationMarket; live?: Market; position?: Position }) {
  const { market, tiers, sizeDecimals } = data
  const [side, setSide] = useState<'long' | 'short'>(position && position.size < 0 ? 'short' : 'long')
  const [entry, setEntry] = useState(String(position?.entry ?? live?.price ?? market.price ?? ''))
  const [size, setSize] = useState(position ? String(Math.abs(position.size)) : '')
  const [leverage, setLeverage] = useState(String(position?.leverage ?? Math.min(5, data.maxLeverage)))
  const [exit, setExit] = useState('')
  const latest = (live ?? market).mark
  const currentMark = latest && latest > 0 ? latest : null
  const scale = 10 ** sizeDecimals
  const scaledSize = Number(size) * scale
  const sizeValid = Math.abs(Math.round(scaledSize) - scaledSize) <= Math.max(1e-8, Math.abs(scaledSize) * Number.EPSILON * 2)
  const computed = sizeValid ? simulateTrade({
    side, entry: Number(entry), size: Number(size), leverage: Number(leverage), exit: exit ? Number(exit) : null, reference: currentMark,
  }, tiers, data.maxLeverage) : null
  const estimate = computed?.estimate
  const levels: ChartLevel[] = []
  if (Number(entry) > 0 && Number.isFinite(Number(entry))) levels.push({ title: 'Entry', price: Number(entry), color: '#ffbf78' })
  if (estimate?.liquidation) levels.push({ title: 'Liquidation mark', price: estimate.liquidation, color: '#ff838f' })

  return <div className="simulator-content">
    <div><h3>{market.symbol} <small>{market.venue}</small></h3><p className="data-note">Isolated margin estimate using Hyperliquid’s current margin tiers.</p></div>
    {position && <p className="simulator-position">Wallet position · {position.marginMode || 'Margin mode unavailable'} · Hyperliquid liquidation estimate {price(position.liquidation)}</p>}
    <div className="simulator-fields">
      <label>Side<select value={side} onChange={event => setSide(event.target.value as typeof side)}><option value="long">Long</option><option value="short">Short</option></select></label>
      <label>Entry price<input type="number" min="0" step="any" inputMode="decimal" value={entry} onChange={event => setEntry(event.target.value)} /></label>
      <label>Size in {market.symbol}<input type="number" min="0" step={1 / scale} inputMode="decimal" value={size} onChange={event => setSize(event.target.value)} /></label>
      <label>Leverage<input type="number" min="1" max={computed?.maxLeverage ?? data.maxLeverage} step="1" inputMode="numeric" value={leverage} onChange={event => setLeverage(event.target.value)} /></label>
      <label>Exit price <small>Optional</small><input type="number" min="0" step="any" inputMode="decimal" value={exit} onChange={event => setExit(event.target.value)} /></label>
    </div>
    <div className="simulator-status" aria-live="polite">
      {!sizeValid ? <p>Use a size with at most {sizeDecimals} decimal places.</p>
        : !computed ? <p>Enter a positive entry price and position size to estimate margin and liquidation.</p>
        : !estimate ? <p>Enter whole-number leverage from 1× to {computed.maxLeverage}× for this trade size.</p> : null}
      {exit && !(Number(exit) > 0) && <p>Enter a positive exit price to estimate P&amp;L.</p>}
    </div>
    <div className="report-grid simulation-results">
      <div><small>Position notional</small><strong>{price(estimate?.notional)}</strong></div>
      <div><small>Initial margin</small><strong>{price(estimate?.margin)}</strong></div>
      <div><small>Est. liquidation mark</small><strong>{estimate && estimate.liquidation === null ? 'No positive threshold' : price(estimate?.liquidation)}</strong></div>
      <div><small>Distance from {currentMark ? 'latest mark' : 'entry'}</small><strong>{signed(estimate?.distance)}{currentMark && <small> · {price(currentMark)}</small>}</strong></div>
      <div><small>Price P&amp;L at exit</small><strong className={direction(estimate?.pnl)}>{price(estimate?.pnl)}</strong></div>
    </div>
    <p className="data-note">The estimate assumes the opening mark equals entry and uses initial isolated margin. It excludes fees, funding, and any added collateral. A negative distance means the reference price is past the threshold.</p>
    {data.candles.length > 1 && <div className="panel simulator-chart">
      <div className="panel-heading"><h3>24h trade prices</h3></div>
      <div className="chart-wrap"><Chart candles={data.candles} mode="candles" levels={levels} label={market.symbol + ' trade prices with entry and estimated liquidation levels'} /></div>
    </div>}
  </div>
}
