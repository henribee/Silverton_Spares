"""Shared resource contract for future modules (orders, shipments, reports, …)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterator, Protocol

from wayfair_ingest.client import WayfairClient
from wayfair_ingest.config import Settings


@dataclass
class FetchPage:
    items: list[dict[str, Any]]
    page_number: int
    has_next: bool
    cursor: str | None = None


class Resource(Protocol):
    name: str

    def __init__(self, settings: Settings, client: WayfairClient) -> None: ...

    def iter_pages(self) -> Iterator[FetchPage]:
        """Yield allowlisted rows page by page (pagination + API-specific parsing)."""

    def upsert(self, conn: Any, rows: list[dict[str, Any]], *, run_id: Any) -> int:
        """Persist a page via parameterized SQL."""
