"""Parameterized Postgres upserts for staging tables. Least-privilege role expected."""

from __future__ import annotations

import json
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator, Sequence
from uuid import UUID

import psycopg
from psycopg.rows import dict_row

from wayfair_ingest.config import Settings


@contextmanager
def connect(settings: Settings) -> Iterator[psycopg.Connection]:
    # DATABASE_URL must use the wayfair_loader role in production.
    with psycopg.connect(settings.database_url, row_factory=dict_row) as conn:
        yield conn


def start_run(
    conn: psycopg.Connection,
    *,
    resource: str,
    environment: str,
) -> UUID:
    with conn.cursor() as cur:
        cur.execute(
            """
            insert into wayfair.ingest_runs (resource, environment, status)
            values (%s, %s, 'running')
            returning id
            """,
            (resource, environment),
        )
        row = cur.fetchone()
        assert row is not None
        conn.commit()
        return row["id"]


def finish_run(
    conn: psycopg.Connection,
    run_id: UUID,
    *,
    status: str,
    pages_fetched: int,
    rows_upserted: int,
    error_summary: str | None = None,
) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            update wayfair.ingest_runs
               set status = %s,
                   finished_at = %s,
                   pages_fetched = %s,
                   rows_upserted = %s,
                   error_summary = %s
             where id = %s
            """,
            (
                status,
                datetime.now(timezone.utc),
                pages_fetched,
                rows_upserted,
                error_summary,
                run_id,
            ),
        )
    conn.commit()


def upsert_catalog_items(
    conn: psycopg.Connection,
    rows: Sequence[dict[str, Any]],
    *,
    run_id: UUID,
) -> int:
    if not rows:
        return 0
    sql = """
        insert into wayfair.catalog_items (
            supplier_id, supplier_part_number, catalog_item_status,
            class_id, class_name,
            market_locale, market_country, market_brand, market_channel, market_segment,
            product_url, listing_ids, listing_live_flags,
            raw_allowlisted, updated_at, last_run_id
        ) values (
            %(supplier_id)s, %(supplier_part_number)s, %(catalog_item_status)s,
            %(class_id)s, %(class_name)s,
            %(market_locale)s, %(market_country)s, %(market_brand)s,
            %(market_channel)s, %(market_segment)s,
            %(product_url)s, %(listing_ids)s, %(listing_live_flags)s,
            %(raw_allowlisted)s::jsonb, now(), %(last_run_id)s
        )
        on conflict (supplier_id, supplier_part_number) do update set
            catalog_item_status = excluded.catalog_item_status,
            class_id = excluded.class_id,
            class_name = excluded.class_name,
            market_locale = excluded.market_locale,
            market_country = excluded.market_country,
            market_brand = excluded.market_brand,
            market_channel = excluded.market_channel,
            market_segment = excluded.market_segment,
            product_url = excluded.product_url,
            listing_ids = excluded.listing_ids,
            listing_live_flags = excluded.listing_live_flags,
            raw_allowlisted = excluded.raw_allowlisted,
            updated_at = now(),
            last_run_id = excluded.last_run_id
    """
    payload = []
    for row in rows:
        payload.append(
            {
                "supplier_id": row["supplier_id"],
                "supplier_part_number": row["supplier_part_number"],
                "catalog_item_status": row.get("catalog_item_status"),
                "class_id": row.get("class_id"),
                "class_name": row.get("class_name"),
                "market_locale": row.get("market_locale"),
                "market_country": row.get("market_country"),
                "market_brand": row.get("market_brand"),
                "market_channel": row.get("market_channel"),
                "market_segment": row.get("market_segment"),
                "product_url": row.get("product_url"),
                "listing_ids": list(row.get("listing_ids") or []),
                "listing_live_flags": list(row.get("listing_live_flags") or []),
                "raw_allowlisted": json.dumps(row),
                "last_run_id": run_id,
            }
        )
    with conn.cursor() as cur:
        cur.executemany(sql, payload)
    conn.commit()
    return len(payload)


def upsert_inventory_summaries(
    conn: psycopg.Connection,
    rows: Sequence[dict[str, Any]],
    *,
    run_id: UUID,
) -> int:
    if not rows:
        return 0
    sql = """
        insert into wayfair.inventory_summaries (
            supplier_id, supplier_part_number, sku, product_name,
            manufacturer_part_id, options, quantity_on_hand_total,
            warehouse_quantities, raw_allowlisted, updated_at, last_run_id
        ) values (
            %(supplier_id)s, %(supplier_part_number)s, %(sku)s, %(product_name)s,
            %(manufacturer_part_id)s, %(options)s, %(quantity_on_hand_total)s,
            %(warehouse_quantities)s::jsonb, %(raw_allowlisted)s::jsonb, now(), %(last_run_id)s
        )
        on conflict (supplier_id, supplier_part_number) do update set
            sku = excluded.sku,
            product_name = excluded.product_name,
            manufacturer_part_id = excluded.manufacturer_part_id,
            options = excluded.options,
            quantity_on_hand_total = excluded.quantity_on_hand_total,
            warehouse_quantities = excluded.warehouse_quantities,
            raw_allowlisted = excluded.raw_allowlisted,
            updated_at = now(),
            last_run_id = excluded.last_run_id
    """
    payload = []
    for row in rows:
        payload.append(
            {
                "supplier_id": row["supplier_id"],
                "supplier_part_number": row["supplier_part_number"],
                "sku": row.get("sku"),
                "product_name": row.get("product_name"),
                "manufacturer_part_id": row.get("manufacturer_part_id"),
                "options": row.get("options"),
                "quantity_on_hand_total": row.get("quantity_on_hand_total"),
                "warehouse_quantities": json.dumps(row.get("warehouse_quantities") or []),
                "raw_allowlisted": json.dumps(row),
                "last_run_id": run_id,
            }
        )
    with conn.cursor() as cur:
        cur.executemany(sql, payload)
    conn.commit()
    return len(payload)
