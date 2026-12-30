import type { MonthSummary } from '../types'

export interface CategoryStats {
  category:    string
  amount:      number
  /** Average per month over the months shown, counting months without any as $0. */
  average:     number
  /** Difference from `average` in whole percent; null when there is nothing to compare. */
  vsAvgPct:    number | null
  /** Spend in the calendar month before; null when it is before the data shown. */
  prevAmount:  number | null
  /** Bar length relative to the month's biggest category, 0-100. */
  sharePct:    number
}

const monthIndex = (m: MonthSummary) => m.year * 12 + m.month

/** One row per category with any spending in `months`, biggest first in the selected month. */
export function categoryStats(months: MonthSummary[], selectedIdx: number): CategoryStats[] {
  const selected = months[selectedIdx]
  if (!selected) return []

  // Months without receipts are missing from the data, so match by date, not position
  const prevIndex = monthIndex(selected) - 1
  const prev      = months.find(m => monthIndex(m) === prevIndex)
  const hasPrev   = prev != null || months.some(m => monthIndex(m) < prevIndex)

  const categories = new Set(months.flatMap(m => Object.keys(m.by_category)))
  const rows: CategoryStats[] = []
  for (const category of categories) {
    if (!months.some(m => (m.by_category[category] ?? 0) > 0)) continue
    const amount  = selected.by_category[category] ?? 0
    const average = months.reduce((sum, m) => sum + (m.by_category[category] ?? 0), 0) / months.length
    rows.push({
      category,
      amount,
      average,
      // Nothing bought is always -100%, which says no more than the empty amount does
      vsAvgPct: amount > 0 && average > 0 ? Math.round((amount / average - 1) * 100) : null,
      prevAmount: hasPrev ? (prev?.by_category[category] ?? 0) : null,
      sharePct: 0,
    })
  }

  rows.sort((a, b) => b.amount - a.amount || b.average - a.average)
  const max = Math.max(0, ...rows.map(r => r.amount))
  for (const r of rows) r.sharePct = max > 0 ? Math.max(0, (r.amount / max) * 100) : 0
  return rows
}
