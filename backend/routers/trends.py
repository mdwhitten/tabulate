"""
Trends Router

GET /api/trends/monthly                       — spending by category for last N months
GET /api/trends/monthly/{year}/{month}        — single month detail
GET /api/trends/monthly/{year}/{month}/items  — line items for a category in a month
GET /api/trends/stores                        — spending by store
GET /api/trends/summary                       — dashboard stats

Categories flagged `exclude_from_totals` ("hidden categories" in the UI) are left
out of every total, average and comparison here. Items of one can still be listed
by asking for it by name.
"""
from calendar import month_abbr

from fastapi import APIRouter, Depends, Query
import aiosqlite

from db.database import get_db
from models.schemas import TrendsResponse, MonthSummary, CategoryItemDetail
from services.categorize_service import get_categories

router = APIRouter()

# What each verified receipt counts for, without its excluded categories.
# r.total includes tax and receipt-wide savings, which aren't stored per item, so a mixed
# receipt keeps the share of its total that its remaining items make up. Receipts
# made up entirely of excluded items are dropped, so they don't count as a trip.
COUNTED_RECEIPTS = """
    SELECT * FROM (
        SELECT
            r.id,
            r.store_name,
            COALESCE(r.receipt_date, r.scanned_at) AS spent_on,
            COUNT(li.id) AS n_items,
            COALESCE(SUM(c.exclude_from_totals), 0) AS n_excluded,
            CASE
                WHEN COALESCE(SUM(c.exclude_from_totals), 0) = 0 THEN r.total
                WHEN SUM(li.price * li.quantity - li.discount) > 0 THEN
                    r.total * MAX(0, SUM(CASE WHEN c.exclude_from_totals = 1 THEN 0
                                              ELSE li.price * li.quantity - li.discount END))
                            / SUM(li.price * li.quantity - li.discount)
                ELSE r.total
            END AS total
        FROM receipts r
        LEFT JOIN line_items li ON li.receipt_id = r.id
        LEFT JOIN categories c ON c.name = li.category
        WHERE r.status = 'verified'
        GROUP BY r.id
    )
    WHERE n_items = 0 OR n_excluded < n_items
"""


async def _excluded_categories(db: aiosqlite.Connection) -> set[str]:
    async with db.execute("SELECT name FROM categories WHERE exclude_from_totals = 1") as cur:
        return {r["name"] for r in await cur.fetchall()}


async def _get_monthly_totals(db: aiosqlite.Connection, months: int = 6) -> list[dict]:
    """
    Aggregate line item spending by (year, month, category) for the last N calendar
    months, the current one included. Whole months only: a partial first month would
    drag down the averages computed from this.
    """
    async with db.execute(
        """
        SELECT
            CAST(strftime('%Y', COALESCE(r.receipt_date, r.scanned_at)) AS INTEGER) AS year,
            CAST(strftime('%m', COALESCE(r.receipt_date, r.scanned_at)) AS INTEGER) AS month,
            li.category,
            ROUND(SUM(li.price * li.quantity - li.discount), 2) AS total
        FROM line_items li
        JOIN receipts r ON r.id = li.receipt_id
        WHERE r.status = 'verified'
          AND li.category IS NOT NULL
          AND COALESCE(r.receipt_date, r.scanned_at) >= date('now', 'start of month', ? || ' months')
        GROUP BY year, month, li.category
        ORDER BY year, month
        """,
        (f"-{months - 1}",),
    ) as cur:
        rows = await cur.fetchall()

    return [dict(r) for r in rows]


async def _get_lifetime_averages(db: aiosqlite.Connection) -> dict[str, float]:
    """Average monthly spending per category over every month that has receipts."""
    async with db.execute(
        """
        WITH spending AS (
            SELECT strftime('%Y-%m', COALESCE(r.receipt_date, r.scanned_at)) AS ym,
                   li.category,
                   li.price * li.quantity - li.discount AS amount
            FROM line_items li
            JOIN receipts r ON r.id = li.receipt_id
            WHERE r.status = 'verified' AND li.category IS NOT NULL
        )
        SELECT category,
               ROUND(SUM(amount) / (SELECT COUNT(DISTINCT ym) FROM spending), 2) AS average
        FROM spending
        WHERE ym IS NOT NULL
        GROUP BY category
        """
    ) as cur:
        rows = await cur.fetchall()
    return {r["category"]: r["average"] for r in rows}


@router.get("/monthly", response_model=TrendsResponse)
async def monthly_trends(
    months: int = Query(default=6, ge=1, le=24),
    db: aiosqlite.Connection = Depends(get_db),
):
    rows = await _get_monthly_totals(db, months)
    excluded = await _excluded_categories(db)
    all_categories = [c for c in await get_categories(db) if c not in excluded]
    lifetime = await _get_lifetime_averages(db)

    # Months with only excluded spending are kept, at 0
    month_map: dict[tuple, dict] = {}
    for row in rows:
        key = (row["year"], row["month"])
        if key not in month_map:
            month_map[key] = {}
        month_map[key][row["category"]] = row["total"]

    summaries = []
    for (year, month), by_cat in sorted(month_map.items()):
        filled = {cat: by_cat.get(cat, 0.0) for cat in all_categories}
        total = round(sum(filled.values()), 2)
        summaries.append(MonthSummary(
            year=year, month=month,
            month_label=f"{month_abbr[month]} {year}",
            total=total, by_category=filled,
        ))

    return TrendsResponse(
        months=summaries,
        categories=all_categories,
        lifetime_avg={cat: lifetime.get(cat, 0.0) for cat in all_categories},
    )


