import { test, expect, TRENDS, CATEGORIES } from './fixtures'

test.describe('Trends Page', () => {
  test('displays stacked bar chart and month breakdown', async ({ page }) => {
    await page.goto('/trends')

    // Chart header
    await expect(page.getByText('Monthly Spending')).toBeVisible()
    await expect(page.getByText(/Last \d+ months/)).toBeVisible()

    // The chart SVG should exist
    const chart = page.locator('svg[aria-label="Monthly spending stacked bar chart"]')
    await expect(chart).toBeVisible()

    // Breakdown section for the latest month (Feb 2026 — selected by default)
    await expect(page.getByText('Breakdown')).toBeVisible()
    // Month label and total appear in both chart header and breakdown — use first()
    await expect(page.getByText('Feb 2026').first()).toBeVisible()
    await expect(page.getByText('$386.44').first()).toBeVisible()
  })

  test('category breakdown rows show all categories with spending', async ({ page }) => {
    await page.goto('/trends')

    // All categories from the latest month should appear in the breakdown
    const lastMonth = TRENDS.months[TRENDS.months.length - 1]
    for (const cat of Object.keys(lastMonth.by_category)) {
      await expect(page.getByText(cat, { exact: true }).first()).toBeVisible()
    }
  })

  test('month navigation with prev/next buttons', async ({ page }) => {
    await page.goto('/trends')

    // Default is the last month (Feb 2026)
    await expect(page.getByText('Feb 2026').first()).toBeVisible()

    // Click previous month
    await page.getByRole('button', { name: 'Previous month' }).click()

    // Should now show Jan 2026
    await expect(page.getByText('Jan 2026').first()).toBeVisible()
    await expect(page.getByText('$350.20').first()).toBeVisible()

    // Click next month to go back to Feb
    await page.getByRole('button', { name: 'Next month' }).click()
    await expect(page.getByText('Feb 2026').first()).toBeVisible()
  })

  test('next button disabled on latest month, prev disabled on oldest', async ({ page }) => {
    await page.goto('/trends')

    // On latest month (Feb 2026), next should be disabled
    await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled()

    // Navigate to oldest month
    for (let i = 0; i < TRENDS.months.length - 1; i++) {
      await page.getByRole('button', { name: 'Previous month' }).click()
    }

    // On oldest month, prev should be disabled
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled()
  })

  test('clicking a category row expands to show items (desktop)', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'mobile uses bottom sheet — see trends-mobile.spec.ts')
    await page.goto('/trends')

    // Click the "Produce" row to expand it
    const produceRow = page.locator('[role="button"][aria-expanded]').filter({ hasText: 'Produce' })
    await produceRow.click()

    // Should show the category items (from our mock)
    // Use first() because mobile bottom sheet also renders these items (hidden via sm:hidden CSS)
    await expect(page.getByText('Organic Bananas').first()).toBeVisible()
    await expect(page.getByText('Organic Strawberries').first()).toBeVisible()
    await expect(page.getByText('Avocados').first()).toBeVisible()

    // Click again to collapse
    await produceRow.click()
    await expect(page.getByText('Organic Bananas').first()).not.toBeVisible()
  })

  test('empty state shown when no trend data', async ({ page }) => {
    // Override the trends API to return empty data
    await page.route(/\/api\/trends\/monthly/, route =>
      route.fulfill({ json: { months: [], categories: [] } }),
    )

    await page.goto('/trends')
    await expect(page.getByText('No trend data yet')).toBeVisible()
  })
})

test.describe('Trends — comparison with the average', () => {
  const row = (page: import('@playwright/test').Page, name: string) =>
    page.locator('[role="button"][aria-expanded]').filter({ hasText: name })

  test('rows show the difference from the average', async ({ page }) => {
    await page.goto('/trends')
    // Feb: Produce 92.30 vs avg 89.28, Other 50.00 vs avg 61.17
    await expect(row(page, 'Produce')).toContainText('↑ 3%')
    await expect(row(page, 'Other')).toContainText('↓ 18%')
  })

  test('opening a row shows previous month, 6-month and lifetime average', async ({ page, isMobile }) => {
    await page.goto('/trends')
    await row(page, 'Produce').click()

    const details = page.locator(isMobile ? '.fixed.inset-0.z-50 dl' : 'dl').first()
    await expect(details).toBeVisible()
    await expect(details).toContainText('Prev month$88.40')
    await expect(details).toContainText('6-month avg$89.28')
    await expect(details).toContainText('Lifetime avg$80.10')
  })

  test('hidden categories are named below the breakdown', async ({ page }) => {
    await page.route('**/api/categories', route =>
      route.fulfill({ json: CATEGORIES.map(c => ({ ...c, exclude_from_totals: c.name === 'Snacks' })) }),
    )
    await page.goto('/trends')
    await expect(page.getByText('Not counted: Snacks')).toBeVisible()
  })
})
