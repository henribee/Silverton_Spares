"""Prove allowlists drop customer/PII fields for every resource shape we stage."""

from __future__ import annotations

import pytest

from wayfair_ingest.allowlist import (
    CATALOG_ALLOWLIST,
    INVENTORY_ALLOWLIST,
    PII_FIELD_NAMES,
    allowlist_catalog_row,
    allowlist_inventory_row,
    assert_no_pii,
    is_pii_field,
)


def test_pii_field_detector_covers_common_customer_keys() -> None:
    for key in (
        "email",
        "customerEmail",
        "phone_number",
        "shipTo",
        "shipping_address",
        "billingAddress",
        "paymentMethod",
        "credit_card",
        "first_name",
        "recipient_name",
    ):
        assert is_pii_field(key), key


def test_catalog_allowlist_drops_injected_pii() -> None:
    dirty = {
        "supplier_id": "2603",
        "supplier_part_number": "PART-A",
        "catalog_item_status": "LIVE",
        "class_id": "3",
        "class_name": "Accent Chairs",
        "email": "customer@example.com",
        "customer_name": "Jane Doe",
        "ship_to": {"address1": "1 Main"},
        "phone": "555-0100",
        "not_on_allowlist": "drop-me",
    }
    cleaned = allowlist_catalog_row(dirty)
    assert_no_pii(cleaned)
    assert "email" not in cleaned
    assert "customer_name" not in cleaned
    assert "ship_to" not in cleaned
    assert "phone" not in cleaned
    assert "not_on_allowlist" not in cleaned
    assert cleaned["supplier_part_number"] == "PART-A"
    assert set(cleaned).issubset(CATALOG_ALLOWLIST)


def test_inventory_allowlist_strips_warehouse_address_and_customer() -> None:
    dirty = {
        "supplier_id": "2603",
        "supplier_part_number": "PART-A",
        "sku": "SKU-1",
        "product_name": "Chair",
        "quantity_on_hand_total": 5,
        "warehouse_quantities": [
            {
                "warehouse_id": "WH-1",
                "quantity_on_hand": 5,
                "address": "99 Industrial",
                "phone": "555-0199",
                "city": "Boston",
            }
        ],
        "customer": {"name": "Nope", "email": "x@y.com"},
        "shipping_address": {"address1": "leak"},
    }
    cleaned = allowlist_inventory_row(dirty)
    assert_no_pii(cleaned)
    assert "customer" not in cleaned
    assert "shipping_address" not in cleaned
    wh = cleaned["warehouse_quantities"][0]
    assert set(wh.keys()) <= {"warehouse_id", "quantity_on_hand"}
    assert "address" not in wh
    assert "phone" not in wh
    assert set(cleaned).issubset(INVENTORY_ALLOWLIST)


def test_assert_no_pii_raises_on_leak() -> None:
    with pytest.raises(AssertionError, match="PII field leaked"):
        assert_no_pii({"supplier_part_number": "A", "email": "a@b.com"})


def test_deny_list_is_non_empty() -> None:
    assert len(PII_FIELD_NAMES) >= 20
