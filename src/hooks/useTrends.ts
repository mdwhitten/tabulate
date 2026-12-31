import { useQuery } from '@tanstack/react-query'
import { getMonthlyTrends, getCategoryItems, getDashboardSummary } from '../api/trends'

export const trendKeys = {
  all:           () => ['trends'] as const,
  monthly:       (months: number) => ['trends', 'monthly', months] as const,
  categoryItems: (year: number, month: number, category: string | null) =>
    ['trends', 'category-items', year, month, category] as const,
  summary:       () => ['trends', 'summary'] as const,
}

export function useMonthlyTrends(months = 6) {
  return useQuery({
    queryKey: trendKeys.monthly(months),
    queryFn:  () => getMonthlyTrends(months),
  })
}

export function useCategoryItems(year: number, month: number, category: string | null) {
  return useQuery({
    queryKey: trendKeys.categoryItems(year, month, category),
    queryFn: () => getCategoryItems(year, month, category!),
    enabled: category != null,
  })
}

export function useDashboardSummary() {
  return useQuery({
    queryKey: trendKeys.summary(),
    queryFn:  getDashboardSummary,
  })
}
