import type { Receipt } from '../types'
import type { LocalItem } from '../components/LineItemsTable'

// ── State ─────────────────────────────────────────────────────────────────────

export interface ReviewState {
  items:               Receipt['items']
  categoryCorrections: Record<number, string>
  priceCorrections:    Record<number, number>
  discountCorrections: Record<number, number>
  nameCorrections:     Record<number, string>
  deletedItemIds:      Set<number>
  manualTotal:         number | null
  tax:                 number
  /** Savings not tied to an item */
  discounts:           number
}

export type ReviewAction =
  | { type: 'SET_CATEGORY';    itemId: number; category: string }
  | { type: 'SET_PRICE';       itemId: number; unitPrice: number }
  | { type: 'SET_DISCOUNT';    itemId: number; discount: number }
  | { type: 'SET_TAX';         tax: number }
  | { type: 'SET_DISCOUNTS';   discounts: number }
  | { type: 'SET_NAME';        itemId: number; name: string }
  | { type: 'DELETE_ITEM';     itemId: number }
  | { type: 'SET_MANUAL_TOTAL'; total: number | null }
  | { type: 'RESET';           receipt: Receipt }

export function reviewReducer(state: ReviewState, action: ReviewAction): ReviewState {
  switch (action.type) {
    case 'SET_CATEGORY':
      return {
        ...state,
        categoryCorrections: { ...state.categoryCorrections, [action.itemId]: action.category },
        items: state.items.map(it =>
          it.id === action.itemId ? { ...it, category: action.category, category_source: 'manual' as const } : it
        ),
      }
    case 'SET_PRICE':
      return {
        ...state,
        priceCorrections: { ...state.priceCorrections, [action.itemId]: action.unitPrice },
        items: state.items.map(it =>
          it.id === action.itemId ? { ...it, price: action.unitPrice } : it
        ),
      }
    case 'SET_DISCOUNT':
      return {
        ...state,
        discountCorrections: { ...state.discountCorrections, [action.itemId]: action.discount },
        items: state.items.map(it =>
          it.id === action.itemId ? { ...it, discount: action.discount } : it
        ),
      }
    case 'SET_TAX':
      return { ...state, tax: action.tax }
    case 'SET_DISCOUNTS':
      return { ...state, discounts: action.discounts }
    case 'SET_NAME':
      return {
        ...state,
        nameCorrections: { ...state.nameCorrections, [action.itemId]: action.name },
        items: state.items.map(it =>
          it.id === action.itemId
            ? { ...it, clean_name: action.name }
            : it
        ),
      }
    case 'DELETE_ITEM': {
      const newDeleted = new Set(state.deletedItemIds)
      newDeleted.add(action.itemId)
      return {
        ...state,
        deletedItemIds: newDeleted,
        items: state.items.filter(it => it.id !== action.itemId),
      }
    }
    case 'SET_MANUAL_TOTAL':
      return { ...state, manualTotal: action.total }
    case 'RESET':
      return initialState(action.receipt)
    default:
      return state
  }
}

export function initialState(receipt: Receipt): ReviewState {
  return {
    items:               receipt.items,
    categoryCorrections: {},
    priceCorrections:    {},
    discountCorrections: {},
    nameCorrections:     {},
    deletedItemIds:      new Set<number>(),
    manualTotal:         receipt.total ?? null,
    tax:                 receipt.tax ?? 0,
    discounts:           receipt.discounts ?? 0,
  }
}

/** Whether anything that decides if the receipt adds up was changed. */
function amountsChanged(state: ReviewState, localItems: LocalItem[], receipt: Receipt): boolean {
  return (
    Object.keys(state.priceCorrections).length > 0 ||
    Object.keys(state.discountCorrections).length > 0 ||
    state.deletedItemIds.size > 0 ||
    localItems.length > 0 ||
    state.manualTotal !== (receipt.total ?? null) ||
    state.tax !== (receipt.tax ?? 0) ||
    state.discounts !== (receipt.discounts ?? 0)
  )
}

// ── isDirty ───────────────────────────────────────────────────────────────────

export function isDirty(
  state: ReviewState,
  localItems: LocalItem[],
  storeName: string,
  receiptDate: string,
  receipt: Receipt,
): boolean {
  return (
    amountsChanged(state, localItems, receipt) ||
    Object.keys(state.categoryCorrections).length > 0 ||
    Object.keys(state.nameCorrections).length > 0 ||
    storeName !== (receipt.store_name ?? '') ||
    receiptDate !== (receipt.receipt_date ?? '')
  )
}
