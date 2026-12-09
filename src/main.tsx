import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/inter'
import './style.css'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, CandlestickChart, ChevronsUpDown, CircleHelp, LayoutGrid, Search, WalletCards, X } from 'lucide-react'
import type { Market, MarketRange } from '../shared/model'
import { walletAddress } from '../shared/model'
import { useMarketData } from './data'
import { Featured, MarketDirectory, MarketScreen, Metrics, Movers, NoSearchResults } from './Markets'
import { Wallet } from './Wallet'
import { TradeSimulator } from './TradeSimulator'
import type { SimulationSeed } from './TradeSimulator'
import { kindLabel, marketPrice, shortTime } from './format'
import { SymbolIcon } from './ui'

type Route = { page: 'overview' | 'markets' | 'wallet' } | { page: 'market'; id: string }
const links = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'markets', label: 'Markets', icon: CandlestickChart },
  { id: 'wallet', label: 'Wallet lookup', icon: WalletCards },
] as const

function route(): Route {
  const hash = window.location.hash.slice(1)
  if (hash.startsWith('market/')) {
    try { return { page: 'market', id: decodeURIComponent(hash.slice(7)) } }
    catch { return { page: 'markets' } }
  }
  return { page: hash === 'markets' || hash === 'wallet' ? hash : 'overview' }
}
function savedMarkets(): string[] {
  try {
    const values = JSON.parse(localStorage.getItem('hyperliquid-watchlist') ?? '[]')
    return Array.isArray(values) ? values.filter(value => typeof value === 'string').slice(0, 500) : []
  } catch { return [] }
}

