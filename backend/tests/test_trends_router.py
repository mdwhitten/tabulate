"""
Tests for the trends router — monthly spending, store breakdown, and dashboard summary.

Covers:
- GET /api/trends/monthly                       — multi-month category spending
- GET /api/trends/monthly/{year}/{month}        — single month detail with per-store breakdown
- GET /api/trends/stores                        — spending by store
- GET /api/trends/summary                       — dashboard stats
"""
from datetime import date, timedelta

import pytest
from httpx import ASGITransport, AsyncClient


# ── Helpers ──────────────────────────────────────────────────────────────────

async def insert_receipt(db, *, store_name="TestMart", receipt_date="2026-02-15",
                         status="verified", total=50.00):
    cur = await db.execute(
        """INSERT INTO receipts (store_name, receipt_date, status, total, total_verified)
           VALUES (?, ?, ?, ?, 1)""",
        (store_name, receipt_date, status, total),
    )
    await db.commit()
    return cur.lastrowid


async def insert_item(db, receipt_id, *, raw_name="Item", clean_name="Item",
                      price=5.00, quantity=1.0, category="Produce"):
    cur = await db.execute(
        """INSERT INTO line_items
           (receipt_id, raw_name, clean_name, price, quantity, category)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (receipt_id, raw_name, clean_name, price, quantity, category),
    )
    await db.commit()
    return cur.lastrowid


async def insert_mapping(db, normalized_key, display_name, category):
    cur = await db.execute(
        """INSERT INTO item_mappings (normalized_key, display_name, category, source, times_seen)
           VALUES (?, ?, ?, 'ai', 1)""",
        (normalized_key, display_name, category),
    )
    await db.commit()
    return cur.lastrowid


# ── Fixture ──────────────────────────────────────────────────────────────────

@pytest.fixture
def app(db):
    from fastapi import FastAPI
    from routers.trends import router
    from db.database import get_db

    test_app = FastAPI()
    test_app.include_router(router, prefix="/api/trends")

    async def override_get_db():
        yield db
    test_app.dependency_overrides[get_db] = override_get_db
    return test_app


# ── GET /api/trends/monthly ─────────────────────────────────────────────────

# /monthly only covers the last N months, so its data must be dated recently.
RECENT = date.today().replace(day=1)
RECENT_DATE = RECENT.isoformat()

class TestMonthlyTrends:

    @pytest.mark.asyncio
    async def test_empty_returns_empty(self, db, app):
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly")

        assert resp.status_code == 200
        body = resp.json()
        assert body["months"] == []
        assert isinstance(body["categories"], list)

    @pytest.mark.asyncio
    async def test_returns_monthly_data(self, db, app):
        rid = await insert_receipt(db, receipt_date=RECENT_DATE)
        await insert_item(db, rid, price=10.00, category="Produce")
        await insert_item(db, rid, price=5.00, category="Dairy & Eggs")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly")

        body = resp.json()
        assert len(body["months"]) >= 1
        feb = body["months"][-1]
        assert feb["year"] == RECENT.year
        assert feb["month"] == RECENT.month
        assert feb["total"] == 15.00
        assert feb["by_category"]["Produce"] == 10.00
        assert feb["by_category"]["Dairy & Eggs"] == 5.00

    @pytest.mark.asyncio
    async def test_zero_fills_missing_categories(self, db, app):
        rid = await insert_receipt(db, receipt_date=RECENT_DATE)
        await insert_item(db, rid, price=10.00, category="Produce")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly")

        feb = resp.json()["months"][-1]
        # Categories with no spending should be 0
        assert feb["by_category"].get("Frozen", 0) == 0.0

    @pytest.mark.asyncio
    async def test_excludes_unverified_receipts(self, db, app):
        rid = await insert_receipt(db, receipt_date="2026-02-15", status="pending")
        await insert_item(db, rid, price=10.00, category="Produce")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly")

        assert resp.json()["months"] == []

    @pytest.mark.asyncio
    async def test_months_param(self, db, app):
        """Requesting 1 month should only include recent data."""
        rid = await insert_receipt(db, receipt_date="2026-02-15")
        await insert_item(db, rid, price=10.00, category="Produce")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly", params={"months": 1})

        body = resp.json()
        assert len(body["months"]) <= 1

    @pytest.mark.asyncio
    async def test_month_label_format(self, db, app):
        rid = await insert_receipt(db, receipt_date=RECENT_DATE)
        await insert_item(db, rid, price=10.00, category="Produce")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly")

        feb = resp.json()["months"][-1]
        assert feb["month_label"] == RECENT.strftime("%b %Y")


# ── GET /api/trends/monthly/{year}/{month} ──────────────────────────────────

class TestSingleMonth:

    @pytest.mark.asyncio
    async def test_returns_breakdown(self, db, app):
        rid = await insert_receipt(db, receipt_date="2026-02-15", store_name="Costco")
        await insert_item(db, rid, price=20.00, category="Produce")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly/2026/2")

        assert resp.status_code == 200
        body = resp.json()
        assert body["year"] == 2026
        assert body["month"] == 2
        assert len(body["breakdown"]) == 1
        assert body["breakdown"][0]["category"] == "Produce"
        assert body["breakdown"][0]["store_name"] == "Costco"

    @pytest.mark.asyncio
    async def test_empty_month(self, db, app):
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly/2026/6")

        assert resp.status_code == 200
        assert resp.json()["breakdown"] == []

    @pytest.mark.asyncio
    async def test_per_store_grouping(self, db, app):
        rid1 = await insert_receipt(db, receipt_date="2026-02-10", store_name="Costco")
        rid2 = await insert_receipt(db, receipt_date="2026-02-20", store_name="H-E-B")
        await insert_item(db, rid1, price=15.00, category="Produce")
        await insert_item(db, rid2, price=10.00, category="Produce")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly/2026/2")

        breakdown = resp.json()["breakdown"]
        stores = {r["store_name"] for r in breakdown}
        assert "Costco" in stores
        assert "H-E-B" in stores

    @pytest.mark.asyncio
    async def test_ordered_by_total_desc(self, db, app):
        rid = await insert_receipt(db, receipt_date="2026-02-15")
        await insert_item(db, rid, price=5.00, category="Snacks")
        await insert_item(db, rid, price=20.00, category="Produce")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/monthly/2026/2")

        breakdown = resp.json()["breakdown"]
        totals = [r["total"] for r in breakdown]
        assert totals == sorted(totals, reverse=True)


# ── GET /api/trends/stores ──────────────────────────────────────────────────

class TestStoreBreakdown:

    @pytest.mark.asyncio
    async def test_empty(self, db, app):
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/stores")

        assert resp.status_code == 200
        assert resp.json() == []

    @pytest.mark.asyncio
    async def test_returns_store_data(self, db, app):
        # Use a recent date so the receipts fall inside the endpoint's 3-month window.
        recent = date.today().replace(day=15).isoformat()
        await insert_receipt(db, store_name="Costco", receipt_date=recent, total=100.00)
        await insert_receipt(db, store_name="Costco", receipt_date=recent, total=80.00)

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/stores")

        data = resp.json()
        assert len(data) == 1
        assert data[0]["store_name"] == "Costco"
        assert data[0]["receipt_count"] == 2
        assert data[0]["total_spent"] == 180.00
        assert data[0]["avg_trip"] == 90.00

    @pytest.mark.asyncio
    async def test_ordered_by_total_desc(self, db, app):
        recent = date.today().replace(day=15).isoformat()
        await insert_receipt(db, store_name="SmallShop", receipt_date=recent, total=20.00)
        await insert_receipt(db, store_name="BigStore", receipt_date=recent, total=200.00)

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/stores")

        data = resp.json()
        assert data[0]["store_name"] == "BigStore"
        assert data[1]["store_name"] == "SmallShop"

    @pytest.mark.asyncio
    async def test_excludes_pending_receipts(self, db, app):
        await insert_receipt(db, store_name="Pending", receipt_date="2026-02-15",
                             total=50.00, status="pending")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/stores")

        assert resp.json() == []

    @pytest.mark.asyncio
    async def test_months_param(self, db, app):
        today = date.today()
        recent = today.replace(day=15).isoformat()
        old = (today.replace(day=1) - timedelta(days=400)).isoformat()
        # Old receipt outside 1-month window
        await insert_receipt(db, store_name="OldStore", receipt_date=old, total=50.00)
        # Recent receipt
        await insert_receipt(db, store_name="NewStore", receipt_date=recent, total=50.00)

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/stores", params={"months": 1})

        stores = [r["store_name"] for r in resp.json()]
        assert "NewStore" in stores
        assert "OldStore" not in stores


# ── GET /api/trends/summary ─────────────────────────────────────────────────

class TestDashboardSummary:

    @pytest.mark.asyncio
    async def test_empty_db_returns_zeros(self, db, app):
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/summary")

        assert resp.status_code == 200
        body = resp.json()
        assert body["month_total"] == 0
        assert body["receipt_count"] == 0
        assert body["items_learned"] == 0
        assert body["avg_trip"] == 0

    @pytest.mark.asyncio
    async def test_receipt_count_all_statuses(self, db, app):
        """receipt_count includes all receipts (any status)."""
        await insert_receipt(db, status="verified")
        await insert_receipt(db, status="pending")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/summary")

        assert resp.json()["receipt_count"] == 2

    @pytest.mark.asyncio
    async def test_items_learned_count(self, db, app):
        await insert_mapping(db, "milk", "Milk", "Dairy & Eggs")
        await insert_mapping(db, "bread", "Bread", "Pantry")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/summary")

        assert resp.json()["items_learned"] == 2

    @pytest.mark.asyncio
    async def test_month_total_only_verified_current_month(self, db, app):
        """month_total sums only verified receipts from the current month."""
        today = date.today()
        this_month = today.replace(day=15).isoformat()
        this_month_2 = today.replace(day=min(20, today.day)).isoformat()
        last_month = (today.replace(day=1) - timedelta(days=15)).isoformat()
        # This month, verified
        await insert_receipt(db, receipt_date=this_month, total=100.00, status="verified")
        # This month, pending (should not count)
        await insert_receipt(db, receipt_date=this_month_2, total=50.00, status="pending")
        # Last month, verified (should not count)
        await insert_receipt(db, receipt_date=last_month, total=75.00, status="verified")

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/summary")

        assert resp.json()["month_total"] == 100.00

    @pytest.mark.asyncio
    async def test_response_schema(self, db, app):
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            resp = await client.get("/api/trends/summary")

        body = resp.json()
        assert "month_total" in body
        assert "receipt_count" in body
        assert "items_learned" in body
        assert "avg_trip" in body


# ── Excluded ("hidden") categories ──────────────────────────────────────────

async def add_category(db, name="Software", excluded=1):
    await db.execute(
        "INSERT INTO categories (name, exclude_from_totals) VALUES (?, ?)", (name, excluded),
    )
    await db.commit()


async def get(app, path, **params):
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        resp = await client.get(f"/api/trends{path}", params=params)
    assert resp.status_code == 200
    return resp.json()


class TestExcludedCategories:

    @pytest.mark.asyncio
    async def test_monthly_leaves_them_out(self, db, app):
        await add_category(db)
        rid = await insert_receipt(db, receipt_date=RECENT_DATE)
        await insert_item(db, rid, price=10.00, category="Produce")
        await insert_item(db, rid, price=60.00, category="Software")

        body = await get(app, "/monthly")
        assert body["months"][-1]["total"] == 10.00
        assert "Software" not in body["months"][-1]["by_category"]
        assert "Software" not in body["categories"]
        assert "Software" not in body["lifetime_avg"]

    @pytest.mark.asyncio
    async def test_month_with_only_excluded_spending_is_kept_at_zero(self, db, app):
        await add_category(db)
        rid = await insert_receipt(db, receipt_date=RECENT_DATE)
        await insert_item(db, rid, price=60.00, category="Software")

        months = (await get(app, "/monthly"))["months"]
        assert [m["total"] for m in months] == [0.0]

    @pytest.mark.asyncio
    async def test_single_month_leaves_them_out(self, db, app):
        await add_category(db)
        rid = await insert_receipt(db, receipt_date="2026-02-15")
        await insert_item(db, rid, price=10.00, category="Produce")
        await insert_item(db, rid, price=60.00, category="Software")

        body = await get(app, "/monthly/2026/2")
        assert [r["category"] for r in body["breakdown"]] == ["Produce"]

    @pytest.mark.asyncio
    async def test_summary_and_stores_keep_the_remaining_share_of_a_receipt(self, db, app):
        """$40 of $100 in items is excluded, so is 40% of the $110 total (incl. tax)."""
        await add_category(db)
        rid = await insert_receipt(db, receipt_date=RECENT_DATE, total=110.00)
        await insert_item(db, rid, price=30.00, quantity=2, category="Produce")
        await insert_item(db, rid, price=40.00, category="Software")

        summary = await get(app, "/summary")
        assert summary["month_total"] == 66.00
        assert summary["avg_trip"] == 66.00
        assert (await get(app, "/stores"))[0]["total_spent"] == 66.00

    @pytest.mark.asyncio
    async def test_fully_excluded_receipt_is_not_a_trip(self, db, app):
        await add_category(db)
        groceries = await insert_receipt(db, receipt_date=RECENT_DATE, total=50.00)
        await insert_item(db, groceries, price=50.00, category="Produce")
        software = await insert_receipt(db, receipt_date=RECENT_DATE, total=65.00)
        await insert_item(db, software, price=60.00, category="Software")

        summary = await get(app, "/summary")
        assert summary["month_total"] == 50.00
        assert summary["avg_trip"] == 50.00
        assert summary["receipt_count"] == 2
        assert (await get(app, "/stores"))[0]["receipt_count"] == 1

    @pytest.mark.asyncio
    async def test_not_excluded_uses_the_exact_receipt_total(self, db, app):
        await add_category(db, excluded=0)
        rid = await insert_receipt(db, receipt_date=RECENT_DATE, total=70.01)
        await insert_item(db, rid, price=10.00, category="Produce")
        await insert_item(db, rid, price=3.00, category=None)
        await insert_item(db, rid, price=60.00, category="Software")

        assert (await get(app, "/summary"))["month_total"] == 70.01


class TestAverages:

    @pytest.mark.asyncio
    async def test_lifetime_avg_covers_all_months_with_receipts(self, db, app):
        for d, cat, price in [("2020-01-10", "Produce", 30), ("2020-02-10", "Produce", 60),
                              (RECENT_DATE, "Snacks", 9)]:
            rid = await insert_receipt(db, receipt_date=d)
            await insert_item(db, rid, price=price, category=cat)

        avg = (await get(app, "/monthly"))["lifetime_avg"]
        assert avg["Produce"] == 30.00
        assert avg["Snacks"] == 3.00
        assert avg["Frozen"] == 0.0

    @pytest.mark.asyncio
    async def test_window_is_whole_calendar_months(self, db, app):
        """6 months = this one and the 5 before, each complete."""
        starts = [RECENT]
        while len(starts) < 7:
            starts.append((starts[-1] - timedelta(days=1)).replace(day=1))
        for first in starts:
            last = (first + timedelta(days=31)).replace(day=1) - timedelta(days=1)
            for day in (first, last):
                rid = await insert_receipt(db, receipt_date=day.isoformat())
                await insert_item(db, rid, price=5.00, category="Produce")

        months = (await get(app, "/monthly", months=6))["months"]
        assert [(m["year"], m["month"]) for m in months] == [
            (d.year, d.month) for d in reversed(starts[:6])
        ]
        assert all(m["total"] == 10.00 for m in months)


@pytest.mark.asyncio
async def test_item_discounts_are_taken_off_their_category(db, app):
    """Categories, items and the counted share of a receipt all use what was paid."""
    await add_category(db)
    today = date.today()
    rid = await insert_receipt(db, receipt_date=today.isoformat(), total=12.00)
    produce = await insert_item(db, rid, price=5.00, quantity=2, category="Produce")
    await insert_item(db, rid, price=6.00, category="Software")
    await db.execute("UPDATE line_items SET discount = 4 WHERE id = ?", (produce,))
    await db.commit()

    monthly = await get(app, "/monthly")
    assert monthly["months"][-1]["by_category"]["Produce"] == 6.00
    assert monthly["lifetime_avg"]["Produce"] == 6.00
    path = f"/monthly/{today.year}/{today.month}"
    assert (await get(app, path))["breakdown"][0]["total"] == 6.00
    items = await get(app, f"{path}/items", category="Produce")
    assert (items[0]["price"], items[0]["quantity"], items[0]["discount"]) == (5.00, 2, 4.00)
    assert (await get(app, "/summary"))["month_total"] == 6.00   # half of 12.00
