import type { LineItem } from '../types'

export interface CategoryGroup {
  category: string
  items:    LineItem[]
  amount:   number
  /** Share of the receipt's items in whole percent; null when they don't add up to a positive amount. */
  sharePct: number | null
  /** Width in the stacked bar, 0-100. Refunds and discounts have none. */
  barPct:   number
}

type Amounts = Pick<LineItem, 'price' | 'quantity' | 'discount'>

/** The line's price as printed, before its discount. */
export function grossTotal(item: Amounts): number {
  return item.price * item.quantity
}

/** What was paid for the line. */
export function lineTotal(item: Amounts): number {
  return grossTotal(item) - (item.discount ?? 0)
}

/** Group a receipt's items by category, biggest first, keeping receipt order within each. */
export function groupByCategory(items: LineItem[]): CategoryGroup[] {
  const byCategory = new Map<string, LineItem[]>()
  for (const item of items) {
    const category = item.category || 'Uncategorized'
    const group = byCategory.get(category)
    if (group) group.push(item)
    else byCategory.set(category, [item])
  }

  const groups = [...byCategory].map(([category, its]) => ({
    category,
    items: its,
    amount: its.reduce((sum, i) => sum + lineTotal(i), 0),
  }))
  const total    = groups.reduce((sum, g) => sum + g.amount, 0)
  const positive = groups.reduce((sum, g) => sum + Math.max(0, g.amount), 0)

  return groups
    .sort((a, b) => b.amount - a.amount)
    .map(g => ({
      ...g,
      sharePct: total > 0 ? Math.round((g.amount / total) * 100) : null,
      barPct:   positive > 0 ? (Math.max(0, g.amount) / positive) * 100 : 0,
    }))
}