function App() {
  const [view, setView] = useState(route)
  const [preview, setPreview] = useState<string | null>(null)
  const [simulation, setSimulation] = useState<SimulationSeed | null>(null)
  const [previewRange, setPreviewRange] = useState<MarketRange>('24h')
  const [range, setRange] = useState<MarketRange>('24h')
  const [favorites, setFavorites] = useState(savedMarkets)
  const [wallet, setWallet] = useState<string | null>(null)
  const [knownMarkets, setKnownMarkets] = useState<Market[]>([])
  const selection = preview ?? (view.page === 'market' ? view.id : view.page === 'overview' ? 'BTC' : null)
  const streamId = selection && (knownMarkets.some(item => item.id === selection) || selection === 'BTC') ? selection : null
  const data = useMarketData(selection, preview ? previewRange : range, streamId === selection)
  const list = data.list
  const markets = list?.markets ?? knownMarkets
  const market = markets.find(item => item.id === selection) ?? data.snapshot?.market
  const mainData = useRef(data)

  useEffect(() => { if (!preview) mainData.current = data }, [preview, data])
  useEffect(() => {
    if (list?.markets.length) setKnownMarkets(list.markets)
  }, [list])
  useEffect(() => {
    const changed = () => { setView(route()); setPreview(null); setSimulation(null); setRange('24h'); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  const navigate = (page: string, id?: string) => {
    setPreview(null)
    setRange('24h')
    const hash = page === 'market' && id ? 'market/' + encodeURIComponent(id) : page
    if (window.location.hash.slice(1) !== hash) window.location.hash = hash
  }
  const openPreview = (id: string) => {
    if (view.page === 'market' && view.id === id) { setPreview(null); return }
    setPreviewRange('24h')
    setPreview(id)
  }
  const openWallet = (address: string) => {
    setWallet(address.toLowerCase())
    navigate('wallet')
  }
  const favorite = (id: string) => {
    setFavorites(previous => {
      const next = previous.includes(id) ? previous.filter(item => item !== id) : [...previous, id].slice(-500)
      try { localStorage.setItem('hyperliquid-watchlist', JSON.stringify(next)) } catch { /* The watchlist still works in this tab. */ }
      return next
    })
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <a href="#overview" className="brand" aria-label="Hyperliquid Observatory overview"><img src="/mark.svg" width="39" height="39" alt="" /><div><strong>Hyperliquid</strong><span>OBSERVATORY</span></div></a>
      <nav aria-label="Main navigation">{links.map(({ id, label, icon: Icon }) => <a key={id} href={'#' + id} aria-current={view.page === id || (id === 'markets' && view.page === 'market') ? 'page' : undefined}><Icon size={19} /><span>{label}</span></a>)}</nav>
      <div className="sidebar-footer"><a href="https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api" target="_blank" rel="noreferrer"><CircleHelp size={17} /> Data source</a><a className="collective" href="https://omniacsdao.xyz/" target="_blank" rel="noreferrer"><img className="collective-icon" src="/omniacsdao_logo.png" width="43" height="43" alt="" /><span><strong>Omniacs DAO</strong><small>Built for the commons</small></span></a></div>
    </aside>
    <div className="main-shell">
      <header className="topbar">
        <GlobalSearch markets={markets} onMarket={openPreview} onWallet={openWallet} />
        <div className="connection"><div className={'status-pill ' + (data.connected && list?.state === 'live' ? 'is-live' : '')}><span />{data.connected && list?.state === 'live' ? 'Live feed' : !list?.markets.length ? 'Connecting' : list.state === 'stale' || Date.now() - (list.updatedAt ?? 0) > 95_000 ? 'Data delayed' : data.connected ? 'Snapshot' : 'Reconnecting'}</div><span className="updated">{list?.updatedAt ? shortTime(list.updatedAt) + ' UTC' : 'Hyperliquid mainnet'}</span></div>
      </header>
      <main className="content" id="main-content">
        {view.page === 'overview' && <>
          <div className="page-heading"><div><h1>Market overview</h1><p>Follow price, liquidity and funding across Hyperliquid.</p></div><div className="mainnet"><Activity size={16} /> Hyperliquid mainnet</div></div>
          <Metrics markets={markets} />
          <div className="overview-grid"><Featured market={markets.find(item => item.id === 'BTC')} data={preview ? mainData.current : data} range={range} setRange={setRange} open={() => openPreview('BTC')} /><Movers markets={markets} open={openPreview} /></div>
          <MarketDirectory markets={markets} load={data} open={openPreview} saved={favorites} toggle={favorite} setPage={() => navigate('markets')} />
        </>}
        {view.page === 'markets' && <>
          <div className="page-heading"><div><h1>Markets</h1><p>Find and compare native perps, HIP-3 markets and spot pairs.</p></div></div>
          <MarketDirectory markets={markets} load={data} open={openPreview} saved={favorites} toggle={favorite} />
        </>}
        {view.page === 'market' && <MarketScreen key={view.id} market={markets.find(item => item.id === view.id) ?? (!preview ? data.snapshot?.market : undefined)} data={preview ? mainData.current : data} range={range} setRange={setRange} saved={favorites.includes(view.id)} toggle={() => favorite(view.id)} simulate={marketId => setSimulation({ marketId })} />}
        {view.page === 'wallet' && <Wallet address={wallet} onAddress={openWallet} markets={markets} onSimulate={position => setSimulation({ marketId: position.coin, position })} />}
        <footer className="page-foot">
          <span>Hyperliquid public market data</span><span>Research and monitoring · UTC</span>
          <a className="page-foot-brand" href="https://omniacsdao.xyz/" target="_blank" rel="noreferrer"><img src="/omniacsdao_logo.png" width="36" height="36" alt="" /> Omniacs DAO</a>
        </footer>
      </main>
    </div>
    {preview && <Preview onClose={() => setPreview(null)}>
      <MarketScreen market={market} data={data} range={previewRange} setRange={setPreviewRange} saved={favorites.includes(preview)} toggle={() => favorite(preview)} preview expand={() => navigate('market', preview)} />
    </Preview>}
    {simulation && <TradeSimulator seed={simulation} live={markets.find(item => item.id === simulation.marketId)} onClose={() => setSimulation(null)} />}
  </div>
}

function Preview({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} className="preview-dialog" aria-labelledby="preview-title" onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) {
    const rect = event.currentTarget.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose()
  } }}>
    <div className="preview-bar"><h2 id="preview-title">Market preview</h2><button className="icon-button" aria-label="Close market preview" autoFocus onClick={onClose}><X size={21} /></button></div>
    {children}
  </dialog>
}

function GlobalSearch({ markets, onMarket, onWallet }: { markets: Market[]; onMarket: (id: string) => void; onWallet: (address: string) => void }) {
  const [value, setValue] = useState('')
  const [focused, setFocused] = useState(false)
  const [cursor, setCursor] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const container = useRef<HTMLFormElement>(null)
  const query = value.trim().toLowerCase()
  const addressing = query.startsWith('0x')
  const validAddress = walletAddress.test(value.trim())
  const results = query && !addressing ? markets.filter(market => market.symbol.toLowerCase().includes(query) || market.id.toLowerCase().includes(query) || market.venue.toLowerCase().includes(query)).sort((a,b) => {
    const score = (market: Market) => market.symbol.toLowerCase() === query ? 2 : market.symbol.toLowerCase().startsWith(query) ? 1 : 0
    return score(b) - score(a) || (b.volume ?? 0) - (a.volume ?? 0)
  }).slice(0, 7) : []
  const open = focused && Boolean(query)
  const select = (market?: Market) => {
    if (market) onMarket(market.id)
    else if (validAddress) onWallet(value.trim())
    else return
    setValue('')
    setFocused(false)
    field.current?.blur()
  }
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.key === '/' && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLElement && event.target.isContentEditable)) || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) {
        if (document.querySelector('dialog[open]')) return
        event.preventDefault()
        field.current?.focus()
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  return <form ref={container} className="global-search" role="search" onSubmit={event => { event.preventDefault(); select(results[Math.min(cursor, results.length - 1)]) }} onBlur={event => { if (!container.current?.contains(event.relatedTarget)) setFocused(false) }}>
    <Search size={18} className="search-icon" />
    <input ref={field} type="search" aria-label="Search markets or paste a wallet address" autoComplete="off" autoCapitalize="none" spellCheck="false" placeholder="Search markets or paste a wallet address" value={value} onChange={event => { setValue(event.target.value); setCursor(0); setFocused(true) }} onFocus={() => setFocused(true)} onKeyDown={event => {
      if (event.key === 'Escape') { setFocused(false); return }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor(previous => Math.max(0, Math.min(results.length - 1, previous + (event.key === 'ArrowDown' ? 1 : -1))))
      }
    }} />
    <kbd aria-hidden="true">/</kbd>
    {open && <div className="search-popover">
      {addressing ? validAddress ? <button type="button" className="search-result highlighted" onClick={() => select()}><WalletCards size={21} /><span className="grow truncate"><b>Open wallet preview</b><small>{value.trim()}</small></span></button> : <p className="search-none">Enter the full 42-character address.</p> :
        results.length ? results.map((market,index) => <button type="button" key={market.id} className={'search-result ' + (cursor === index ? 'highlighted' : '')} onMouseEnter={() => setCursor(index)} onClick={() => select(market)}><SymbolIcon market={market} /><span className="grow truncate"><b>{market.symbol}</b><small>{market.kind === 'hip3' ? market.venue : kindLabel[market.kind]}</small></span><span>{marketPrice(market.price, market.kind, market.collateral)}</span></button>) : <NoSearchResults />}
      {results.length > 1 && <div className="search-hint"><ChevronsUpDown size={14} /> Navigate with arrow keys · Enter to select</div>}
    </div>}
  </form>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
