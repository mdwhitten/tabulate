# Tabulate — Developer Context

Self-hosted grocery receipt tracker. React 19 + TypeScript + Vite + Tailwind CSS 4 frontend, FastAPI + SQLite backend.

## Stack

- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS 4 (no build step for TW)
- **State**: TanStack React Query v5 — all server state goes through hooks
- **Backend**: FastAPI + Python 3.12 + SQLite (aiosqlite)
- **Extraction**: AI-first — one Claude call (default `claude-haiku-5-5`, see `CLAUDE_MODEL`) reads the full-resolution image and returns schema-constrained JSON with a category per item; Tesseract + regex is only the fallback (no API key / AI failure)
- **Container**: Docker Compose — nginx (serves Vite build) + uvicorn (backend)

## Project Structure

```
src/
  api/          # Fetch wrappers — one file per resource (receipts, categories, trends, mappings)
  hooks/        # TanStack Query hooks — one file per resource
  components/   # Shared UI; layout/ contains AppShell, Sidebar, Topbar
  pages/        # One file per page: Dashboard, AllReceipts, ReviewReceipt, Trends, Categories, LearnedItems
  types.ts      # Shared TypeScript interfaces (Receipt, LineItem, Category, ItemMapping, etc.)
  mockData.ts   # Mock data used during dev/testing
  App.tsx       # Root: page routing state, ReviewLoader, UploadModal, topbar wiring
  main.tsx      # Entry: QueryClientProvider wrapping App
backend/        # FastAPI app
  routers/      # receipts, categories, items, trends
  services/     # ocr_service, image_service, categorize_service
  models/schemas.py
  db/database.py  # SQLite schema + seed
docker/
  Dockerfile.nginx   # Multi-stage: node:20-alpine build → nginx:alpine serve
  nginx.conf         # Proxy /api → backend, SPA fallback, cache headers
docker-compose.yml
vite.config.ts  # Dev proxy: /api → http://localhost:8000
```

## Running

```bash
# Full stack (production-like)
docker compose up --build

# Dev (hot reload)
# Terminal 1 — backend
docker compose up backend

# Terminal 2 — frontend (Vite HMR at http://localhost:5173)
yarn install
yarn dev
```

## Routing

The app uses simple React state (`page` string in `App.tsx`) — no React Router. Navigation is `setPage(...)`. The `Page` type is in `types.ts`.

## Key Patterns

### ProcessingResult vs Receipt duality
- Fresh upload → `ProcessingResult` (has `receipt_id`, `verification_message`), delivered by `GET /status` once processing finishes
- Opened from list → `Receipt` (has `id`, no `verification_message`)
- `ReviewLoader` in `App.tsx` normalizes both into a `Receipt` for `ReviewReceipt`

### Topbar Save button
The Save button lives in `App.tsx` (topbar) but save logic lives in `ReviewReceipt`. They communicate via a `CustomEvent`:
```ts
// Topbar fires:
window.dispatchEvent(new CustomEvent('tabulate:save-receipt'))

// ReviewReceipt listens:
window.addEventListener('tabulate:save-receipt', handler)
// Uses useRef pattern to keep handler fresh without re-registering:
const handleSaveRef = useRef<(() => Promise<void>) | null>(null)
useEffect(() => { handleSaveRef.current = handleSave }, [handleSave])
```

### Query key factories
Each hooks file exports a `*Keys` object (e.g. `receiptKeys`, `categoryKeys`) used for targeted cache invalidation.

## API Shape Notes

| Schema | Key fields |
|---|---|
| `ProcessingResult` | `receipt_id`, `verification_message`, `items[]`, `thumbnail_path` |
| `Receipt` | `id`, `status`, `items[]`, `thumbnail_path`, `processing_error` — NO `verification_message` |
| `ReceiptSummary` | `id`, `item_count` — NO `items[]` |
| `LineItem` | `price` is the unit price as printed, `discount` is taken off the whole line: paid = `price * quantity - discount` (`lineTotal()` in `src/lib/receiptBreakdown.ts`) |
| `Receipt.discounts` | Savings NOT tied to one item (e.g. "$10 off $50"); shown as "Other savings" |
| `SaveReceiptBody` | `items[]`, `status`, `store_name?` |
| `Category` | `is_disabled` (not offered in the picker / to the AI, not in trends), `exclude_from_totals` (a "hidden category" in Settings: still usable, but left out of every total, average and trend) |
| `TrendsResponse` | `months[]`, `categories[]`, `lifetime_avg` (by category) — none include excluded categories |
| `ItemMapping` | `source` field (NOT `category_source`) |
| `ReceiptProcessingStatus` | `id`, `status`, `progress` (while processing), `error` (when failed), `result` (`ProcessingResult`, when done) |

