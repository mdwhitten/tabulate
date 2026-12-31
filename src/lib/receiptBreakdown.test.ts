import { describe, it, expect } from 'vitest'
import { groupByCategory, grossTotal, lineTotal } from './receiptBreakdown'
import type { LineItem } from '../types'

let id = 0
function item(clean_name: string, category: string | null, price: number, quantity = 1): LineItem {
  return { id: ++id, raw_name: clean_name, clean_name, category: category as string, category_source: 'ai', price, quantity, receipt_id: 1 }
}

describe('groupByCategory', () => {
  it('groups items with totals and shares, biggest first', () => {
    const groups = groupByCategory([
      item('Bananas', 'Produce', 5), item('Beef', 'Meat', 60), item('Avocados', 'Produce', 10, 2), item('Milk', 'Dairy', 15),
    ])
    expect(groups.map(g => [g.category, g.amount, g.sharePct, g.barPct])).toEqual([
      ['Meat', 60, 60, 60], ['Produce', 25, 25, 25], ['Dairy', 15, 15, 15],
    ])
    expect(groups[1].items.map(i => i.clean_name)).toEqual(['Bananas', 'Avocados'])
  })

  it('leaves refunds and discounts out of the bar', () => {
    const groups = groupByCategory([item('Beef', 'Meat', 60), item('Milk', 'Dairy', 60), item('Coupon', 'Other', -20)])
    expect(groups.map(g => g.barPct)).toEqual([50, 50, 0])
    expect(groups[2]).toMatchObject({ category: 'Other', amount: -20, sharePct: -20 })
  })

  it('has no shares when the items add up to nothing', () => {
    expect(groupByCategory([item('Return', 'Other', -20)])).toMatchObject([{ sharePct: null, barPct: 0 }])
  })

  it('keeps items without a category', () => {
    expect(groupByCategory([item('Mystery', null, 3)])[0].category).toBe('Uncategorized')
    expect(groupByCategory([])).toEqual([])
  })
})

describe('lineTotal', () => {
  it('is what was paid: quantity times price, less the discount', () => {
    const it = { price: 5, quantity: 2, discount: 4 }
    expect(lineTotal(it)).toBe(6)
    expect(grossTotal(it)).toBe(10)
    expect(lineTotal({ price: 5, quantity: 2 })).toBe(10)
  })

  it('is what categories add up', () => {
    const [group] = groupByCategory([{ ...item('Pods', 'Household', 18), discount: 4 }])
    expect(group.amount).toBe(14)
  })
})
