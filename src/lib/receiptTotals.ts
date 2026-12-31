export interface ReceiptAmounts {
  subtotal:  number
  tax:       number
  discounts: number
  total:     number
}

/**
 * How far a receipt's total is from what its items add up to; 0 when it balances
 * (within 2 cents, like the backend's `_totals_match`).
 *
 * Discounts read from a receipt are kept apart from its items, but may also have
 * been entered as an item (the "add adjustment" button), so either way balances.
 */
export function totalsGap({ subtotal, tax, discounts, total }: ReceiptAmounts): number {
  const cents = (n: number) => Math.round(n * 100)
  const gap = cents(total - (subtotal + tax - discounts))
  if (Math.abs(gap) <= 2 || Math.abs(cents(total - (subtotal + tax))) <= 2) return 0
  return gap / 100
}
