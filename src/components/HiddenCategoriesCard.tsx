import { AlertTriangle } from 'lucide-react'
import { cn } from '../lib/utils'
import { useCategoryList, useUpdateCategory } from '../hooks/useCategories'

/** Settings card choosing which categories are left out of totals and trends. Saves on toggle. */
export function HiddenCategoriesCard() {
  const { data: categories = [] } = useCategoryList()
  const updateMut = useUpdateCategory()

  return (
    <section
      aria-labelledby="hidden-categories-heading"
      className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.04)] overflow-hidden"
    >
      <div className="px-5 pt-5 pb-4 border-b border-gray-100">
        <p className="text-[11px] uppercase tracking-widest font-semibold text-gray-400 mb-0.5">Spending</p>
        <h2 id="hidden-categories-heading" className="text-base font-bold text-gray-900">Hidden categories</h2>
        <p className="text-xs text-gray-500 mt-1">
          Turn on a category to leave it out of monthly totals, averages and trends, so non-grocery
          purchases don't skew them. Its items still appear on receipts and sync to YNAB.
        </p>
      </div>

      <div className="px-5 py-2">
        {categories.filter(c => !c.is_disabled).map(cat => (
          <div key={cat.id} className="flex items-center justify-between gap-4 py-2">
            <span className="text-sm text-gray-800 flex items-center gap-2 min-w-0">
              <span className="text-base leading-none">{cat.icon}</span>
              <span className="truncate">{cat.name}</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={cat.exclude_from_totals}
              aria-label={`Hide ${cat.name} from totals`}
              disabled={updateMut.isPending}
              onClick={() => updateMut.mutate({ id: cat.id, exclude_from_totals: !cat.exclude_from_totals })}
              className={cn(
                'relative w-11 h-6 rounded-full transition-colors flex-shrink-0',
                cat.exclude_from_totals ? 'bg-[#03a9f4]' : 'bg-gray-300',
              )}
            >
              <span className={cn(
                'absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform',
                cat.exclude_from_totals && 'translate-x-5',
              )} />
            </button>
          </div>
        ))}
      </div>

      {updateMut.isError && (
        <p className="px-5 pb-4 text-sm text-red-500 flex items-center gap-1">
          <AlertTriangle className="w-4 h-4" /> Could not save the change
        </p>
      )}
    </section>
  )
}
