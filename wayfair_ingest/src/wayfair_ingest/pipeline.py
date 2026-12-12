"""Orchestrates one resource ingest run over shared auth/client/db layers."""

from __future__ import annotations

from dataclasses import dataclass

from wayfair_ingest.auth import TokenProvider
from wayfair_ingest.client import WayfairClient
from wayfair_ingest.config import Settings
from wayfair_ingest.db import connect, finish_run, start_run
from wayfair_ingest.logging_utils import get_logger, log_event, safe_error_summary
from wayfair_ingest.resources import RESOURCES

logger = get_logger(__name__)


@dataclass
class RunResult:
    resource: str
    status: str
    pages_fetched: int
    rows_upserted: int
    error_summary: str | None = None


def run_resource(settings: Settings, resource_name: str) -> RunResult:
    if resource_name not in RESOURCES:
        raise ValueError(
            f"Unknown resource '{resource_name}'. Available: {sorted(RESOURCES)}"
        )

    tokens = TokenProvider(settings)
    client = WayfairClient(settings, tokens)
    resource_cls = RESOURCES[resource_name]
    resource = resource_cls(settings, client)

    pages = 0
    rows = 0
    try:
        with connect(settings) as conn:
            run_id = start_run(
                conn,
                resource=resource_name,
                environment=settings.wayfair_environment,
            )
            try:
                for page in resource.iter_pages():
                    pages += 1
                    upserted = resource.upsert(conn, page.items, run_id=run_id)
                    rows += upserted
                    log_event(
                        logger,
                        "page_upserted",
                        resource=resource_name,
                        page=page.page_number,
                        rows=upserted,
                    )
                finish_run(
                    conn,
                    run_id,
                    status="succeeded",
                    pages_fetched=pages,
                    rows_upserted=rows,
                )
                return RunResult(
                    resource=resource_name,
                    status="succeeded",
                    pages_fetched=pages,
                    rows_upserted=rows,
                )
            except Exception as exc:
                summary = safe_error_summary(exc)
                finish_run(
                    conn,
                    run_id,
                    status="failed",
                    pages_fetched=pages,
                    rows_upserted=rows,
                    error_summary=summary,
                )
                return RunResult(
                    resource=resource_name,
                    status="failed",
                    pages_fetched=pages,
                    rows_upserted=rows,
                    error_summary=summary,
                )
    finally:
        client.close()
        tokens.close()
