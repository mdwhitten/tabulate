import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  listReceipts,
  getReceipt,
  reprocessReceipt,
  saveReceipt,
  deleteReceipt,
  recategorizeReceipt,
} from '../api/receipts'
import type { RecategorizeResult } from '../api/receipts'
import type { SaveReceiptBody } from '../types'
import { trendKeys } from './useTrends'

export const receiptKeys = {
  all:    () => ['receipts']          as const,
  list:   () => ['receipts', 'list']  as const,
  detail: (id: number) => ['receipts', id] as const,
}

/** How often to re-check while a receipt is still being processed. */
export const PROCESSING_POLL_MS = 2500

export function useReceiptList() {
  return useQuery({
    queryKey: receiptKeys.list(),
    queryFn:  listReceipts,
    // Receipts uploaded in the background finish on their own: keep the list
    // fresh until none is left processing.
    refetchInterval: q =>
      q.state.data?.some(r => r.status === 'processing') ? PROCESSING_POLL_MS : false,
  })
}

export function useReceipt(id: number | null) {
  return useQuery({
    queryKey: receiptKeys.detail(id!),
    queryFn:  () => getReceipt(id!),
    enabled:  id != null,
    refetchInterval: q => (q.state.data?.status === 'processing' ? PROCESSING_POLL_MS : false),
  })
}

/** Retry a receipt whose processing failed. */
export function useReprocessReceipt() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => reprocessReceipt(id),
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: receiptKeys.detail(id) })
      qc.invalidateQueries({ queryKey: receiptKeys.list() })
    },
  })
}

export function useSaveReceipt(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: SaveReceiptBody) => saveReceipt(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: trendKeys.all() })
      qc.invalidateQueries({ queryKey: receiptKeys.detail(id) })
      qc.invalidateQueries({ queryKey: receiptKeys.list() })
    },
  })
}

export function useDeleteReceipt() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => deleteReceipt(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: trendKeys.all() })
      qc.invalidateQueries({ queryKey: receiptKeys.list() })
    },
  })
}

export function useRecategorize(receiptId: number) {
  const qc = useQueryClient()
  return useMutation<RecategorizeResult, Error>({
    mutationFn: () => recategorizeReceipt(receiptId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: receiptKeys.detail(receiptId) })
    },
  })
}
