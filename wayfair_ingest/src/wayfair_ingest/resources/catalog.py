"""Catalog Read API V2 — supplierCatalogItems (paginated pull)."""

from __future__ import annotations

from typing import Any, Iterator
from uuid import UUID

import psycopg

from wayfair_ingest.allowlist import allowlist_catalog_row, assert_no_pii
from wayfair_ingest.client import WayfairApiError, WayfairClient
from wayfair_ingest.config import Settings
from wayfair_ingest.db import upsert_catalog_items
from wayfair_ingest.resources.base import FetchPage

CATALOG_QUERY = """
query SupplierCatalogItems($input: SupplierCatalogItemsInput!) {
  supplierCatalogItems(input: $input) {
    ... on SupplierCatalogItems {
      paginationInfo {
        page
        pageSize
        hasNextPage
        totalCount
      }
      supplier {
        supplierId
        supplierName
      }
      catalogItems {
        supplierPartNumber
        catalogItemStatus
        url
        marketContext {
          locale
          country
          brand
          channel
          segment
        }
        class {
          classId
          className
        }
        listings {
          listingId
          isLive
        }
      }
    }
    ... on SupplierCatalogItemsError {
      httpError { code message }
      internalError { code message }
    }
  }
}
"""


class CatalogResource:
    name = "catalog"

    def __init__(self, settings: Settings, client: WayfairClient) -> None:
        self._settings = settings
        self._client = client

    def iter_pages(self) -> Iterator[FetchPage]:
        page = 1
        while True:
            data = self._client.graphql(
                self._settings.catalog_graphql_url,
                CATALOG_QUERY,
                {
                    "input": {
                        "paginationOptions": {
                            "page": page,
                            "pageSize": self._settings.catalog_page_size,
                        }
                    }
                },
                extra_headers={
                    "X-SELECTED-SUPPLIER-ID": self._settings.wayfair_supplier_id,
                },
                operation="supplierCatalogItems",
            )
            result = data.get("supplierCatalogItems") or {}
            if result.get("httpError") or result.get("internalError"):
                code = (
                    (result.get("httpError") or {}).get("code")
                    or (result.get("internalError") or {}).get("code")
                    or "catalog_error"
                )
                raise WayfairApiError(f"catalog_union_error:{code}")

            supplier = result.get("supplier") or {}
            supplier_id = str(
                supplier.get("supplierId") or self._settings.wayfair_supplier_id
            )
            supplier_name = supplier.get("supplierName")
            items_out: list[dict[str, Any]] = []
            for item in result.get("catalogItems") or []:
                market = item.get("marketContext") or {}
                klass = item.get("class") or {}
                listings = item.get("listings") or []
                row = {
                    "supplier_id": supplier_id,
                    "supplier_name": supplier_name,
                    "supplier_part_number": item.get("supplierPartNumber"),
                    "catalog_item_status": item.get("catalogItemStatus"),
                    "class_id": (
                        str(klass["classId"]) if klass.get("classId") is not None else None
                    ),
                    "class_name": klass.get("className"),
                    "market_locale": market.get("locale"),
                    "market_country": market.get("country"),
                    "market_brand": market.get("brand"),
                    "market_channel": market.get("channel"),
                    "market_segment": market.get("segment"),
                    "product_url": item.get("url"),
                    "listing_ids": [
                        str(x.get("listingId"))
                        for x in listings
                        if x.get("listingId") is not None
                    ],
                    "listing_live_flags": [bool(x.get("isLive")) for x in listings],
                }
                cleaned = allowlist_catalog_row(row)
                if not cleaned.get("supplier_part_number"):
                    continue
                assert_no_pii(cleaned)
                items_out.append(cleaned)

            pagination = result.get("paginationInfo") or {}
            has_next = bool(pagination.get("hasNextPage"))
            yield FetchPage(items=items_out, page_number=page, has_next=has_next)
            if not has_next:
                break
            page += 1

    def upsert(
        self, conn: psycopg.Connection, rows: list[dict[str, Any]], *, run_id: UUID
    ) -> int:
        return upsert_catalog_items(conn, rows, run_id=run_id)
