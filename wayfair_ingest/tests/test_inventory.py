from __future__ import annotations

import httpx
import respx

from wayfair_ingest.allowlist import assert_no_pii
from wayfair_ingest.auth import TokenProvider
from wayfair_ingest.client import WayfairClient
from wayfair_ingest.config import Settings
from wayfair_ingest.resources.inventory import InventoryResource


@respx.mock
def test_inventory_allowlists_and_drops_warehouse_pii(
    settings: Settings, load_fixture
) -> None:
    respx.post(settings.token_url).mock(
        return_value=httpx.Response(200, json=load_fixture("token.json"))
    )
    inv = respx.post(settings.inventory_graphql_url).mock(
        return_value=httpx.Response(200, json=load_fixture("inventory_page.json"))
    )

    tokens = TokenProvider(settings, client=httpx.Client())
    client = WayfairClient(settings, tokens, client=httpx.Client())
    resource = InventoryResource(settings, client)

    pages = list(resource.iter_pages())
    assert len(pages) == 1
    assert pages[0].has_next is False
    row = pages[0].items[0]
    assert_no_pii(row)
    assert row["supplier_part_number"] == "PART-A"
    assert row["quantity_on_hand_total"] == 12
    assert row["warehouse_quantities"] == [
        {"warehouse_id": "WH-1", "quantity_on_hand": 12}
    ]
    assert "customer" not in row
    assert "address" not in str(row)

    assert inv.called
    tokens.close()
    client.close()
