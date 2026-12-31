import { describe, it, expect } from 'vitest'
import { savingsInItems, totalsGap } from './receiptTotals'

describe('totalsGap', () => {
  it('is 0 when items and tax add up to the total', () => {
    expect(totalsGap({ subtotal: 20, tax: 1.5, discounts: 0, total: 21.5 })).toBe(0)
    expect(totalsGap({ subtotal: 9.9999, tax: 0, discounts: 0, total: 10.02 })).toBe(0)
  })

  it('is what is missing from or extra in the items otherwise', () => {
    expect(totalsGap({ subtotal: 20, tax: 1.5, discounts: 0, total: 25 })).toBe(3.5)
    expect(totalsGap({ subtotal: 20, tax: 1.5, discounts: 0, total: 20 })).toBe(-1.5)
    expect(totalsGap({ subtotal: 10, tax: 0, discounts: 0, total: 10.03 })).toBe(0.03)
  })

  it('takes discounts off, unless they were entered as an item', () => {
    expect(totalsGap({ subtotal: 20, tax: 0, discounts: 5, total: 15 })).toBe(0)
    expect(totalsGap({ subtotal: 15, tax: 0, discounts: 5, total: 15 })).toBe(0)
    expect(totalsGap({ subtotal: 22, tax: 0, discounts: 5, total: 15 })).toBe(-2)
  })
})

describe('savingsInItems', () => {
  it('is true only when the receipt adds up without its savings', () => {
    expect(savingsInItems({ subtotal: 15, tax: 0, discounts: 5, total: 15 })).toBe(true)
    expect(savingsInItems({ subtotal: 20, tax: 0, discounts: 5, total: 15 })).toBe(false)
    expect(savingsInItems({ subtotal: 22, tax: 0, discounts: 5, total: 15 })).toBe(false)
    expect(savingsInItems({ subtotal: 15, tax: 0, discounts: 0, total: 15 })).toBe(false)
    expect(savingsInItems({ subtotal: 15, tax: 0, discounts: 5, total: null })).toBe(false)
  })
})
