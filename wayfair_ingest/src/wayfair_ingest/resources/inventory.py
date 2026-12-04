"""Inventory on-hand summaries (InventorySummaryList) — pull path.

Note: Dropship inventory feeds are primarily write (TRUE_UP / DIFFERENTIAL).
This module uses the documented InventorySummaryList read query for CastleGate /
inventory visibility. Exact production field shapes can vary by supplier program;
allowlisting drops anything unexpected.
"""

from __future__ import annotations

from typing import Any, Iterator
from uuid import UUID

import psycopg

from wayfair_ingest.allowlist import allowlist_inventory_row, assert_no_pii
from wayfair_ingest.client import WayfairApiError, WayfairClient
from wayfair_ingest.config import Settings
from wayfair_ingest.db import upsert_inventory_summaries
from wayfair_ingest.resources.base import FetchPage

# Field selection intentionally narrow — no warehouse street addresses.
INVENTORY_QUERY = """
query InventorySummaryList(
  $supplierId: String!
  $limit: Int
  $cursor: String
) {
  InventorySummaryList(
    supplierId: $supplierId
    limit: $limit
    cursor: $cursor
  ) {
    next_cursor
    nodes {
      supplierPartNumber
      sku
      productName
      manufacturerPartId
      options
      inventoryPosition {
        totalQuantityOnHand
        warehouses {
          warehouseId
          quantityOnHand
        }
      }
    }
  }
}
"""


def _parse_nodes(supplier_id: str, nodes: list[Any]) -> list[dict[str, Any]]:
    items_out: list[dict[str, Any]] = []
    for node in nodes:
        if not isinstance(node, dict):
            continue
        position = node.get("inventoryPosition") or {}
        warehouses_raw = position.get("warehouses") or []
        warehouse_quantities = []
        for wh in warehouses_raw:
            if not isinstance(wh, dict):
                continue
            warehouse_quantities.append(
                {
                    "warehouse_id": (
                        str(wh["warehouseId"]) if wh.get("warehouseId") is not None else None
                    ),
                    "quantity_on_hand": wh.get("quantityOnHand"),
                }
            )
        row = {
            "supplier_id": supplier_id,
            "supplier_part_number": node.get("supplierPartNumber"),
            "sku": node.get("sku"),
            "product_name": node.get("productName"),
            "manufacturer_part_id": (
                str(node["manufacturerPartId"])
                if node.get("manufacturerPartId") is not None
                else None
            ),
            "options": node.get("options"),
            "quantity_on_hand_total": position.get("totalQuantityOnHand"),
            "warehouse_quantities": warehouse_quantities,
        }
        cleaned = allowlist_inventory_row(row)
        if not cleaned.get("supplier_part_number"):
            continue
        assert_no_pii(cleaned)
        items_out.append(cleaned)
    return items_out


class InventoryResource:
    name = "inventory"

    def __init__(self, settings: Settings, client: WayfairClient) -> None:
        self._settings = settings
        self._client = client

    def iter_pages(self) -> Iterator[FetchPage]:
        cursor: str | None = None
        page = 1
        supplier_id = self._settings.wayfair_supplier_id
        while True:
            variables: dict[str, Any] = {
                "supplierId": supplier_id,
                "limit": self._settings.inventory_page_size,
            }
            if cursor:
                variables["cursor"] = cursor

            data = self._client.graphql(
                self._settings.inventory_graphql_url,
                INVENTORY_QUERY,
                variables,
                extra_headers={"X-SELECTED-SUPPLIER-ID": supplier_id},
                operation="InventorySummaryList",
            )
            result = data.get("InventorySummaryList")
            if result is None:
                raise WayfairApiError("inventory_missing_result")

            # Support both {nodes, next_cursor} and a bare list response shapes.
            if isinstance(result, list):
                nodes = result
                next_cursor = None
            elif isinstance(result, dict):
                nodes = result.get("nodes") or result.get("inventorySummaries") or []
                next_cursor = result.get("next_cursor") or result.get("nextCursor")
            else:
                raise WayfairApiError("inventory_unexpected_shape")

            items_out = _parse_nodes(supplier_id, list(nodes))
            has_next = bool(next_cursor)
            yield FetchPage(
                items=items_out,
                page_number=page,
                has_next=has_next,
                cursor=next_cursor,
            )
            if not has_next:
                break
            cursor = str(next_cursor)
            page += 1

    def upsert(
        self, conn: psycopg.Connection, rows: list[dict[str, Any]], *, run_id: UUID
    ) -> int:
        return upsert_inventory_summaries(conn, rows, run_id=run_id)
