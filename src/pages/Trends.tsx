import { useState, useEffect, useMemo, useRef } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, Loader2, X } from 'lucide-react'
import { useMonthlyTrends, useCategoryItems } from '../hooks/useTrends'
import { useCategoryList } from '../hooks/useCategories'
import { lineTotal } from '../lib/receiptBreakdown'
import { catColor, catIcon, cn, fmt, fmtShort } from '../lib/utils'
import { categoryStats } from '../lib/trendStats'
import type { CategoryStats } from '../lib/trendStats'
import type { Category, CategoryItemDetail, TrendsResponse } from '../types'

// ── Constants ──────────────────────────────────────────────────────────────

const BAR_WIDTH    = 50
const BAR_GAP      = 18
const COL_STRIDE   = BAR_WIDTH + BAR_GAP
const CHART_H      = 220
const PAD_L        = 52
const PAD_R        = 12
const PAD_T        = 12
const PAD_B        = 44
const GRID_LINES   = 4

// ── Helpers ────────────────────────────────────────────────────────────────

function niceMax(value: number): number {
  if (value <= 0) return 100
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)))
  const normalized = value / magnitude
  const steps = [1, 1.5, 2, 3, 4, 5, 6, 8, 10]
  const niceNorm = steps.find(s => s >= normalized) ?? 10
  return niceNorm * magnitude
}

function shortLabel(label: string): string {
  return label.split(' ')[0] ?? label
}

// ── Tooltip ────────────────────────────────────────────────────────────────

interface TooltipInfo {
  x: number     // viewport px
  y: number     // viewport px
  cat: string
  amount: number
  month: string
}

// ── Stacked bar SVG chart ──────────────────────────────────────────────────

interface BarChartProps {
  data:        Pick<TrendsResponse, 'months' | 'categories'>
  selectedIdx: number
  onSelect:    (idx: number) => void
  cats?:       Category[]
}

