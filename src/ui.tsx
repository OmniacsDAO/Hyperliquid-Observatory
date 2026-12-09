import { Activity, CircleAlert, Layers3, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Market, MarketRange } from '../shared/model'
import { kindLabel } from './format'

export function SymbolIcon({ market, size = 'normal' }: { market: Market; size?: 'normal' | 'large' }) {
  const symbol = market.symbol.split('/')[0]
  const tint = ({ BTC: 'gold', ETH: 'purple', SOL: 'mint', HYPE: 'teal', DOGE: 'yellow', XRP: 'blue' } as Record<string,string>)[symbol] ?? (market.kind === 'hip3' ? 'purple' : 'slate')
  const letter = ({ BTC: '₿', ETH: 'Ξ', SOL: '≋', HYPE: 'H' } as Record<string,string>)[symbol] ?? symbol.replace(/[^A-Z0-9]/gi, '').slice(0, 2)
  return <span aria-hidden="true" className={'symbol-icon ' + tint + (size === 'large' ? ' symbol-large' : '')}>{letter || '•'}</span>
}

export function Kind({ market }: { market: Market }) {
  return <span className={'kind ' + market.kind}>{kindLabel[market.kind]}</span>
}
export function Favorite({ market, selected, onClick }: { market: Market; selected: boolean; onClick: () => void }) {
  return <button className={'icon-button favorite ' + (selected ? 'selected' : '')} aria-label={(selected ? 'Remove ' : 'Save ') + market.symbol + (selected ? ' from watchlist' : ' to watchlist')} aria-pressed={selected} onClick={onClick}><Star size={16} /></button>
}
export function Empty({ title, detail, action, error = false }: { title: string; detail?: string; action?: ReactNode; error?: boolean }) {
  const Icon = error ? CircleAlert : Layers3
  return <div className="empty-state"><Icon size={23} /><strong>{title}</strong>{detail && <p>{detail}</p>}{action}</div>
}
export function Loading({ label = 'Loading data' }: { label?: string }) {
  return <div className="loading" role="status"><Activity size={18} className="spin-soft" /> {label}…</div>
}
export function RangeControl({ range, onChange }: { range: MarketRange; onChange: (range: MarketRange) => void }) {
  return <div className="segments" aria-label="Chart range">{(['24h', '7d', '30d'] as const).map(item => <button key={item} aria-pressed={range === item} onClick={() => onChange(item)}>{item}</button>)}</div>
}

export function WalletTable({ headers, rows }: { headers: string[]; rows: { id: string; cells: ReactNode[] }[] }) {
  return <div className="table-wrap"><table className="wallet-table"><thead><tr>{headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.id}>{row.cells.map((cell,index) => <td key={headers[index]}>{cell}</td>)}</tr>)}</tbody></table></div>
}
