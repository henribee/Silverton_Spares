from __future__ import annotations

import httpx
import respx

from wayfair_ingest.allowlist import assert_no_pii
from wayfair_ingest.auth import TokenProvider
from wayfair_ingest.client import WayfairClient
from wayfair_ingest.config import Settings
from wayfair_ingest.resources.catalog import CatalogResource


@respx.mock
def test_catalog_paginates_and_allowlists(settings: Settings, load_fixture) -> None:
    token_route = respx.post(settings.token_url).mock(
        return_value=httpx.Response(200, json=load_fixture("token.json"))
    )
    page1 = respx.post(settings.catalog_graphql_url).mock(
        side_effect=[
            httpx.Response(200, json=load_fixture("catalog_page1.json")),
            httpx.Response(200, json=load_fixture("catalog_page2.json")),
        ]
    )

    tokens = TokenProvider(settings, client=httpx.Client())
    client = WayfairClient(settings, tokens, client=httpx.Client())
    resource = CatalogResource(settings, client)

    pages = list(resource.iter_pages())
    assert len(pages) == 2
    assert pages[0].has_next is True
    assert pages[1].has_next is False
    assert pages[0].items[0]["supplier_part_number"] == "PART-A"
    assert pages[1].items[0]["supplier_part_number"] == "PART-B"

    for page in pages:
        for row in page.items:
            assert_no_pii(row)
            assert "email" not in row
            assert "customerEmail" not in row
            assert "shipTo" not in row
            assert "ship_to" not in row

    assert token_route.called
    assert page1.call_count == 2
    # Ensure supplier header was sent and Authorization present (value not asserted in logs).
    req = page1.calls[0].request
    assert req.headers["X-SELECTED-SUPPLIER-ID"] == "2603"
    assert req.headers["Authorization"].startswith("Bearer ")

    tokens.close()
    client.close()