function StackedBarChart({ data, selectedIdx, onSelect, cats }: BarChartProps) {
  const { months, categories } = data
  const n = months.length

  const svgRef = useRef<SVGSVGElement>(null)
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null)

  const svgW = PAD_L + n * COL_STRIDE - BAR_GAP + PAD_R
  const svgH = CHART_H
  const barAreaH = svgH - PAD_T - PAD_B

  const dataMax  = Math.max(...months.map(m => m.total), 1)
  const yMax     = niceMax(dataMax * 1.05)
  const gridStep = yMax / (GRID_LINES - 1)

  const toY = (val: number) => PAD_T + barAreaH - (val / yMax) * barAreaH
  const yBaseline = toY(0)

  function handleSegmentEnter(
    e: React.MouseEvent | React.TouchEvent,
    cat: string,
    amount: number,
    month: string
  ) {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect) return
    let clientX: number, clientY: number
    if ('touches' in e) {
      clientX = e.touches[0]?.clientX ?? 0
      clientY = e.touches[0]?.clientY ?? 0
    } else {
      clientX = e.clientX
      clientY = e.clientY
    }
    setTooltip({
      x: clientX - rect.left,
      y: clientY - rect.top - 8,
      cat,
      amount,
      month,
    })
  }

  // Cap the rendered width so the chart doesn't blow up with few months.
  // Each column is ~68px in viewBox units; allow ~120px rendered per column with some padding.
  const maxPx = Math.max(280, n * 120 + 80)

  return (
    <div className="relative w-full" style={{ maxWidth: maxPx }}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${svgW} ${svgH}`}
        width="100%"
        preserveAspectRatio="xMinYMid meet"
        className="overflow-visible"
        aria-label="Monthly spending stacked bar chart"
        onMouseLeave={() => setTooltip(null)}
      >
        {Array.from({ length: GRID_LINES }, (_, i) => {
          const val = gridStep * i
          const y   = toY(val)
          return (
            <g key={i}>
              <line x1={PAD_L - 6} y1={y} x2={svgW - PAD_R} y2={y}
                stroke="#e5e7eb" strokeWidth={1} strokeDasharray={i === 0 ? 'none' : '3 3'} />
              <text x={PAD_L - 10} y={y} textAnchor="end" dominantBaseline="middle"
                fontSize={10} fill="#9ca3af" fontFamily="ui-monospace, 'JetBrains Mono', monospace">
                {fmtShort(val)}
              </text>
            </g>
          )
        })}

        {months.map((month, colIdx) => {
          const x          = PAD_L + colIdx * COL_STRIDE
          const isSelected = colIdx === selectedIdx

          let stackY = yBaseline
          const segments: { cat: string; y: number; h: number }[] = []

          for (const cat of categories) {
            const val = month.by_category[cat] ?? 0
            if (val <= 0) continue
            const segH = (val / yMax) * barAreaH
            stackY    -= segH
            segments.push({ cat, y: stackY, h: segH })
          }

          const barTop = stackY
          const barH   = yBaseline - barTop
          const clipId = `bar-clip-${colIdx}`

          return (
            <g key={colIdx} onClick={() => onSelect(colIdx)} style={{ cursor: 'pointer' }}
              role="button" aria-label={`${month.month_label}: ${fmt(month.total)}`}
              aria-pressed={isSelected}>

              {isSelected && (
                <rect x={x - 8} y={PAD_T} width={BAR_WIDTH + 16} height={barAreaH}
                  fill="#03a9f4" opacity={0.06} rx={6} />
              )}

              {/* Invisible hit area for whole column */}
              <rect x={x - 8} y={PAD_T} width={BAR_WIDTH + 16} height={barAreaH + PAD_B} fill="transparent" />

              {/* Clip path rounds the entire bar as one unit */}
              {segments.length > 0 && (
                <defs>
                  <clipPath id={clipId}>
                    <rect x={x} y={barTop} width={BAR_WIDTH} height={barH} rx={4} />
                  </clipPath>
                </defs>
              )}

              <g clipPath={segments.length > 0 ? `url(#${clipId})` : undefined}>
                {segments.map(({ cat, y, h }) => (
                  <rect
                    key={cat}
                    x={x} y={y} width={BAR_WIDTH} height={Math.max(h, 1)}
                    fill={catColor(cat, cats)}
                    onMouseEnter={e => handleSegmentEnter(e, cat, month.by_category[cat] ?? 0, month.month_label)}
                    onTouchStart={e => { e.stopPropagation(); handleSegmentEnter(e, cat, month.by_category[cat] ?? 0, month.month_label) }}
                    style={{ cursor: 'pointer' }}
                  />
                ))}
              </g>

              <text x={x + BAR_WIDTH / 2} y={yBaseline + 14} textAnchor="middle" fontSize={11}
                fontWeight={isSelected ? 700 : 400} fill={isSelected ? '#03a9f4' : '#6b7280'}
                fontFamily="ui-sans-serif, system-ui, sans-serif">
                {shortLabel(month.month_label)}
              </text>

              <text x={x + BAR_WIDTH / 2} y={yBaseline + 28} textAnchor="middle" fontSize={10}
                fill={isSelected ? '#03a9f4' : '#9ca3af'}
                fontFamily="ui-monospace, 'JetBrains Mono', monospace"
                fontWeight={isSelected ? 600 : 400}>
                {fmtShort(month.total)}
              </text>
            </g>
          )
        })}
      </svg>

      {/* Floating tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-10 flex items-center gap-2 bg-gray-900/90 text-white text-xs px-3 py-2 rounded-xl shadow-lg backdrop-blur-sm whitespace-nowrap"
          style={{
            left: tooltip.x,
            top:  tooltip.y,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: catColor(tooltip.cat, cats) }} />
          <span>{catIcon(tooltip.cat, cats)} {tooltip.cat}</span>
          <span className="font-mono font-semibold">{fmt(tooltip.amount)}</span>
        </div>
      )}
    </div>
  )
}

// ── Category stats (shared content) ───────────────────────────────────────

interface CategoryStatTilesProps {
  stats: CategoryStats
  monthCount: number
  lifetimeAvg: number | null
}

function CategoryStatTiles({ stats, monthCount, lifetimeAvg }: CategoryStatTilesProps) {
  const tiles: [string, number | null][] = [
    ['Prev month', stats.prevAmount],
    [`${monthCount}-month avg`, stats.average],
    ['Lifetime avg', lifetimeAvg],
  ]
  return (
    <dl className="grid grid-cols-3 gap-2 mb-2">
      {tiles.map(([label, value]) => (
        <div key={label} className="bg-gray-50 rounded-lg px-3 py-2">
          <dt className="text-[11px] text-gray-500 whitespace-nowrap">{label}</dt>
          <dd className="text-sm font-mono font-semibold tabular-nums text-gray-800">
            {value == null ? '—' : fmt(value)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

// ── Category items list (shared content) ──────────────────────────────────

interface CategoryItemsListProps {
  items: CategoryItemDetail[]
  isLoading: boolean
  category: string
  cats?: Category[]
}

function CategoryItemsList({ items, isLoading, category, cats }: CategoryItemsListProps) {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-4 gap-2 text-gray-400">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span className="text-xs">Loading items…</span>
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <p className="py-4 text-center text-xs text-gray-400">No items for this category.</p>
    )
  }

  const total = items.reduce((s, it) => s + lineTotal(it), 0)
  const hasStore = items.some(it => it.store_name)

  return (
    <div className="space-y-0.5">
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-2 py-1.5 px-2 rounded-lg text-sm">
          <span className="flex-1 min-w-0 text-gray-600 truncate">
            {it.clean_name || it.raw_name}
            {it.quantity > 1 && (
              <span className="text-xs text-gray-400 font-mono ml-1">×{it.quantity}</span>
            )}
          </span>
          <span className="font-mono tabular-nums text-gray-700 w-16 text-right shrink-0">
            {fmt(lineTotal(it))}
          </span>
          {hasStore && (
            <span className="text-xs text-gray-400 truncate w-20 text-right shrink-0 hidden sm:inline">
              {it.store_name ?? ''}
            </span>
          )}
        </div>
      ))}
      <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 text-xs text-gray-500">
        <span>{items.length} item{items.length !== 1 ? 's' : ''}</span>
        <span className="font-mono font-semibold tabular-nums" style={{ color: catColor(category, cats) }}>
          {fmt(total)}
        </span>
      </div>
    </div>
  )
}

// ── Mobile bottom sheet ───────────────────────────────────────────────────

interface CategoryItemsSheetProps {
  category: string
  monthLabel: string
  items: CategoryItemDetail[]
  isLoading: boolean
  cats?: Category[]
  stats: React.ReactNode
  onClose: () => void
}

function CategoryItemsSheet({ category, monthLabel, items, isLoading, cats, stats, onClose }: CategoryItemsSheetProps) {
  const backdropRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Only lock scroll on mobile — this component is rendered but hidden (sm:hidden)
    // on desktop, so the effect must not fire there.
    if (window.matchMedia('(min-width: 640px)').matches) return
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
      onClick={e => { if (e.target === backdropRef.current) onClose() }}
    >
      <div className="bg-white w-full max-w-lg rounded-t-2xl shadow-2xl animate-slide-up safe-bottom max-h-[70vh] flex flex-col">
        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-gray-300" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pb-3">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <span className="text-xl">{catIcon(category, cats)}</span>
            <span className="truncate">{category}</span>
            <span className="text-sm font-normal text-gray-400">{monthLabel}</span>
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="px-5 pb-5 overflow-y-auto">
          {stats}
          <CategoryItemsList items={items} isLoading={isLoading} category={category} cats={cats} />
        </div>
      </div>
    </div>
  )
}

// ── Month breakdown ────────────────────────────────────────────────────────

interface BreakdownProps {
  entries:          CategoryStats[]
  selIdx:           number
  cats?:            Category[]
  expandedCategory: string | null
  onToggleCategory: (cat: string) => void
  renderStats:      (stats: CategoryStats) => React.ReactNode
  categoryItems:    CategoryItemDetail[]
  categoryItemsLoading: boolean
}

function MonthBreakdown({ entries, selIdx, cats, expandedCategory, onToggleCategory, renderStats, categoryItems, categoryItemsLoading }: BreakdownProps) {
  return (
    <div key={selIdx} className="space-y-1">
      {entries.length === 0 && (
        <p className="py-6 text-center text-sm text-gray-400">No spending data for this month.</p>
      )}
      {entries.map((entry, i) => {
        const isZero     = entry.amount === 0
        const pct        = entry.vsAvgPct
        const isExpanded = expandedCategory === entry.category

        return (
          <div key={entry.category}
            style={{ opacity: 0, animation: `fadeUp 180ms ease-out ${i * 35}ms forwards` }}>

            <div
              className={[
                'flex items-center gap-3 py-2 px-1 rounded-xl cursor-pointer transition-colors',
                isExpanded ? 'bg-gray-50' : 'hover:bg-gray-50',
              ].join(' ')}
              onClick={() => onToggleCategory(entry.category)}
              role="button"
              aria-expanded={isExpanded}
            >

              <div className="flex items-center gap-2 w-36 shrink-0">
                <span className="text-base leading-none">{catIcon(entry.category, cats)}</span>
                <span className="text-sm text-gray-700 truncate">{entry.category}</span>
              </div>

              <div className="flex-1 min-w-0">
                <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                  {!isZero && (
                    <div className="h-full rounded-full transition-[width] duration-500 ease-out"
                      style={{ width: `${entry.sharePct}%`, background: catColor(entry.category, cats) }} />
                  )}
                </div>
              </div>

              <span className="text-sm font-mono tabular-nums text-gray-800 w-16 text-right shrink-0">
                {isZero ? '—' : fmt(entry.amount)}
              </span>

              <span className={cn(
                'text-xs font-mono tabular-nums w-14 text-right shrink-0',
                pct == null || pct === 0 ? 'text-gray-400' : pct < 0 ? 'text-emerald-500' : 'text-red-400',
              )}>
                {pct == null ? '—' : `${pct === 0 ? '→' : pct < 0 ? '↓' : '↑'} ${Math.abs(pct)}%`}
              </span>

              <ChevronDown className={cn(
                'w-4 h-4 text-gray-400 shrink-0 transition-transform duration-200',
                isExpanded && 'rotate-180',
              )} />
            </div>

            {/* Desktop inline expansion */}
            {isExpanded && (
              <div className="hidden sm:block ml-8 mr-1 mb-2 mt-1 pl-4 border-l-2 rounded-b-lg"
                style={{ borderColor: catColor(entry.category, cats) + '40' }}>
                {renderStats(entry)}
                <CategoryItemsList
                  items={categoryItems}
                  isLoading={categoryItemsLoading}
                  category={entry.category}
                  cats={cats}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Main Trends page ───────────────────────────────────────────────────────

export function Trends() {
  const { data, isLoading, isError } = useMonthlyTrends(6)
  const { data: cats } = useCategoryList()

  const [selectedIdx, setSelectedIdx] = useState(0)
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null)

  const months     = useMemo(() => data?.months ?? [], [data])

  // Sync selectedIdx to the latest month when data first loads
  const monthCount = months.length
  useEffect(() => {
    if (monthCount > 0) setSelectedIdx(monthCount - 1)
  }, [monthCount])
  const categories = data?.categories ?? []
  const safeIdx    = Math.min(selectedIdx, Math.max(0, months.length - 1))

  const selectedMonth = months[safeIdx] ?? null
  const canGoPrev     = safeIdx > 0
  const canGoNext     = safeIdx < months.length - 1

  const entries       = useMemo(() => categoryStats(months, safeIdx), [months, safeIdx])
  const expandedEntry = entries.find(e => e.category === expandedCategory) ?? null
  const hiddenCats    = (cats ?? []).filter(c => c.exclude_from_totals && !c.is_disabled)

  const renderStats = (stats: CategoryStats) => (
    <CategoryStatTiles
      stats={stats}
      monthCount={months.length}
      lifetimeAvg={data?.lifetime_avg[stats.category] ?? null}
    />
  )

  // Reset expanded category when month changes
  const prevSafeIdx = useRef(safeIdx)
  useEffect(() => {
    if (prevSafeIdx.current !== safeIdx) {
      setExpandedCategory(null)
      prevSafeIdx.current = safeIdx
    }
  }, [safeIdx])

  // Fetch items for the expanded category
  const { data: categoryItems = [], isLoading: categoryItemsLoading } = useCategoryItems(
    selectedMonth?.year ?? 0,
    selectedMonth?.month ?? 0,
    expandedCategory,
  )

  function handleToggleCategory(cat: string) {
    setExpandedCategory(prev => prev === cat ? null : cat)
  }

  if (isLoading) {
    return (
      <div className="max-w-3xl flex items-center justify-center py-32 gap-2 text-gray-400">
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="text-sm">Loading trends…</span>
      </div>
    )
  }

  if (isError || months.length === 0) {
    return (
      <div className="max-w-3xl">
        <div className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.06)] p-12 text-center">
          <p className="text-4xl mb-3">📊</p>
          <p className="text-sm font-semibold text-gray-700 mb-1">No trend data yet</p>
          <p className="text-xs text-gray-400">Scan a few receipts to see spending trends over time.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-3xl space-y-0">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.04)] overflow-hidden">

        {/* Section 1: Stacked bar chart */}
        <div className="px-5 pt-5 pb-3">
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-[11px] uppercase tracking-widest font-semibold text-gray-400 mb-0.5">
                Monthly Spending
              </p>
              <p className="text-sm font-semibold text-gray-800">Last {months.length} months</p>
            </div>
            {selectedMonth && (
              <div className="text-right">
                <p className="text-xs text-gray-400 mb-0.5">{selectedMonth.month_label}</p>
                <p className="text-xl font-mono font-semibold tabular-nums text-gray-900">
                  {fmt(selectedMonth.total)}
                </p>
              </div>
            )}
          </div>

          <div className="w-full">
            <StackedBarChart
              data={{ months, categories }}
              selectedIdx={safeIdx}
              onSelect={setSelectedIdx}
              cats={cats}
            />
          </div>

          {/* Hint text instead of legend */}
          <p className="mt-2 text-[11px] text-gray-400 text-center">
            Hover or tap a segment to see category · click a bar to select month
          </p>
        </div>

        <div className="border-t border-gray-100" />

        {/* Section 2: Month breakdown */}
        {selectedMonth && (
          <div className="px-5 py-4">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <button onClick={() => canGoPrev && setSelectedIdx(i => i - 1)} disabled={!canGoPrev}
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  aria-label="Previous month">
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div>
                  <p className="text-[11px] uppercase tracking-widest font-semibold text-gray-400 mb-0.5">
                    Breakdown
                  </p>
                  <p className="text-sm font-semibold text-gray-800">
                    {selectedMonth.month_label}
                    <span className="font-mono tabular-nums font-normal text-gray-500 ml-2">
                      · {fmt(selectedMonth.total)}
                    </span>
                  </p>
                </div>

                <button onClick={() => canGoNext && setSelectedIdx(i => i + 1)} disabled={!canGoNext}
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  aria-label="Next month">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="hidden sm:flex items-center gap-3 text-[11px] uppercase tracking-widest font-semibold text-gray-400 pr-1">
                <span className="w-16 text-right">Amount</span>
                <span className="w-14 text-right">vs avg</span>
                <span className="w-4" />
              </div>
            </div>

            <MonthBreakdown
              entries={entries} selIdx={safeIdx} cats={cats} renderStats={renderStats}
              expandedCategory={expandedCategory} onToggleCategory={handleToggleCategory}
              categoryItems={categoryItems} categoryItemsLoading={categoryItemsLoading}
            />

            {/* Hint */}
            <p className="mt-3 text-[11px] text-gray-400 text-center">
              Compared with the {months.length}-month average. Tap a category for details and items.
              {hiddenCats.length > 0 && (
                <span className="block mt-1">Not counted: {hiddenCats.map(c => c.name).join(', ')}</span>
              )}
            </p>
          </div>
        )}
      </div>

      {/* Mobile bottom sheet */}
      {expandedEntry && selectedMonth && (
        <div className="sm:hidden">
          <CategoryItemsSheet
            category={expandedEntry.category}
            stats={renderStats(expandedEntry)}
            monthLabel={selectedMonth.month_label}
            items={categoryItems}
            isLoading={categoryItemsLoading}
            cats={cats}
            onClose={() => setExpandedCategory(null)}
          />
        </div>
      )}
    </div>
  )
}
