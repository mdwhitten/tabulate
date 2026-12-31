import { fmt } from '../lib/utils'
import { savingsInItems } from '../lib/receiptTotals'
import { MoneyInput } from './MoneyInput'

interface ReceiptTotalsProps {
  /** Items net of their own discounts */
  subtotal: number
  itemDiscounts: number
  tax: number
  discounts: number
  total: number | null
  onTaxChange: (value: number) => void
  onDiscountsChange: (value: number) => void
}

/** How a receipt being edited adds up, with the amounts that aren't items editable. */
export function ReceiptTotals({ subtotal, itemDiscounts, tax, discounts, total, onTaxChange, onDiscountsChange }: ReceiptTotalsProps) {
  const inItems = savingsInItems({ subtotal, tax, discounts, total })

  return (
    <dl className="px-3 sm:px-4 py-3 border-t-2 border-gray-200 space-y-2 text-sm text-gray-600">
      <div className="flex items-center justify-between gap-3">
        <dt>
          Items
          {itemDiscounts > 0 && <span className="text-xs text-gray-400 ml-1.5">after {fmt(itemDiscounts)} in discounts</span>}
        </dt>
        <dd className="font-mono tabular-nums text-gray-900">{fmt(subtotal)}</dd>
      </div>
      <div className="flex items-center justify-between gap-3">
        <dt>Tax</dt>
        <dd><MoneyInput label="Tax" value={tax} onChange={onTaxChange} /></dd>
      </div>
      <div className="flex items-center justify-between gap-3">
        <dt>
          Other savings
          <span className="block text-xs text-gray-400">
            {inItems ? 'Already taken off the items, so not counted again' : 'Off the whole receipt, not one item'}
          </span>
        </dt>
        <dd><MoneyInput label="Other savings" value={discounts} onChange={onDiscountsChange} negative /></dd>
      </div>
      <div className="flex items-center justify-between gap-3 font-semibold text-gray-900">
        <dt>Total</dt>
        <dd className="font-mono tabular-nums">{total == null ? '—' : fmt(total)}</dd>
      </div>
    </dl>
  )
}