Receipt `status`: `processing` (upload accepted, being read in the background) → `pending` (read, awaiting review) → `verified` (approved); or `processing` → `failed` (`processing_error` says why; retryable).

Averages in Trends (`src/lib/trendStats.ts`, `lifetime_avg`) are per month over every month that has receipts, counting months without that category as $0. `/trends/summary` and `/trends/stores` work from receipt totals (incl. tax): a receipt with some excluded items keeps the share of its total that the other items make up.

### Upload = accept, then process in the background

- `POST /api/receipts/enqueue` (form: `file`, optional `original`, `store_name_hint`, `crop_corners`) stores the raw upload on disk, inserts the receipt as `processing` and returns `202 {receipt_id, status}` straight away. Processing then runs in a background job (`services/receipt_jobs.py`) that is **not** tied to the request — a client disconnect or page close doesn't stop it
- `GET /api/receipts/status?ids=1,2,3` is what the UI polls: `progress` is a snapshot like `{"stage": "reading", "method": "ai", "items": 12}`. Stages in order: `queued` (waiting for a free worker), `preparing`, `reading` (`method: "ai"`, or `"ocr"` for the Tesseract fallback), `rechecking` (only when totals don't reconcile), `checking`, `categorizing`, `saving`
- `POST /api/receipts/{id}/reprocess` retries a `failed` receipt from the upload kept on disk (the raw upload is deleted once processing succeeds)
- At most `PROCESSING_CONCURRENCY` receipts are processed at once; the rest wait as `queued`
- On startup `resume_processing()` re-queues every receipt still `processing`, so a restart loses nothing (it gives up after 3 interrupted attempts → `failed`). This assumes a single uvicorn process
- A receipt's extracted data is written in one transaction at the end, so a `processing`/`failed` receipt has no items, total or image; `save`, `recategorize` and `replace-image` return 409 for it, and `DELETE` cancels its job
- Validation errors (unsupported type, too large, missing file) are normal 4xx JSON responses and store nothing
- `POST /api/receipts/upload` (waits, returns `ProcessingResult`) and `POST /api/receipts/upload-stream` (server-sent events: `accepted`, then `progress` events, then one `result` or `error`) run on the same jobs, for API clients. Keep the stream `text/event-stream`: Home Assistant ingress gzips `application/*json*` responses, which holds every event until the stream ends

### Upload modal

`UploadModal` sends each image to `/enqueue` the moment its crop is confirmed (PDFs immediately), while the user crops the next one, then polls `/status`. Its state machine is the pure reducer in `src/lib/uploadQueue.ts`. When every receipt is ready it hands the `ProcessingResult[]` to `App` for the review queue; once all uploads are accepted the modal can be closed and the receipts finish on their own, showing in the lists as "Processing…" (`useReceiptList` / `useReceipt` poll while anything is `processing`).

## Testing

Before pushing any changes:

1. **Write/update backend tests** — check whether new or changed backend behavior can be covered by unit or integration tests. Backend tests live in `backend/tests/` and use pytest + aiosqlite in-memory DBs. Router tests use `httpx.AsyncClient` with `ASGITransport`. Use `unittest.mock.patch` / `AsyncMock` for external services (e.g. Claude API).
2. **Write/update frontend tests** — check whether new or changed frontend behavior can be covered by unit tests. Frontend tests are co-located with source files as `src/**/*.test.ts` and use Vitest. Focus on pure logic (reducers, utilities, hooks) rather than component rendering.
3. **Write/update E2E tests** — for changes to page-level flows, navigation, or cross-component interactions, add or update Playwright tests in `e2e/`. Tests use `@playwright/test` with API route mocking (no real backend needed). Shared mock data and a `mockAllApis` helper live in `e2e/fixtures.ts`. Run with `npm run test:e2e`.
4. **Run the full test suite** — `npm run test` — which runs both backend (`python -m pytest`) and frontend (`vitest run`). Confirm all tests pass.
5. **Run TypeScript compilation** — `./node_modules/.bin/tsc --noEmit` — and confirm no errors.

Do not push if any tests fail or TypeScript has errors. Fix the issue first.

## Build Notes

- TypeScript: `./node_modules/.bin/tsc -b && ./node_modules/.bin/vite build` (don't use `npm run build` in Docker — tsc not in PATH)
- Docker build uses `node:20-alpine` (node:22 had OOM issues with npm)
- Docker build uses **yarn** instead of npm — npm fails silently under QEMU emulation / Alpine
- **yarn is the only package manager**: `yarn.lock` is the lockfile and `package-lock.json` is gitignored. Install with `yarn install`, not `npm install` (npm rewrites `yarn.lock`)
- `.dockerignore` excludes `node_modules`, `dist`, `.git`, `.env`

## Backend Notes

- Backend auto-reloads on Python file changes (uvicorn `--reload` + `./backend:/app` volume mount)
- Frontend changes require `docker compose build nginx && docker compose up nginx` to rebuild
- Dev frontend changes are instant via Vite HMR at `localhost:5173`
- SQLite `PRAGMA foreign_keys = ON` is set in `get_db()` — required for ON DELETE CASCADE
- AI-first extraction: `services/receipt_ai.extract_receipt_with_ai()` splits tall receipts into overlapping segments, asks Claude for JSON (store, date, totals, items + category; a discount printed for an item goes on that item, others into `discounts`), reconciles totals in code and makes one corrective follow-up turn on a mismatch; it returns `None` (→ Tesseract `parse_receipt_text()` fallback) when there is no key or the call fails
- Claude calls: read text blocks by `.type == "text"` (thinking blocks can come first), never send `temperature`/`top_p`/`top_k`
- Processing uses the full-resolution image; stored copies are width-capped by `downscale_for_storage()`
- `python backend/scripts/eval_receipt.py receipt.pdf --expect-total 228.21 --expect-items 76` evaluates the real extraction on a file (needs `ANTHROPIC_API_KEY`; billed)

## Releasing

When asked to prepare a release (e.g. "release v1.3.0"), make all of the following changes:

1. **Bump `package.json`** — update the `version` field to the new semver (without the `v` prefix)
2. **Update `CHANGELOG.md`** — add a new `## [X.Y.Z] - YYYY-MM-DD` section at the top (below the header) with the changes for this release, following the Keep a Changelog format (Added / Changed / Fixed / Removed subsections as applicable)
3. **Commit** with the message `vX.Y.Z` and **open a PR** targeting `main` with the title `vX.Y.Z`

CI will validate the PR title is valid semver, CHANGELOG.md has a matching entry, and package.json version matches. On merge, the `release.yml` workflow automatically creates a GitHub release + tag from the changelog, and `docker.yml` builds and pushes the Docker images.

## Home Assistant Add-on

The HA add-on wrapper lives in a separate repo: [mdwhitten/ha-tabulate](https://github.com/mdwhitten/ha-tabulate). When a release is tagged here, `docker.yml` dispatches an `upstream-release` event to `ha-tabulate` so it can update its image references.

This repo handles ingress compatibility directly:
- `src/api/client.ts` detects the `/api/hassio_ingress/<token>/` prefix and prepends it to all API calls
- `App.tsx` strips the ingress prefix for route matching and re-adds it for `pushState`
- `AppShell` switches to a bottom tab bar (`BottomTabBar`) when `embedded` mode is detected (ingress)
- HA loads the add-on panel at its ingress URL, so a panel path such as `/<addon>/scan` never reaches Tabulate's address. `src/lib/haPanel.ts` follows HA's panel route over postMessage (`home-assistant/subscribe-properties` → `home-assistant/properties` with `route: {prefix, path}`) and can ask HA to change its URL (`home-assistant/navigate`); `App.tsx` uses it to open the upload window for `/scan`

## Environment

```
ANTHROPIC_API_KEY=sk-ant-...      # Required for Claude extraction (Tesseract-only without it)
CLAUDE_MODEL=claude-haiku-5-5     # Optional, defaults shown
CLAUDE_EFFORT=low                 # Optional: low | medium | high | xhigh | max
STORED_IMAGE_MAX_WIDTH=1200       # Optional: max width (px) of stored receipt images
PROCESSING_CONCURRENCY=2          # Optional: receipts processed at once (the rest queue)
DB_PATH=/data/tabulate.db         # Optional, defaults shown
IMAGE_DIR=/data/images            # Optional, defaults shown
```
