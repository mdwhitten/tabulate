import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown } from 'lucide-react'
import { cn } from '../lib/utils'
import { useCategoryList, useUpdateCategory } from '../hooks/useCategories'

/** Settings card choosing which categories are left out of totals and trends. Saves on each tick. */
export function HiddenCategoriesCard() {
  const { data: categories = [] } = useCategoryList()
  const updateMut = useUpdateCategory()
  const [open, setOpen] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: MouseEvent) {
      if (!pickerRef.current?.contains(e.target as Node)) setOpen(false)
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus() }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const available = categories.filter(c => !c.is_disabled)
  const hidden = available.filter(c => c.exclude_from_totals)

  return (
    <section
      aria-labelledby="hidden-categories-heading"
      className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.04)] px-5 py-5"
    >
      <p className="text-[11px] uppercase tracking-widest font-semibold text-gray-400 mb-0.5">Spending</p>
      <h2 id="hidden-categories-heading" className="text-base font-bold text-gray-900">Hidden categories</h2>
      <p className="text-xs text-gray-500 mt-1">
        Left out of monthly totals, averages and trends, so non-grocery purchases don't skew them.
        Their items still appear on receipts and sync to YNAB.
      </p>

      <div ref={pickerRef} className="relative mt-4">
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls="hidden-categories-list"
          onClick={() => setOpen(o => !o)}
          className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-left bg-white border border-gray-200 rounded-lg hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-300 transition-colors"
        >
          <span className={cn('flex-1 truncate', hidden.length > 0 ? 'text-gray-900' : 'text-gray-500')}>
            {hidden.length > 0 ? hidden.map(c => `${c.icon} ${c.name}`).join(', ') : 'None hidden'}
          </span>
          <ChevronDown className={cn('w-4 h-4 text-gray-400 shrink-0 transition-transform', open && 'rotate-180')} />
        </button>

        {open && (
          <div
            id="hidden-categories-list"
            role="group"
            aria-labelledby="hidden-categories-heading"
            className="absolute z-20 top-full mt-1 w-full max-h-72 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-lg py-1"
          >
            {available.map(cat => {
              const saving = updateMut.isPending && updateMut.variables.id === cat.id
              return (
                <label key={cat.id} className="flex items-center gap-2.5 px-3 py-2 text-sm text-gray-800 cursor-pointer hover:bg-gray-50">
                  <input
                    type="checkbox"
                    checked={saving ? updateMut.variables.exclude_from_totals ?? false : cat.exclude_from_totals}
                    onChange={e => updateMut.mutate({ id: cat.id, exclude_from_totals: e.target.checked })}
                    className="w-4 h-4 accent-[#03a9f4] shrink-0"
                  />
                  <span className="text-base leading-none" aria-hidden="true">{cat.icon}</span>
                  <span className="truncate">{cat.name}</span>
                </label>
              )
            })}
          </div>
        )}
      </div>

      {updateMut.isError && (
        <p className="mt-3 text-sm text-red-500 flex items-center gap-1">
          <AlertTriangle className="w-4 h-4" /> Could not save the change
        </p>
      )}
    </section>
  )
}
