"""Per-resource field allowlists. Anything not listed is dropped (PII-safe)."""

from __future__ import annotations

from typing import Any, Mapping

# Explicit deny patterns used in tests and defensive scrubbing of nested dicts.
PII_FIELD_NAMES = frozenset(
    {
        "email",
        "emails",
        "phone",
        "phone_number",
        "phonenumber",
        "customer",
        "customername",
        "customer_name",
        "customeremail",
        "customer_email",
        "customerphone",
        "customer_phone",
        "shipto",
        "ship_to",
        "shippingaddress",
        "shipping_address",
        "billingaddress",
        "billing_address",
        "address",
        "address1",
        "address2",
        "street",
        "city",
        "state",
        "zip",
        "postalcode",
        "postal_code",
        "payment",
        "paymentmethod",
        "payment_method",
        "creditcard",
        "credit_card",
        "cardnumber",
        "card_number",
        "ssn",
        "firstname",
        "first_name",
        "lastname",
        "last_name",
        "fullname",
        "full_name",
        "recipient",
        "recipientname",
        "recipient_name",
    }
)

# Catalog Read API V2 — product identity / status only (no customer data on this API).
CATALOG_ALLOWLIST = frozenset(
    {
        "supplier_part_number",
        "catalog_item_status",
        "class_id",
        "class_name",
        "market_locale",
        "market_country",
        "market_brand",
        "market_channel",
        "market_segment",
        "product_url",
        "listing_ids",
        "listing_live_flags",
        "supplier_id",
        "supplier_name",
    }
)

# InventorySummaryList — stock positions only. Warehouse street addresses are denied.
INVENTORY_ALLOWLIST = frozenset(
    {
        "supplier_id",
        "supplier_part_number",
        "sku",
        "product_name",
        "manufacturer_part_id",
        "options",
        "quantity_on_hand_total",
        "warehouse_quantities",
    }
)

INVENTORY_WAREHOUSE_ALLOWLIST = frozenset({"warehouse_id", "quantity_on_hand"})

RESOURCE_ALLOWLISTS: Mapping[str, frozenset[str]] = {
    "catalog": CATALOG_ALLOWLIST,
    "inventory": INVENTORY_ALLOWLIST,
}


def _normalize_key(key: str) -> str:
    return "".join(ch for ch in key.lower() if ch.isalnum() or ch == "_")


def is_pii_field(key: str) -> bool:
    norm = _normalize_key(key).replace("_", "")
    # Compare both underscore and compacted forms.
    candidates = {_normalize_key(key), norm, key.lower()}
    for c in candidates:
        compact = c.replace("_", "")
        if compact in PII_FIELD_NAMES or c in PII_FIELD_NAMES:
            return True
    return False


def pick_allowlisted(data: Mapping[str, Any], allowed: frozenset[str]) -> dict[str, Any]:
    """Keep only allowlisted top-level keys; drop PII-named keys even if listed by mistake."""
    out: dict[str, Any] = {}
    for key, value in data.items():
        if key not in allowed:
            continue
        if is_pii_field(key):
            continue
        out[key] = value
    return out


def scrub_nested(value: Any) -> Any:
    """Recursively drop keys that match PII field names."""
    if isinstance(value, Mapping):
        cleaned: dict[str, Any] = {}
        for k, v in value.items():
            if is_pii_field(str(k)):
                continue
            cleaned[str(k)] = scrub_nested(v)
        return cleaned
    if isinstance(value, list):
        return [scrub_nested(v) for v in value]
    return value


def allowlist_catalog_row(row: Mapping[str, Any]) -> dict[str, Any]:
    return scrub_nested(pick_allowlisted(row, CATALOG_ALLOWLIST))


def allowlist_inventory_row(row: Mapping[str, Any]) -> dict[str, Any]:
    base = pick_allowlisted(row, INVENTORY_ALLOWLIST)
    warehouses = base.get("warehouse_quantities")
    if isinstance(warehouses, list):
        cleaned_wh = []
        for entry in warehouses:
            if not isinstance(entry, Mapping):
                continue
            cleaned_wh.append(
                pick_allowlisted(dict(entry), INVENTORY_WAREHOUSE_ALLOWLIST)
            )
        base["warehouse_quantities"] = cleaned_wh
    return scrub_nested(base)


def assert_no_pii(payload: Any, path: str = "$") -> None:
    """Raise AssertionError if any PII-named key remains."""
    if isinstance(payload, Mapping):
        for k, v in payload.items():
            if is_pii_field(str(k)):
                raise AssertionError(f"PII field leaked at {path}.{k}")
            assert_no_pii(v, f"{path}.{k}")
    elif isinstance(payload, list):
        for i, v in enumerate(payload):
            assert_no_pii(v, f"{path}[{i}]")