@router.get("/monthly/{year}/{month}")
async def single_month(
    year: int,
    month: int,
    db: aiosqlite.Connection = Depends(get_db),
):
    """Detailed breakdown for a single month including per-store totals."""
    async with db.execute(
        """
        SELECT li.category,
               r.store_name,
               COUNT(li.id) as item_count,
               ROUND(SUM(li.price * li.quantity - li.discount), 2) AS total
        FROM line_items li
        JOIN receipts r ON r.id = li.receipt_id
        LEFT JOIN categories c ON c.name = li.category
        WHERE r.status = 'verified'
          AND COALESCE(c.exclude_from_totals, 0) = 0
          AND CAST(strftime('%Y', COALESCE(r.receipt_date, r.scanned_at)) AS INTEGER) = ?
          AND CAST(strftime('%m', COALESCE(r.receipt_date, r.scanned_at)) AS INTEGER) = ?
        GROUP BY li.category, r.store_name
        ORDER BY total DESC
        """,
        (year, month),
    ) as cur:
        rows = await cur.fetchall()

    return {
        "year": year,
        "month": month,
        "month_label": f"{month_abbr[month]} {year}",
        "breakdown": [dict(r) for r in rows],
    }


@router.get("/monthly/{year}/{month}/items", response_model=list[CategoryItemDetail])
async def category_items(
    year: int,
    month: int,
    category: str = Query(...),
    db: aiosqlite.Connection = Depends(get_db),
):
    """Return individual line items for a specific category in a given month."""
    async with db.execute(
        """
        SELECT
            li.clean_name,
            li.raw_name,
            li.price,
            li.quantity,
            li.discount,
            r.store_name,
            COALESCE(r.receipt_date, r.scanned_at) AS receipt_date
        FROM line_items li
        JOIN receipts r ON r.id = li.receipt_id
        WHERE r.status = 'verified'
          AND li.category = ?
          AND CAST(strftime('%Y', COALESCE(r.receipt_date, r.scanned_at)) AS INTEGER) = ?
          AND CAST(strftime('%m', COALESCE(r.receipt_date, r.scanned_at)) AS INTEGER) = ?
        ORDER BY li.price * li.quantity - li.discount DESC
        """,
        (category, year, month),
    ) as cur:
        rows = await cur.fetchall()

    return [dict(r) for r in rows]


@router.get("/stores")
async def store_breakdown(
    months: int = Query(default=3, ge=1, le=12),
    db: aiosqlite.Connection = Depends(get_db),
):
    """Spending by store for the last N months."""
    async with db.execute(
        f"""
        SELECT store_name,
               COUNT(*) as receipt_count,
               ROUND(SUM(total), 2) as total_spent,
               ROUND(AVG(total), 2) as avg_trip
        FROM ({COUNTED_RECEIPTS})
        WHERE total IS NOT NULL
          AND spent_on >= date('now', ? || ' months')
        GROUP BY store_name
        ORDER BY total_spent DESC
        """,
        (f"-{months}",),
    ) as cur:
        rows = await cur.fetchall()

    return [dict(r) for r in rows]


@router.get("/summary")
async def dashboard_summary(db: aiosqlite.Connection = Depends(get_db)):
    """Quick stats for the dashboard header cards."""
    # Verified receipts this month → spending total
    async with db.execute(
        f"""
        SELECT ROUND(SUM(total), 2) as month_total
        FROM ({COUNTED_RECEIPTS})
        WHERE strftime('%Y-%m', spent_on) = strftime('%Y-%m', 'now')
        """
    ) as cur:
        row = await cur.fetchone()

    # All-time total scanned (any status) — this is what "Receipts Scanned" should show
    async with db.execute(
        "SELECT COUNT(*) as cnt FROM receipts WHERE COALESCE(status, 'pending') NOT IN ('processing', 'failed')"
    ) as cur:
        scanned_row = await cur.fetchone()

    async with db.execute("SELECT COUNT(*) as cnt FROM item_mappings") as cur:
        mappings_row = await cur.fetchone()

    async with db.execute(
        f"""
        SELECT ROUND(AVG(total), 2) as avg_trip
        FROM ({COUNTED_RECEIPTS})
        WHERE total IS NOT NULL
          AND spent_on >= date('now', '-3 months')
        """
    ) as cur:
        avg_row = await cur.fetchone()

    return {
        "month_total": row["month_total"] or 0,
        "receipt_count": scanned_row["cnt"] or 0,   # all-time scanned (any status)
        "items_learned": mappings_row["cnt"] or 0,
        "avg_trip": avg_row["avg_trip"] or 0,
    }
