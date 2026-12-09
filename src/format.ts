const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const compactUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 })
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
export function price(value: number | null | undefined, unit = '$') {
  if (value == null) return '—'
  if (unit === '$' && (Math.abs(value) >= 1 || value === 0)) return usd.format(value)
  const digits = value === 0 ? 2 : Math.min(10, Math.max(2, 3 - Math.floor(Math.log10(Math.abs(value)))))
  const text = Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: Math.min(digits, 2) })
  return (value < 0 ? '−' : '') + unit + text
}
export const marketPrice = (value: number | null | undefined, kind: string, quote?: string | null) =>
  kind === 'spot' && quote && !['USDC', 'USDT', 'USDH', 'USDE'].includes(quote.toUpperCase()) ? price(value, '') + (value == null ? '' : ' ' + quote) : price(value)
export const compactPrice = (value: number | null | undefined) => value != null && Math.abs(value) >= 1_000_000 ? compactUsd.format(value) : price(value)
export const amount = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: 8 })
export const compactAmount = (value: number | null | undefined, prefix = '') => value == null ? '—' : prefix + compact.format(value)
export const signed = (value: number | null | undefined, digits = 2) => value == null ? '—' : (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toFixed(digits) + '%'
export const funding = (value: number | null | undefined) => value == null ? '—' : signed(value * 100, 4)
export const direction = (value: number | null | undefined) => (value ?? 0) > 0 ? 'positive' : (value ?? 0) < 0 ? 'negative' : 'muted'
export const shortTime = (value: number) => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC' })
export const dateTime = (value: number) => new Date(value).toLocaleString('en-GB', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
export const utcDate = (value: number) => new Date(value).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
export const kindLabel = { native: 'Native perp', hip3: 'HIP-3', spot: 'Spot' } as const
