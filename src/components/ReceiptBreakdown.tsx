import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { catColor, catIcon, cn, fmt } from '../lib/utils'
import { groupByCategory, grossTotal, lineTotal } from '../lib/receiptBreakdown'
import { savingsInItems } from '../lib/receiptTotals'
import type { Category, LineItem } from '../types'

interface ReceiptBreakdownProps {
  items: LineItem[]
  tax: number
  discounts: number
  total: number | null
  categories: Category[]
}

/** Read-only view of a saved receipt: its items by category, collapsed to the category totals. */
export function ReceiptBreakdown({ items, tax, discounts, total, categories }: ReceiptBreakdownProps) {
  const groups = useMemo(() => groupByCategory(items), [items])
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())

  if (groups.length === 0) {
    return <p className="py-12 text-center text-sm text-gray-400">No items on this receipt.</p>
  }

  const allOpen  = groups.every(g => open.has(g.category))
  const subtotal = groups.reduce((sum, g) => sum + g.amount, 0)
  const itemDiscounts = items.reduce((sum, i) => sum + (i.discount ?? 0), 0)
  const showDiscounts = discounts > 0 && !savingsInItems({ subtotal, tax, discounts, total })

  function toggle(category: string) {
    setOpen(prev => {
      const next = new Set(prev)
      if (!next.delete(category)) next.add(category)
      return next
    })
  }

  return (
    <div className="px-3 sm:px-5 py-4">
      {/* The rows below carry the same information as text */}
      <div className="flex gap-0.5 h-3 rounded-full overflow-hidden" aria-hidden="true">
        {groups.filter(g => g.barPct > 0).map(g => (
          <div key={g.category} style={{ width: `${g.barPct}%`, background: catColor(g.category, categories) }} />
        ))}
      </div>

      <div className="flex items-center justify-between mt-3 text-xs text-gray-500">
        <span>
          {items.length} item{items.length !== 1 && 's'} in {groups.length} categor{groups.length !== 1 ? 'ies' : 'y'}
        </span>
        <button type="button" className="font-medium text-[#0284c7] hover:text-[#0369a1] py-1"
          onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map(g => g.category)))}>
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      <div className="mt-1">
        {groups.map(g => {
          const isOpen = open.has(g.category)
          return (
            <div key={g.category} className="border-b border-gray-100">
              <button type="button" aria-expanded={isOpen} onClick={() => toggle(g.category)}
                className="w-full flex items-center gap-2.5 py-3 text-left hover:bg-gray-50 transition-colors">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: catColor(g.category, categories) }} />
                <span className="text-base leading-none">{catIcon(g.category, categories)}</span>
                <span className="text-sm font-medium text-gray-900 truncate">{g.category}</span>
                <span className="text-xs text-gray-500 shrink-0">
                  {g.items.length}
                  <span className="sr-only sm:not-sr-only"> item{g.items.length !== 1 && 's'}</span>
                </span>
                <span className="flex-1" />
                <span className="text-xs text-gray-500 tabular-nums shrink-0">
                  {g.sharePct != null && `${g.sharePct}%`}
                </span>
                <span className="text-sm font-mono font-semibold tabular-nums text-gray-900 min-w-16 text-right shrink-0">
                  {fmt(g.amount)}
                </span>
                <ChevronDown className={cn(
                  'w-4 h-4 text-gray-400 shrink-0 transition-transform duration-200',
                  isOpen && 'rotate-180',
                )} />
              </button>

              {isOpen && (
                <ul className="pb-2.5 pl-[3.25rem] pr-[1.625rem]">
                  {g.items.map(item => (
                    <li key={item.id} className="flex justify-between gap-3 py-1.5 text-sm text-gray-600">
                      <span className="min-w-0 break-words">
                        {item.clean_name || item.raw_name}
                        {item.quantity !== 1 && (
                          <span className="text-xs text-gray-400 font-mono ml-1">×{item.quantity}</span>
                        )}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {!!item.discount && (
                          <s className="text-xs text-gray-400 mr-1.5"><span className="sr-only">was </span>{fmt(grossTotal(item))}</s>
                        )}
                        {fmt(lineTotal(item))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>

      <dl className="mt-3 pr-[1.625rem] space-y-1.5 text-sm text-gray-500">
        <div className="flex justify-between">
          <dt>Items{itemDiscounts > 0 && <span className="text-xs text-gray-400 ml-1.5">after {fmt(itemDiscounts)} in discounts</span>}</dt><dd className="font-mono tabular-nums">{fmt(subtotal)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Tax</dt><dd className="font-mono tabular-nums">{fmt(tax)}</dd>
        </div>
        {showDiscounts && (
          <div className="flex justify-between">
            <dt>Other savings</dt><dd className="font-mono tabular-nums">−{fmt(discounts)}</dd>
          </div>
        )}
        <div className="flex justify-between font-semibold text-gray-900">
          <dt>Total</dt><dd className="font-mono tabular-nums">{total == null ? '—' : fmt(total)}</dd>
        </div>
      </dl>
    </div>
  )
}
