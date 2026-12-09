import { useEffect, useMemo, useState } from 'react'
import { Activity, CandlestickChart, CircleDollarSign, ListFilter, SearchX, TrendingUp } from 'lucide-react'
import type { Book, Market, MarketRange } from '../shared/model'
import type { useMarketData } from './data'
import { amount, compactAmount, direction, funding, kindLabel, marketPrice, price, shortTime, signed } from './format'
import { Chart } from './Chart'
import { TrendIndicator } from './TrendIndicator'
import { Empty, Favorite, Kind, Loading, RangeControl, SymbolIcon } from './ui'

export type LiveMarketData = ReturnType<typeof useMarketData>
type Filter = 'all' | Market['kind'] | 'saved'
type Sort = 'volume' | 'change' | 'funding' | 'openInterest' | 'symbol'
const pageSize = 9
const filters: [Filter, string][] = [['all', 'All markets'], ['native', 'Native perps'], ['hip3', 'HIP-3'], ['spot', 'Spot'], ['saved', 'Watchlist']]
const sortFields: [Sort, string][] = [['volume', '24h volume'], ['change', '24h change'], ['funding', 'Funding rate'], ['openInterest', 'Open interest · USD est.'], ['symbol', 'Symbol']]
const usdQuote = (market: Market) => market.kind !== 'spot' || ['USDC', 'USDT', 'USDH', 'USDE'].includes(market.collateral?.toUpperCase() ?? '')
const volumeText = (market: Market) => usdQuote(market) ? compactAmount(market.volume, '$') : compactAmount(market.volume) + (market.volume === null ? '' : ' ' + market.collateral)
const openInterestUsd = (market: Market) => market.openInterest === null || market.price === null ? null : market.openInterest / 2 * market.price
const comparableVolume = (market: Market) => usdQuote(market) ? market.volume : null
export function sortMarkets(markets: Market[], field: Sort, descending = true) {
  const value = field === 'volume' ? comparableVolume : field === 'openInterest' ? openInterestUsd : (market: Market) => field === 'symbol' ? null : market[field]
  return [...markets].sort((a, b) => {
    if (field === 'symbol') return a.symbol.localeCompare(b.symbol) * (descending ? -1 : 1)
    const left = value(a)
    const right = value(b)
    if (left === null && right === null) return a.symbol.localeCompare(b.symbol)
    if (left === null) return 1
    if (right === null) return -1
    return (descending ? right - left : left - right) || a.symbol.localeCompare(b.symbol)
  })
}

export function Metrics({ markets }: { markets: Market[] }) {
  const perps = markets.filter(market => market.kind === 'native')
  const nativeVolume = perps.reduce((sum, item) => sum + (item.volume ?? 0), 0)
  const btc = markets.find(market => market.id === 'BTC')
  const traded = markets.filter(market => (market.volume ?? 0) > 0 && market.change !== null)
  const gainers = traded.filter(market => market.change! > 0).length
  const losers = traded.filter(market => market.change! < 0).length
  const breadth = gainers + losers ? gainers / (gainers + losers) * 100 : 50
  return <div className="metrics-grid">
    <div className="metric"><div className="metric-label"><span>Native perp volume</span><CircleDollarSign /></div><strong>{compactAmount(markets.length ? nativeVolume : null, '$')}</strong><small>Last 24 hours</small></div>
    <div className="metric"><div className="metric-label"><span>Markets listed</span><CandlestickChart /></div><strong>{markets.length ? amount(markets.length) : '—'}</strong><small>Native perps, HIP-3 and spot</small></div>
    <div className="metric"><div className="metric-label"><span>Bitcoin mark price</span><Activity /></div><strong>{price(btc?.price)}</strong><small className={direction(btc?.change)}>{signed(btc?.change)} <span className="muted">past 24h</span></small></div>
    <div className="metric"><div className="metric-label"><span>Market breadth</span><TrendingUp /></div><strong className="breadth"><span className="positive">{markets.length ? gainers : '—'}</span><span className="muted"> / </span><span className="negative">{markets.length ? losers : '—'}</span></strong><div className="breadth-line" aria-hidden="true"><span style={{ width: breadth + '%' }} /></div><small>Gainers / decliners · traded markets</small></div>
  </div>
}

