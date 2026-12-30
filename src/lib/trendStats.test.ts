import { describe, it, expect } from 'vitest'
import { categoryStats } from './trendStats'
import type { MonthSummary } from '../types'

function month(year: number, m: number, by_category: Record<string, number>): MonthSummary {
  const total = Object.values(by_category).reduce((a, b) => a + b, 0)
  return { year, month: m, month_label: `${m}/${year}`, total, by_category }
}
const row = (months: MonthSummary[], idx: number, cat: string) =>
  categoryStats(months, idx).find(r => r.category === cat)

describe('categoryStats', () => {
  it('compares the selected month with the average of all months shown', () => {
    const months = [month(2025, 12, { Produce: 50 }), month(2026, 1, { Produce: 100 }), month(2026, 2, { Produce: 150 })]
    expect(row(months, 2, 'Produce')).toMatchObject({ amount: 150, average: 100, vsAvgPct: 50, prevAmount: 100 })
    expect(row(months, 0, 'Produce')).toMatchObject({ vsAvgPct: -50 })
    expect(row(months, 1, 'Produce')).toMatchObject({ vsAvgPct: 0 })
  })

  it('counts months without spending as zero in the average', () => {
    const months = [month(2026, 1, { Frozen: 0 }), month(2026, 2, { Frozen: 60 })]
    expect(row(months, 1, 'Frozen')).toMatchObject({ average: 30, vsAvgPct: 100, prevAmount: 0 })
  })

  it('has no percentage when nothing was spent, but keeps the row', () => {
    const months = [month(2026, 1, { Frozen: 60 }), month(2026, 2, { Frozen: 0 })]
    expect(row(months, 1, 'Frozen')).toMatchObject({ amount: 0, average: 30, vsAvgPct: null, prevAmount: 60 })
  })

  it('drops categories never bought in the months shown', () => {
    expect(categoryStats([month(2026, 2, { Produce: 10, Frozen: 0 })], 0).map(r => r.category)).toEqual(['Produce'])
  })

  it('uses the previous calendar month, across years and gaps', () => {
    const months = [month(2025, 11, { Produce: 10 }), month(2025, 12, { Produce: 20 }), month(2026, 1, { Produce: 30 }), month(2026, 3, { Produce: 40 })]
    expect(row(months, 2, 'Produce')?.prevAmount).toBe(20)
    expect(row(months, 3, 'Produce')?.prevAmount).toBe(0)      // no receipts in February
    expect(row(months, 0, 'Produce')?.prevAmount).toBeNull()   // before the data shown
  })

  it('sorts by amount and scales bars to the biggest', () => {
    const rows = categoryStats([month(2026, 2, { Frozen: 25, Produce: 100 })], 0)
    expect(rows.map(r => [r.category, r.sharePct])).toEqual([['Produce', 100], ['Frozen', 25]])
  })

  it('returns nothing without data', () => {
    expect(categoryStats([], 0)).toEqual([])
  })
})
