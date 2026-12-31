export interface ReceiptAmounts {
  subtotal:  number
  tax:       number
  discounts: number
  total:     number
}

const cents = (n: number) => Math.round(n * 100)

/**
 * How far a receipt's total is from what its items add up to; 0 when it balances
 * (within 2 cents, like the backend's `_totals_match`).
 *
 * `subtotal` is net of the items' own discounts. Other savings may also have been
 * entered as an item (the "add adjustment" button), so either way balances.
 */
export function totalsGap({ subtotal, tax, discounts, total }: ReceiptAmounts): number {
  const gap = cents(total - (subtotal + tax - discounts))
  if (Math.abs(gap) <= 2 || Math.abs(cents(total - (subtotal + tax))) <= 2) return 0
  return gap / 100
}

/** Whether the receipt only adds up without its savings: they are already taken off the items. */
export function savingsInItems({ subtotal, tax, discounts, total }: Omit<ReceiptAmounts, 'total'> & { total: number | null }): boolean {
  return discounts > 0 && total != null
    && Math.abs(cents(total - (subtotal + tax))) <= 2
    && Math.abs(cents(total - (subtotal + tax - discounts))) > 2
}
