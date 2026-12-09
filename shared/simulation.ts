import type { MarginTier } from './model.js'

export interface TradeInputs {
  side: 'long' | 'short'
  entry: number
  size: number
  leverage: number
  exit: number | null
  reference: number | null
}

export function simulateTrade(inputs: TradeInputs, tiers: MarginTier[], assetMaxLeverage: number) {
  const { side, entry, size, leverage, exit, reference } = inputs
  const notional = entry * size
  if (![entry, size, notional].every(value => Number.isFinite(value) && value > 0)) return null
  if (!tiers.length) return null

  let deduction = 0
  const schedule = tiers.map((tier, index) => {
    const rate = 1 / (2 * tier.maxLeverage)
    if (index) deduction += tier.lowerBound * (rate - 1 / (2 * tiers[index - 1].maxLeverage))
    return { ...tier, rate, deduction }
  })
  const tier = schedule.findLast(tier => notional >= tier.lowerBound)
  if (!tier) return null
  const maxLeverage = Math.min(assetMaxLeverage, tier.maxLeverage)
  if (!Number.isInteger(leverage) || leverage < 1 || leverage > maxLeverage) return { maxLeverage, estimate: null }

  const sign = side === 'long' ? 1 : -1
  const margin = notional / leverage
  let liquidation: number | null = null
  for (const [index, item] of schedule.entries()) {
    const mark = (sign * notional - margin - item.deduction) / (size * (sign - item.rate))
    const upper = schedule[index + 1]?.lowerBound ?? Infinity
    if (Number.isFinite(mark) && mark > 0 && size * mark >= item.lowerBound && size * mark <= upper) {
      liquidation = mark
      break
    }
  }
  const comparison = reference && reference > 0 ? reference : entry
  const distance = liquidation === null ? null : 100 * sign * (comparison - liquidation) / comparison
  const pnl = exit !== null && Number.isFinite(exit) && exit > 0 ? sign * size * (exit - entry) : null
  return { maxLeverage, estimate: { notional, margin, liquidation, distance, pnl } }
}
