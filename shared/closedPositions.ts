import type { ClosedPosition, PositionFill } from './model.js'

const precision = 10n ** 12n
function units(value: string) {
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.')
  const magnitude = BigInt(whole) * precision + BigInt(fraction.padEnd(12, '0'))
  return value.startsWith('-') ? -magnitude : magnitude
}
const abs = (value: bigint) => value < 0n ? -value : value

type Open = Omit<ClosedPosition, 'closedAt'>
type Transition = { fill: PositionFill; start: bigint; end: bigint }

function addFill(position: Open, fill: PositionFill, pnl: number | null, feePart = 1) {
  if (position.pnl === null || pnl === null) position.pnl = null
  else position.pnl += pnl
  if (fill.fee === null || !fill.feeToken) position.feesComplete = false
  else position.fees[fill.feeToken] = (position.fees[fill.feeToken] ?? 0) + fill.fee * feePart
}

export function reconstructPositions(fills: PositionFill[]) {
  const groups = new Map<string, Transition[]>()
  for (const fill of new Map(fills.map(item => [item.id, item])).values()) {
    const start = units(fill.start)
    const size = units(fill.size)
    const list = groups.get(fill.coin) ?? []
    list.push({ fill, start, end: start + (fill.side === 'buy' ? size : -size) })
    groups.set(fill.coin, list)
  }

  const closed: ClosedPosition[] = []
  for (const rows of groups.values()) {
    rows.sort((a, b) => a.fill.time - b.fill.time)
    let open: Open | null = null
    let previous: bigint | undefined
    const make = (row: Transition, side: bigint, complete: boolean, afterFlip = false): Open => ({
      id: row.fill.id + (afterFlip ? '/flip' : ''), coin: row.fill.coin, side: side > 0n ? 'long' : 'short',
      openedAt: complete ? row.fill.time : null, complete, pnl: 0, fees: Object.create(null), feesComplete: true,
    })

    for (let i = 0; i < rows.length;) {
      let end = i + 1
      while (end < rows.length && rows[end].fill.time === rows[i].fill.time) end++
      let sameTime = rows.slice(i, end)
      i = end

      const continuous = (chain: Transition[]) => (previous === undefined || chain[0].start === previous)
        && chain.every((row, index) => index === 0 || chain[index - 1].end === row.start)
      let intact = continuous(sameTime)
      if (!intact && sameTime.length > 1) {
        const reverse = [...sameTime].reverse()
        if (continuous(reverse)) {
          sameTime = reverse
          intact = true
        }
      }
      if (!intact && open) open.complete = false

      for (const row of sameTime) {
        const { fill, start, end: after } = row
        const matched = previous === undefined || previous === start
        if (!matched) open = null
        if (start === 0n) open = make(row, after, intact)
        else if (!open) open = make(row, start, false)

        const flipped = start !== 0n && after !== 0n && (start < 0n) !== (after < 0n)
        if (flipped) {
          const closingFraction = Number(abs(start)) / Number(abs(after - start))
          addFill(open, fill, fill.pnl, closingFraction)
          closed.push({ ...open, closedAt: fill.time })
          open = make(row, after, intact, true)
          addFill(open, fill, 0, 1 - closingFraction)
        } else {
          addFill(open, fill, fill.pnl)
          if (after === 0n) {
            closed.push({ ...open, closedAt: fill.time })
            open = null
          }
        }
        previous = after
      }
    }
  }
  return closed.sort((a, b) => b.closedAt - a.closedAt)
}

export function closedPositionStats(rows: ClosedPosition[]) {
  const complete = rows.filter(row => row.complete)
  const valued = complete.filter((row): row is ClosedPosition & { pnl: number } => row.pnl !== null)
  const wins = valued.filter(row => row.pnl > 0).length
  const gains = valued.reduce((total, row) => total + Math.max(0, row.pnl), 0)
  const losses = valued.reduce((total, row) => total + Math.min(0, row.pnl), 0)
  return { count: complete.length, valued: valued.length, wins, gains, losses, pnl: gains + losses }
}
