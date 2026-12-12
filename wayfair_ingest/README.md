# Wayfair Partner API → Postgres ingest

Self-contained loader for Wayfair supplier (Partner) APIs. Starts with **catalog** and **inventory** reads; shared auth, HTTPS GraphQL client, retries/rate-limits, allowlists, and Postgres upserts so more resources can be added as modules later.

This directory is designed to be moved to its own repository with no dependencies on other project code.

## What it does

1. OAuth2 **client credentials** → access token (`https://sso.auth.wayfair.com/oauth/token`).
2. Pulls official GraphQL endpoints over **TLS only**.
3. **Allowlists** fields per resource; anything else (including customer PII) is dropped.
4. **Upserts** into a dedicated `wayfair` Postgres schema (`ON CONFLICT` idempotent).

## Setup

```bash
cd wayfair_ingest
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pip install -e .

# Apply staging schema (any Postgres 15+)
psql "$DATABASE_URL_ADMIN" -f migrations/001_wayfair_staging.sql
# Then grant LOGIN + password to wayfair_loader out-of-band (secrets manager).

cp .env.example .env   # fill credentials; never commit .env
```

### Credentials

| Variable | Purpose |
|---|---|
| `WAYFAIR_CLIENT_ID` / `WAYFAIR_CLIENT_SECRET` | App credentials from Wayfair Developer Portal |
| `WAYFAIR_SUPPLIER_ID` | Sent as `X-SELECTED-SUPPLIER-ID` |
| `WAYFAIR_ENVIRONMENT` | `sandbox` or `production` (selects default GraphQL URLs) |
| `DATABASE_URL` | Connection string for the **`wayfair_loader`** role only |

Secrets: environment variables or a secrets manager only. Never commit them. Logs never print tokens, client secrets, or raw API payloads.

### Run

```bash
wayfair-ingest catalog
wayfair-ingest inventory
wayfair-ingest all
```

### Tests (mocked HTTP — no live credentials)

```bash
pytest -q
```

## Field allowlists

Defined in `src/wayfair_ingest/allowlist.py`.

**Catalog:** `supplier_id`, `supplier_name`, `supplier_part_number`, `catalog_item_status`, `class_id`, `class_name`, market fields, `product_url`, `listing_ids`, `listing_live_flags`.

**Inventory:** `supplier_id`, `supplier_part_number`, `sku`, `product_name`, `manufacturer_part_id`, `options`, `quantity_on_hand_total`, `warehouse_quantities` (`warehouse_id`, `quantity_on_hand` only).

Warehouse street addresses, customer names/emails/phones, ship-to/billing addresses, and payment fields are denied. `tests/test_allowlist.py` proves PII keys cannot pass through.

## Security notes

- Official Partner API only (no scraping).
- TLS for token + GraphQL calls.
- Parameterized SQL only (`psycopg` placeholders).
- DB role `wayfair_loader`: `SELECT/INSERT/UPDATE` on `wayfair.*` staging tables — no access to other schemas by default.
- Dependencies pinned in `requirements.txt` / `pyproject.toml`.
- `.gitignore` excludes `.env`, venvs, keys, and secret directories.

## Layout

```
wayfair_ingest/
  migrations/          # standalone SQL (not tied to other app schemas)
  src/wayfair_ingest/  # auth, client, allowlist, db, resources/*, cli
  tests/               # mocked API fixtures
  .env.example
  requirements.txt
  pyproject.toml
  README.md
```

Add a new resource by creating `resources/<name>.py`, registering it in `resources/__init__.py`, extending allowlists + migration, and adding mocked tests.

## API resource map (Partner APIs)

| Area | Official surface (high level) | Customer PII? | Suggested add order |
|---|---|---|---|
| **Catalog Read V2** | `supplierCatalogItems` on product-catalog-api GraphQL | No (product data) | **1 — done** |
| **Inventory visibility** | `InventorySummaryList` (CastleGate / on-hand) | Low; scrub warehouse address/phone | **2 — done (read)** |
| **Inventory feed (dropship write)** | `inventory { save }` TRUE_UP/DIFFERENTIAL | No | 3 (outbound sync, if needed) |
| **CastleGate POs** | `getCastleGatePurchaseOrders` | Usually product/cost lines; confirm schema | 4 |
| **Dropship POs** | Purchase order queries | **Yes** — customer + ship-to addresses | 5 (strict allowlist) |
| **ASNs / shipments** | Ship / WSA APIs | **Yes** — recipient/tracking/address risk | 6 |
| **Multi-channel fulfillment** | Fulfillment order APIs | **Yes** — customer + shipping/billing | 7 |
| **Catalog write / media / PA** | Product addition, media, updates | No | As needed |
| **Advertising / reporting** | Portal “Reporting” / ads workflows | Varies; treat as sensitive until allowlisted | Later |
| **Pricing & promotions** | Portal workflow | Unverified; no customer ship-to typically | Later |

### Unverified / confirm in Partner Home

- Exact production GraphQL schema for `InventorySummaryList` field names (`nodes` vs alternate keys) — parser accepts a couple of shapes; validate against your sandbox response.
- Whether your account is CastleGate, dropship, or hybrid (affects which inventory APIs apply).
- Sandbox vs production host variants (`api.wayfair.io` vs `api.wayfair.com`) for each API family — overridable via env.
- Published numeric rate limits for catalog reads (client honors `429` + `Retry-After`; default spacing `WAYFAIR_MIN_REQUEST_INTERVAL_SEC`).
- Order/shipment field lists for your contract before enabling those modules.

## Open questions for operators

- Which catalog attributes beyond the starter allowlist are needed for downstream processing?
- Ingest schedule (cron / queue) and hosting for the runner + Postgres.
- Prefer sandbox-only until Partner Home certification completes?