export function Movers({ markets, open }: { markets: Market[]; open: (id: string) => void }) {
  const [side, setSide] = useState<'up' | 'down'>('up')
  const movers = useMemo(() => sortMarkets(markets.filter(market => (comparableVolume(market) ?? 0) >= 50_000 && (side === 'up' ? (market.change ?? 0) > 0 : (market.change ?? 0) < 0)), 'change', side === 'up').slice(0, 5), [markets, side])
  return <section className="panel movers">
    <div className="panel-heading"><div><h2>Top movers</h2><p>24h change · $50k+ in volume</p></div><div className="segments"><button aria-pressed={side === 'up'} onClick={() => setSide('up')}>Up</button><button aria-pressed={side === 'down'} onClick={() => setSide('down')}>Down</button></div></div>
    {movers.length ? <div className="movers-list">{movers.map(market => <button className="mover" key={market.id} onClick={() => open(market.id)}>
      <SymbolIcon market={market} /><span className="grow truncate"><b>{market.symbol}</b><small>{market.venue}</small></span>
      <span className={'mover-change ' + direction(market.change)}>{signed(market.change)}</span>
    </button>)}</div> : <Empty title={markets.length ? 'No qualifying movers' : 'Waiting for prices'} />}
  </section>
}

export function MarketDirectory({ markets, load, open, saved, toggle, setPage }: {
  markets: Market[]; load: LiveMarketData; open: (id: string) => void; saved: string[]
  toggle: (id: string) => void; setPage?: () => void
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [venue, setVenue] = useState('all')
  const [sort, setSort] = useState<Sort>('volume')
  const [descending, setDescending] = useState(true)
  const [page, nextPage] = useState(0)
  const venues = useMemo(() => [...new Map(markets.filter(market => market.kind === 'hip3').map(market => [market.venueId, market.venue])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [markets])
  const filtered = useMemo(() => sortMarkets(markets.filter(market =>
    (filter === 'all' || (filter === 'saved' ? saved.includes(market.id) : market.kind === filter)) && (venue === 'all' || market.venueId === venue)
  ), sort, descending), [markets, filter, saved, venue, sort, descending])
  const lastPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1)
  const current = Math.min(page, lastPage)
  const shown = filtered.slice(current * pageSize, (current + 1) * pageSize)
  const changeSort = (field: Sort) => {
    setDescending(field === sort ? !descending : field !== 'symbol')
    setSort(field)
    nextPage(0)
  }
  const heading = (label: string, field: Sort) => <th aria-sort={sort === field ? descending ? 'descending' : 'ascending' : 'none'}><button className="th-button" onClick={() => changeSort(field)}>{label}{sort === field && <span aria-hidden="true">{descending ? '↓' : '↑'}</span>}</button></th>

  return <section className="panel directory" aria-label="Market directory">
    <div className="panel-heading directory-heading"><div><h2>Markets</h2><p>Browse the Hyperliquid order books.</p></div>{setPage && <button className="secondary" onClick={setPage}>Browse markets</button>}</div>
    <div className="directory-controls">
      <div className="filter-tabs" aria-label="Market type">{filters.map(([id, title]) => <button key={id} aria-pressed={filter === id} onClick={() => { setFilter(id); setVenue('all'); nextPage(0) }}>{title}{id === 'saved' && saved.length > 0 ? ' ' + saved.length : ''}</button>)}</div>
      <div className="directory-selects">
        {filter === 'hip3' && <label className="select-wrap"><span className="sr-only">HIP-3 venue</span><select value={venue} onChange={event => { setVenue(event.target.value); nextPage(0) }}><option value="all">All venues</option>{venues.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
        <label className="select-wrap sort-select"><ListFilter size={15} /><span className="sr-only">Sort markets by</span><select value={sort} onChange={event => { setSort(event.target.value as Sort); setDescending(event.target.value !== 'symbol'); nextPage(0) }}>{sortFields.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </div>
    </div>
    {shown.length ? <div className="table-wrap"><table className="market-table"><thead><tr><th aria-label="Watchlist" />{heading('Market', 'symbol')}<th>Price</th>{heading('24h change', 'change')}{heading('24h volume', 'volume')}{heading('Funding / hr', 'funding')}{heading('Open interest', 'openInterest')}</tr></thead><tbody>
      {shown.map(market => <tr key={market.id}>
        <td><Favorite market={market} selected={saved.includes(market.id)} onClick={() => toggle(market.id)} /></td>
        <td><button className="market-row-name" onClick={() => open(market.id)}><SymbolIcon market={market} /><span><b>{market.symbol}</b><small>{market.kind === 'hip3' ? market.venue : kindLabel[market.kind]}</small></span></button></td>
        <td>{marketPrice(market.price, market.kind, market.collateral)}</td><td className={direction(market.change)}>{signed(market.change)}</td>
        <td>{volumeText(market)}</td><td className={direction(market.funding)}>{funding(market.funding)}</td>
        <td>{compactAmount(openInterestUsd(market), '$')}</td>
      </tr>)}
    </tbody></table></div> : load.listError && !markets.length ? <Empty error title="Markets unavailable" detail={load.listError} action={<button className="secondary" onClick={load.reloadList}>Retry</button>} />
    : markets.length ? <Empty title={filter === 'saved' ? 'Your watchlist is empty' : 'No matching markets'} detail={filter === 'saved' ? 'Star a market to keep it here.' : 'Try another market type or venue.'} />
    : <Loading label="Loading Hyperliquid markets" />}
    {filtered.length > 0 && <div className="table-foot"><span>{current * pageSize + 1}–{current * pageSize + shown.length} of {amount(filtered.length)}</span><div className="pager"><button className="secondary" aria-label="Previous page" disabled={!current} onClick={() => nextPage(current - 1)}>Previous</button><button className="secondary" aria-label="Next page" disabled={current >= lastPage} onClick={() => nextPage(current + 1)}>Next</button></div></div>}
  </section>
}

export function Featured({ market, data, range, setRange, open }: { market?: Market; data: LiveMarketData; range: MarketRange; setRange: (range: MarketRange) => void; open: () => void }) {
  return <section className="panel featured">
    <div className="panel-heading"><div><h2>Market focus</h2><p>Bitcoin perpetual</p></div><RangeControl range={range} onChange={setRange} /></div>
    <div className="feature-quote"><div>{market && <SymbolIcon market={market} size="large" />}<div><div className="feature-price">{price(market?.price)}</div><div className={'feature-change ' + direction(market?.change)}>{signed(market?.change)} <span className="muted">past 24h</span></div></div></div><button className="secondary" onClick={open} disabled={!market}>View BTC</button></div>
    <div className="chart-wrap featured-chart">
      {data.candles.length ? <Chart key={range} candles={data.candles} label="BTC price history" /> : (data.error || data.snapshot?.unavailable.includes('chart')) ? <Empty error title="Price history unavailable" action={<button className="secondary" onClick={data.reload}>Retry</button>} /> : data.snapshot ? <Empty title="No candles in this range" /> : <Loading label="Loading price history" />}
    </div>
  </section>
}

export function MarketScreen({ market, data, range, setRange, saved, toggle, preview = false, expand, simulate }: {
  market?: Market; data: LiveMarketData; range: MarketRange; setRange: (range: MarketRange) => void; saved: boolean
  toggle: () => void; preview?: boolean; expand?: () => void; simulate?: (id: string) => void
}) {
  const [section, setSection] = useState<'price' | 'book' | 'trades' | 'funding'>('price')
  useEffect(() => { setSection('price') }, [market?.id])
  if (!market) return data.error ? <Empty error title="Market unavailable" detail={data.error} action={<button className="secondary" onClick={data.reload}>Retry</button>} /> : <Loading label="Loading market" />
  const full = !preview
  const quote = (value: number | null) => marketPrice(value, market.kind, market.collateral)
  const history = data.snapshot?.funding ?? []
  return <div className={preview ? 'market-screen preview-content' : 'market-screen'}>
    <div className="market-identity"><SymbolIcon market={market} size="large" /><div className="grow"><div className="market-title"><h1>{market.symbol}</h1><Kind market={market} /></div><p>{market.venue}{market.kind !== 'spot' && market.collateral ? ' · ' + market.collateral + ' collateral' : ''}</p></div><div className="market-actions">{full && market.kind !== 'spot' && simulate && <button className="secondary" onClick={() => simulate(market.id)}>Simulate trade</button>}<Favorite market={market} selected={saved} onClick={toggle} /></div></div>
    <div className="market-summary">
      <div><small>{market.kind === 'spot' ? 'Price' : 'Mark price'}</small><strong>{quote(market.price)}</strong></div>
      <div><small>24h change</small><strong className={direction(market.change)}>{signed(market.change)}</strong></div>
      <div><small>24h volume</small><strong>{volumeText(market)}</strong></div>
      {market.kind !== 'spot' && <><div><small>Funding / hr</small><strong className={direction(market.funding)}>{funding(market.funding)}</strong></div><div><small>Open interest <span title="Estimated one-sided notional. Base units × mark price ÷ 2.">· USD est.</span></small><strong>{compactAmount(openInterestUsd(market), '$')}</strong></div><div><small>Oracle price</small><strong>{price(market.oracle)}</strong></div></>}
    </div>
    <section className="panel market-chart-panel">
      <div className="panel-heading market-chart-controls">
        {full ? <div className="filter-tabs">{(['price', 'book', 'trades', ...(market.kind === 'spot' ? [] : ['funding'])] as const).map(tab => <button key={tab} aria-pressed={section === tab} onClick={() => setSection(tab as typeof section)}>{{price: 'Price', book: 'Order book', trades: 'Trades', funding: 'Funding'}[tab as typeof section]}</button>)}</div> : <h2>Price history</h2>}
        {(section === 'price' || section === 'funding') && <RangeControl range={range} onChange={setRange} />}
      </div>
      {full && section === 'price' && <TrendIndicator key={market.id} market={market} />}
      {(section === 'price' || !full) && <div className={'chart-wrap ' + (preview ? 'preview-chart' : 'detail-chart')}>
        {data.candles.length ? <Chart key={market.id + range} candles={data.candles} mode={preview ? 'area' : 'candles'} label={market.symbol + ' price history'} />
          : (data.error || data.snapshot?.unavailable.includes('chart')) ? <Empty error title="Price history unavailable" action={<button className="secondary" onClick={data.reload}>Retry</button>} /> : data.snapshot ? <Empty title="No candles in this range" /> : <Loading label="Loading price history" />}
      </div>}
      {full && section === 'book' && (data.book ? <OrderBook market={market} book={data.book} /> : <Empty title={data.snapshot?.unavailable.includes('order book') ? 'Order book unavailable' : 'Waiting for the order book'} />)}
      {full && section === 'trades' && (data.trades.length ? <div className="table-wrap detail-table"><table><thead><tr><th>Time UTC</th><th>Side</th><th>Price</th><th>Size</th></tr></thead><tbody>{data.trades.map(trade => <tr key={trade.id}><td>{shortTime(trade.time)}</td><td className={trade.side === 'buy' ? 'positive' : 'negative'}>{trade.side === 'buy' ? 'Buy' : 'Sell'}</td><td>{quote(trade.price)}</td><td>{amount(trade.size)}</td></tr>)}</tbody></table></div> : <Empty title={data.snapshot?.unavailable.includes('trades') ? 'Trades unavailable' : 'No recent trades'} />)}
      {full && section === 'funding' && <div className="chart-wrap detail-chart">{history.length ? <Chart key={market.id + range + '/funding'} points={history.map(item => ({ time: item.time, value: item.rate * 100 }))} mode="percent" label={market.symbol + ' hourly funding history'} color="#82dfc5" /> : <Empty title={data.snapshot?.unavailable.includes('funding') ? 'Funding history unavailable' : 'No funding in this range'} />}</div>}
    </section>
    {expand && <button className="primary expand-market" onClick={expand}>Open full market</button>}
    {full && <p className="data-note">{market.updatedAt ? 'Market data as of ' + shortTime(market.updatedAt) + ' UTC' : 'Waiting for market data'} · Source: Hyperliquid</p>}
  </div>
}

function OrderBook({ market, book }: { market: Market; book: Book }) {
  const bestBid = book.bids[0]?.price
  const bestAsk = book.asks[0]?.price
  const spread = bestBid !== undefined && bestAsk !== undefined ? bestAsk - bestBid : null
  const mid = bestBid !== undefined && bestAsk !== undefined ? (bestAsk + bestBid) / 2 : 0
  const maxSize = Math.max(...book.bids.map(row => row.size), ...book.asks.map(row => row.size), 1)
  const side = (name: string, rows: Book['asks']) => <section><h3 className={name === 'Bids' ? 'positive' : 'negative'}>{name}</h3>
    {rows.length ? <table><thead><tr><th>Price</th><th>Size</th><th>Orders</th></tr></thead><tbody>{rows.map(row => <tr key={row.price} style={{ '--depth': row.size / maxSize * 100 + '%' } as React.CSSProperties}><td>{marketPrice(row.price, market.kind, market.collateral)}</td><td>{amount(row.size)}</td><td>{row.orders}</td></tr>)}</tbody></table> : <p className="muted">No open levels.</p>}</section>
  return <div className="order-book"><p>Spread <b>{marketPrice(spread, market.kind, market.collateral)}</b> <span>{spread !== null && mid > 0 ? (spread / mid * 10_000).toFixed(2) + ' bps' : ''}</span><small>{shortTime(book.time)} UTC</small></p><div className="book-grid">{side('Bids', book.bids)}{side('Asks', book.asks)}</div></div>
}

export function NoSearchResults() { return <div className="search-none"><SearchX size={18} /> No matching markets</div> }
