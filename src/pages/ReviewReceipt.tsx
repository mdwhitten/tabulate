import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { AlertTriangle, CalendarDays, Store, RotateCcw, Save, Trash2, CheckCircle, Pencil, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import type { Receipt, Category, SaveReceiptBody, NewLineItemBody } from '../types'
import { Badge } from '../components/Badge'
import { VerifyBar } from '../components/VerifyBar'
import { LineItemsTable } from '../components/LineItemsTable'
import type { LocalItem } from '../components/LineItemsTable'
import { nextTempId } from '../components/LineItemsTable'
import { ReceiptBreakdown } from '../components/ReceiptBreakdown'
import { ReceiptTotals } from '../components/ReceiptTotals'
import { ReceiptPreview } from '../components/ReceiptPreview'
import { CropModal } from '../components/CropModal'
import { replaceReceiptImage } from '../api/receipts'
import { useRecategorize } from '../hooks/useReceipts'
import { useYnabStatus, useSyncReceiptToYnab } from '../hooks/useYnab'
import { fmt } from '../lib/utils'
import { lineTotal } from '../lib/receiptBreakdown'
import { savingsInItems, totalsGap } from '../lib/receiptTotals'
import { initialState, reviewReducer, isDirty as computeIsDirty } from './reviewReducer'

// ── YNAB sync status pill ──────────────────────────────────────────────────────

function YnabSyncStatus({ status, reason, error }: { status: string | null; reason?: string; error?: boolean }) {
  if (error) {
    return <span className="text-xs text-red-500 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Sync failed</span>
  }
  switch (status) {
    case 'syncing':
      return <span className="text-xs text-gray-500 flex items-center gap-1"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Syncing…</span>
    case 'synced':
      return <span className="text-xs text-green-600 flex items-center gap-1"><CheckCircle className="w-3.5 h-3.5" /> Synced</span>
    case 'failed':
      return <span className="text-xs text-red-500 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Failed</span>
    case 'skipped':
      return <span className="text-xs text-gray-500">{reason || 'Skipped'}</span>
    default:
      return <span className="text-xs text-gray-400">Not synced yet</span>
  }
}

// ── Component ──────────────────────────────────────────────────────────────────

interface ReviewReceiptProps {
  receipt: Receipt
  isFreshUpload?: boolean
  categorizationFailed?: boolean
  categories: Category[]
  onSave?: (body: SaveReceiptBody) => Promise<void>
  onRescan?: () => void
  onDelete?: () => void
}

export function ReviewReceipt({
  receipt,
  isFreshUpload = false,
  categorizationFailed: initialCategorizationFailed = false,
  categories,
  onSave,
  onRescan,
  onDelete,
}: ReviewReceiptProps) {
  const isVerified = receipt.status === 'verified'
  const [isEditing, setIsEditing] = useState(false)
  const isLocked = isVerified && !isEditing

  const { data: ynabStatus } = useYnabStatus()
  const syncMut = useSyncReceiptToYnab()
  const ynabEnabled = ynabStatus?.enabled ?? false

  // Quick filter: show only items still auto-categorized by the AI (learned /
  // manual / just-corrected items are assumed correct and hidden). It is a review
  // aid, so a saved receipt only offers it while being edited.
  const [aiOnlyFilter, setAiOnlyFilter] = useState(false)
  const showAiOnly = aiOnlyFilter && !isLocked

  const [state, dispatch] = useReducer(reviewReducer, receipt, initialState)

  // Locally-added items (not yet in DB, queued for save)
  const [localItems, setLocalItems] = useState<LocalItem[]>([])

  const [saving, setSaving]             = useState(false)
  const [receiptDate, setReceiptDate]   = useState(receipt.receipt_date ?? '')
  const [storeName, setStoreName]       = useState(receipt.store_name ?? '')
  const [cropOpen, setCropOpen]         = useState(false)
  const [imgCacheBust, setImgCacheBust] = useState(0)
  const [dateError, setDateError]       = useState(false)
  const [catFailed, setCatFailed]       = useState(initialCategorizationFailed)
  const recategorize = useRecategorize(receipt.id)
  const dateInputRef = useRef<HTMLInputElement>(null)

  // Reset local state when the receipt prop changes (e.g. after draft save refetch)
  const prevReceiptRef = useRef(receipt)
  useEffect(() => {
    if (prevReceiptRef.current !== receipt) {
      prevReceiptRef.current = receipt
      dispatch({ type: 'RESET', receipt })
      setLocalItems([])
      setIsEditing(false)
      if (receipt.status === 'verified') setAiOnlyFilter(false)
      setStoreName(receipt.store_name ?? '')
      setReceiptDate(receipt.receipt_date ?? '')
      setCatFailed(false)  // clear banner on receipt change / refetch
    }
  }, [receipt])

  // ── Dirty tracking ──────────────────────────────────────────────────────

  const isDirty = useMemo(
    () => computeIsDirty(state, localItems, storeName, receiptDate, receipt),
    [state, localItems, storeName, receiptDate, receipt],
  )

  // AI-only item filter (item 4). Learned/manual/local items are hidden when on.
  const aiCount = state.items.filter(i => i.category_source === 'ai').length
  const visibleItems = showAiOnly ? state.items.filter(i => i.category_source === 'ai') : state.items
  const visibleLocalItems = showAiOnly ? [] : localItems
  // Once nothing is auto-categorized (all reviewed), drop back to the full list.
  useEffect(() => {
    if (aiCount === 0 && showAiOnly) setAiOnlyFilter(false)
  }, [aiCount, showAiOnly])

  // Warn on browser refresh / close when there are unsaved edits
  useEffect(() => {
    if (!isDirty) return
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [isDirty])

  // Expose dirty + editable + verified + locked state so App.tsx can guard navigation / show Save
  useEffect(() => {
    const w = window as any
    w.__tabulate_isDirty = isDirty
    w.__tabulate_isEditable = !isLocked
    w.__tabulate_isVerified = isVerified
    w.__tabulate_isLocked = isLocked
    return () => {
      w.__tabulate_isDirty = false
      w.__tabulate_isEditable = false
      w.__tabulate_isVerified = false
      w.__tabulate_isLocked = false
    }
  }, [isDirty, isVerified, isLocked])

  // Listen for edit toggle from topbar
  useEffect(() => {
    const onEdit = () => { setIsEditing(true) }
    window.addEventListener('tabulate:edit-receipt', onEdit)
    return () => window.removeEventListener('tabulate:edit-receipt', onEdit)
  }, [])

  // Expose save/approve/rescan/delete to topbar via CustomEvents
  const handleSaveRef = useRef<((approve: boolean) => Promise<void>) | null>(null)
  const onRescanRef = useRef(onRescan)
  const onDeleteRef = useRef(onDelete)
  useEffect(() => { onRescanRef.current = onRescan }, [onRescan])
  useEffect(() => { onDeleteRef.current = onDelete }, [onDelete])
  useEffect(() => {
    const onSaveEvent    = () => { handleSaveRef.current?.(false).catch(console.error) }
    const onApproveEvent = () => { handleSaveRef.current?.(true).catch(console.error) }
    const onRescanEvent  = () => { onRescanRef.current?.() }
    const onDeleteEvent  = () => { onDeleteRef.current?.() }
    window.addEventListener('tabulate:save-receipt', onSaveEvent)
    window.addEventListener('tabulate:approve-receipt', onApproveEvent)
    window.addEventListener('tabulate:rescan-receipt', onRescanEvent)
    window.addEventListener('tabulate:delete-receipt', onDeleteEvent)
    return () => {
      window.removeEventListener('tabulate:save-receipt', onSaveEvent)
      window.removeEventListener('tabulate:approve-receipt', onApproveEvent)
      window.removeEventListener('tabulate:rescan-receipt', onRescanEvent)
      window.removeEventListener('tabulate:delete-receipt', onDeleteEvent)
    }
  }, [])

  // ── Derived verification ─────────────────────────────────────────────────

  const subtotal = useMemo(
    () => state.items.reduce((s, i) => s + lineTotal(i), 0)
        + localItems.reduce((s, i) => s + i.price, 0),
    [state.items, localItems]
  )
  const itemDiscounts = state.items.reduce((s, i) => s + (i.discount ?? 0), 0)

  const { tax, discounts } = state
  const total = state.manualTotal ?? receipt.total
  const gap   = total != null ? totalsGap({ subtotal, tax, discounts, total }) : null

  const { verifyStatus, verifyTitle, verifyDetail } = useMemo(() => {
    // Approved as it is, whether or not it adds up; while editing, show the actual sum
    if (isLocked && receipt.total_verified) {
      return {
        verifyStatus: 'balanced' as const,
        verifyTitle:  'Total Balanced',
        verifyDetail: receipt.verification_message || `Total: ${fmt(receipt.total ?? 0)}`,
      }
    }
    const savings = savingsInItems({ subtotal, tax, discounts, total }) ? 0 : discounts
    const sum = `Items ${fmt(subtotal)} + tax ${fmt(tax)}${savings ? ` − savings ${fmt(savings)}` : ''}`
    if (total != null && gap === 0) {
      return {
        verifyStatus: 'balanced' as const,
        verifyTitle:  'Total Balanced',
        verifyDetail: `${sum} = ${fmt(total)}`,
      }
    }
    if (total != null) {
      return {
        verifyStatus: 'warn' as const,
        verifyTitle:  'Total Mismatch',
        verifyDetail: `${sum} = ${fmt(subtotal + tax - discounts)}  (receipt: ${fmt(total)})`,
      }
    }
    return {
      verifyStatus: 'fail' as const,
      verifyTitle:  'Total Not Found',
      verifyDetail: receipt.verification_message ?? 'Could not read receipt total.',
    }
  }, [subtotal, tax, discounts, total, gap, isLocked, receipt])

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleCategoryChange = useCallback((itemId: number, category: string) => {
    dispatch({ type: 'SET_CATEGORY', itemId, category })
  }, [])

  const handlePriceChange = useCallback((itemId: number, unitPrice: number) => {
    dispatch({ type: 'SET_PRICE', itemId, unitPrice })
  }, [])

  const handleDiscountChange = useCallback((itemId: number, discount: number) => {
    dispatch({ type: 'SET_DISCOUNT', itemId, discount })
  }, [])

  const handleNameChange = useCallback((itemId: number, name: string) => {
    dispatch({ type: 'SET_NAME', itemId, name })
  }, [])

  const handleDeleteItem = useCallback((itemId: number) => {
    dispatch({ type: 'DELETE_ITEM', itemId })
  }, [])

  const handleAddItem = useCallback((item: NewLineItemBody) => {
    setLocalItems(prev => [...prev, { _tempId: nextTempId(), ...item }])
  }, [])

  const handleLocalItemChange = useCallback((tempId: number, patch: Partial<LocalItem>) => {
    setLocalItems(prev => prev.map(it => it._tempId === tempId ? { ...it, ...patch } : it))
  }, [])

  const handleDeleteLocal = useCallback((tempId: number) => {
    setLocalItems(prev => prev.filter(it => it._tempId !== tempId))
  }, [])

  const handleSave = useCallback(async (approve: boolean) => {
    if (!onSave) return
    // Require a date before saving
    if (!receiptDate) {
      setDateError(true)
      dateInputRef.current?.focus()
      return
    }
    setSaving(true)
    try {
      await onSave({
        corrections: Object.fromEntries(
          Object.entries(state.categoryCorrections).map(([k, v]) => [k, v])
        ),
        price_corrections: Object.fromEntries(
          Object.entries(state.priceCorrections).map(([k, v]) => [k, v])
        ),
        discount_corrections: Object.fromEntries(
          Object.entries(state.discountCorrections).map(([k, v]) => [k, v])
        ),
        name_corrections: Object.fromEntries(
          Object.entries(state.nameCorrections).map(([k, v]) => [k, v])
        ),
        manual_total:    state.manualTotal ?? null,
        tax:             state.tax !== (receipt.tax ?? 0) ? state.tax : null,
        discounts:       state.discounts !== (receipt.discounts ?? 0) ? state.discounts : null,
        receipt_date:    receiptDate || null,
        store_name:      storeName   || null,
        new_items:       localItems.map(({ name, price, category }) => ({ name, price, category })),
        deleted_item_ids: Array.from(state.deletedItemIds),
        approve,
      })
    } finally {
      setSaving(false)
    }
  }, [onSave, state, receipt, receiptDate, storeName, localItems])

  useEffect(() => { handleSaveRef.current = handleSave }, [handleSave])

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gray-100">
      {/* Categorization failure banner */}
      {catFailed && (
        <div className="flex items-center gap-3 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl mb-2">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
          <p className="flex-1 text-sm text-amber-800">
            AI categorization failed — items defaulted to "Other".
          </p>
          <button
            onClick={async () => {
              const result = await recategorize.mutateAsync()
              if (!result.categorization_failed) setCatFailed(false)
            }}
            disabled={recategorize.isPending}
            className="px-3 py-1.5 text-xs font-semibold text-amber-700 bg-white border border-amber-300 rounded-lg hover:bg-amber-50 disabled:opacity-50 transition-colors"
          >
            {recategorize.isPending ? 'Retrying…' : 'Retry'}
          </button>
          <button
            onClick={() => setCatFailed(false)}
            className="px-3 py-1.5 text-xs font-medium text-amber-600 hover:text-amber-800 transition-colors"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Verify bar — a saved receipt only needs it when something is off */}
      {!(isLocked && verifyStatus === 'balanced') && <VerifyBar
        status={verifyStatus}
        title={verifyTitle}
        detail={verifyDetail}
        onTotalChange={isLocked ? undefined : t => dispatch({ type: 'SET_MANUAL_TOTAL', total: t })}
        total={total}
        difference={gap ?? undefined}
        onAddDifference={!isLocked && verifyStatus === 'warn'
          ? (diff) => {
              const rounded = Math.round(diff * 100) / 100
              if (Math.abs(rounded) >= 0.01) {
                handleAddItem({ name: 'Adjustment', price: rounded, category: 'Other' })
              }
            }
          : undefined
        }
      />}

      {/* Main layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-3 mt-2">

        {/* Left: Line items */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 flex flex-col overflow-hidden">

          {/* Card header */}
          <div className="flex items-start justify-between px-3 sm:px-5 py-3 sm:py-4 border-b border-gray-100">
            <div className="flex-1 min-w-0 mr-3">
              <p className="text-[11px] uppercase tracking-widest text-gray-400 font-medium mb-0.5">
                Line Items
              </p>
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-gray-400 shrink-0" />
                {isLocked ? (
                  <h2 className="text-lg font-semibold text-gray-900 leading-tight truncate">
                    {storeName || 'Unknown Store'}
                  </h2>
                ) : (
                  <div className="relative flex-1 min-w-0 group/store">
                    <input
                      type="text"
                      value={storeName}
                      onChange={e => setStoreName(e.target.value)}
                      placeholder="Store name"
                      title="Click to edit store name"
                      className="block text-lg font-semibold text-gray-900 leading-tight w-full truncate cursor-text
                                 bg-transparent rounded-md pl-2 pr-7 py-1 -ml-2 border border-transparent transition-colors
                                 hover:border-gray-200 hover:bg-gray-50
                                 focus:bg-white focus:border-[#03a9f4] focus:ring-2 focus:ring-[#03a9f4]/20 outline-none"
                    />
                    <Pencil className="w-3.5 h-3.5 text-gray-400 absolute right-2 inset-y-0 my-auto pointer-events-none opacity-0 group-hover/store:opacity-100 transition-opacity" />
                  </div>
                )}
              </div>
            </div>
            <Badge variant={
              isVerified ? 'verified'
              : verifyStatus === 'balanced' ? 'pending'
              : 'review'
            } />
          </div>

          {/* Date row */}
          <div className={`flex items-center gap-2 px-3 sm:px-5 py-2 border-b ${dateError && !receiptDate ? 'bg-red-50 border-b-red-200' : 'bg-gray-50 border-b-gray-100'}`}>
            <CalendarDays className={`w-3.5 h-3.5 shrink-0 ${dateError && !receiptDate ? 'text-red-400' : 'text-gray-400'}`} />
            <label className={`text-xs font-mono whitespace-nowrap ${dateError && !receiptDate ? 'text-red-500' : 'text-gray-500'}`}>
              Receipt date{!isLocked && <span className="text-red-400">*</span>}:
            </label>
            <div className="relative flex-1 min-w-0">
              <input
                ref={dateInputRef}
                type="date"
                value={receiptDate}
                onChange={e => { setReceiptDate(e.target.value); if (e.target.value) setDateError(false) }}
                disabled={isLocked}
                className={[
                  'text-sm font-mono outline-none w-full',
                  isLocked
                    ? 'bg-transparent border-none cursor-default text-gray-700'
                    : [
                        'bg-white border rounded-lg px-2 py-1.5 cursor-pointer',
                        dateError && !receiptDate
                          ? 'text-red-500 border-red-300'
                          : receiptDate
                            ? 'text-gray-700 border-gray-200 hover:border-gray-400'
                            : 'text-gray-400 border-dashed border-gray-300 hover:border-gray-400',
                      ].join(' '),
                ].join(' ')}
              />
              {!receiptDate && !isLocked && (
                <span
                  className={`absolute left-2.5 top-1/2 -translate-y-1/2 text-xs pointer-events-none ${dateError ? 'text-red-400' : 'text-gray-400'}`}
                >
                  Tap to add date
                </span>
              )}
            </div>
            {dateError && !receiptDate && (
              <span className="text-xs text-red-500 whitespace-nowrap">Required</span>
            )}
          </div>

          {/* YNAB sync row — only when integration is enabled and receipt is verified */}
          {ynabEnabled && isVerified && (
            <div className="flex items-center gap-2 px-3 sm:px-5 py-2 border-b border-b-gray-100 bg-gray-50">
              <span className="text-xs font-mono text-gray-500 whitespace-nowrap">YNAB:</span>
              {isDirty ? (
                <span className="text-xs text-amber-600">Unsaved changes — save to sync</span>
              ) : (
                <YnabSyncStatus
                  status={syncMut.isPending ? 'syncing' : (syncMut.data?.status ?? receipt.ynab_sync_status ?? null)}
                  reason={syncMut.data?.reason}
                  error={syncMut.isError}
                />
              )}
              <div className="flex-1" />
              <button
                type="button"
                onClick={() => syncMut.mutate(receipt.id)}
                disabled={syncMut.isPending || isDirty}
                title={isDirty
                  ? 'Save your changes first — sync pushes the saved receipt to YNAB'
                  : 'Push this receipt to YNAB (updates the existing transaction if already synced)'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {syncMut.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                {receipt.ynab_transaction_id ? 'Re-sync' : 'Sync to YNAB'}
              </button>
            </div>
          )}

          {/* Item filter toolbar — only while editable, with something auto-categorized to review */}
          {!isLocked && (aiCount > 0 || showAiOnly) && (
            <div className="flex items-center gap-2 px-3 sm:px-5 py-2 border-b border-gray-100 bg-white">
              <button
                type="button"
                onClick={() => setAiOnlyFilter(v => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                  showAiOnly
                    ? 'bg-[#03a9f4]/10 text-[#0284c7] border-[#03a9f4]/40'
                    : 'text-gray-500 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Auto-categorized only
              </button>
              <span className="text-xs text-gray-400">
                {showAiOnly ? `${visibleItems.length} shown` : `${aiCount} to review`}
              </span>
            </div>
          )}

          {/* Items: by category once saved, as an editable table otherwise */}
          <div className="flex-1 overflow-auto">
            {isLocked ? (
              <ReceiptBreakdown key={receipt.id} items={state.items} tax={tax} discounts={discounts} total={total} categories={categories} />
            ) : showAiOnly && visibleItems.length === 0 ? (
              <div className="py-12 text-center text-sm text-gray-400">
                Nothing left to review — all items are categorized.
              </div>
            ) : (
            <LineItemsTable
              items={visibleItems}
              localItems={visibleLocalItems}
              categories={categories}
              locked={isLocked}
              onCategoryChange={handleCategoryChange}
              onPriceChange={handlePriceChange}
              onDiscountChange={handleDiscountChange}
              onNameChange={handleNameChange}
              onDeleteItem={handleDeleteItem}
              onAddItem={handleAddItem}
              onLocalItemChange={handleLocalItemChange}
              onDeleteLocal={handleDeleteLocal}
            />
            )}
            {!isLocked && (
              <ReceiptTotals
                subtotal={subtotal}
                itemDiscounts={itemDiscounts}
                tax={tax}
                discounts={discounts}
                total={total}
                onTaxChange={v => dispatch({ type: 'SET_TAX', tax: v })}
                onDiscountsChange={v => dispatch({ type: 'SET_DISCOUNTS', discounts: v })}
              />
            )}
          </div>

          {/* Footer */}
          <div className={`flex items-center justify-between gap-2 px-3 sm:px-5 py-3 border-t border-gray-100 bg-gray-50 ${isLocked ? 'hidden sm:flex' : ''}`}>
            {/* Secondary actions — desktop only (mobile uses topbar overflow) */}
            <div className="hidden sm:flex gap-2">
              {!isVerified && isFreshUpload && (
                <button onClick={onRescan}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors">
                  <RotateCcw className="w-3.5 h-3.5" />
                  Rescan
                </button>
              )}
              {!isVerified && onDelete && (
                <button onClick={onDelete}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-red-500 bg-white border border-red-100 rounded-lg hover:bg-red-50 transition-colors">
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
            {/* Primary actions */}
            {isLocked ? (
              <button
                onClick={() => setIsEditing(true)}
                className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit
              </button>
            ) : isEditing ? (
              <div className="flex gap-2 flex-1 sm:flex-none sm:justify-end">
                <button onClick={() => handleSave(false)} disabled={!isDirty || saving}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                  <Save className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            ) : (
              <div className="flex gap-2 flex-1 sm:flex-none sm:justify-end">
                <button onClick={() => handleSave(false)} disabled={!isDirty || saving}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                  <Save className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button onClick={() => handleSave(true)} disabled={saving}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 text-sm font-semibold text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors shadow-sm">
                  <CheckCircle className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  Approve
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Preview */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 flex flex-col overflow-hidden min-h-80">
          <ReceiptPreview
            ocrText={receipt.ocr_raw}
            receiptId={receipt.id}
            thumbnailPath={receipt.thumbnail_path}
            imgCacheBust={imgCacheBust}
            onEditCrop={receipt.thumbnail_path ? () => setCropOpen(true) : undefined}
          />
        </div>
      </div>

      {/* Re-crop modal — re-crops from the pristine original and replaces the image */}
      {cropOpen && (
        <CropModal
          receiptId={receipt.id}
          onConfirmImage={async blob => {
            setCropOpen(false)
            try {
              await replaceReceiptImage(receipt.id, blob)
              setImgCacheBust(n => n + 1)
            } catch (e) {
              console.error('Re-crop failed', e)
            }
          }}
          onCancel={() => setCropOpen(false)}
        />
      )}
    </div>
  )
}
