import type { Market, MarketTrends } from '../shared/model'
import { endpoint, useResource } from './data'
import { marketPrice, shortTime, utcDate } from './format'

export function TrendIndicator({ market }: { market: Market }) {
  const trends = useResource<MarketTrends>(endpoint('/api/market/trends', { id: market.id }), 60_000)
  const quote = (value: number) => marketPrice(value, market.kind, market.collateral)
  return <section className="trend-indicator" aria-label="Price trend">
    <div className="trend-readings">
      {([['hourly', '1h'], ['daily', '1d']] as const).map(([key, label]) => {
        const trend = trends.data?.[key]
        const tone = trend?.direction === 'Up' ? 'positive' : trend?.direction === 'Down' ? 'negative' : 'muted'
        return <div key={key} className="trend-reading">
          <span>{label} trend</span> <strong className={tone}>{trend?.direction ?? (trends.data || trends.error ? 'Unavailable' : 'Loading…')}</strong>
          {trend && <small title={'Candle closed ' + utcDate(trend.closedAt) + ' ' + shortTime(trend.closedAt) + ' UTC'}>{quote(trend.close)} close · {quote(trend.average)} SMA</small>}
        </div>
      })}
    </div>
    <details>
      <summary>How trends are measured</summary>
      <p>Uses the latest completed candle and its 20-candle simple moving average. Up means the close is above a rising average. Down means it is below a falling average. Other combinations are Mixed.</p>
      {trends.data && <p>{([['1h', trends.data.hourly], ['1d', trends.data.daily]] as const).flatMap(([label, value]) =>
        value ? [label + ' candle closed ' + utcDate(value.closedAt) + ' ' + shortTime(value.closedAt) + ' UTC'] : []).join(' · ')}</p>}
    </details>
  </section>
}
