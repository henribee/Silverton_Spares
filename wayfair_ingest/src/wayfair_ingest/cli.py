"""CLI entrypoint: wayfair-ingest catalog|inventory|all."""

from __future__ import annotations

import argparse
import sys

from dotenv import load_dotenv

from wayfair_ingest.config import ConfigError, Settings
from wayfair_ingest.logging_utils import get_logger, log_event
from wayfair_ingest.pipeline import run_resource
from wayfair_ingest.resources import RESOURCES

logger = get_logger(__name__)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="wayfair-ingest",
        description="Pull Wayfair Partner API resources into Postgres staging tables.",
    )
    parser.add_argument(
        "resource",
        choices=[*sorted(RESOURCES), "all"],
        help="Resource module to ingest (extendable).",
    )
    parser.add_argument(
        "--env-file",
        default=".env",
        help="Optional dotenv path (default: .env). Secrets must not be committed.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    load_dotenv(args.env_file)

    try:
        settings = Settings.from_env()
    except ConfigError as exc:
        logger.error("config_error detail=%s", exc)
        return 2

    targets = sorted(RESOURCES) if args.resource == "all" else [args.resource]
    exit_code = 0
    for name in targets:
        result = run_resource(settings, name)
        log_event(
            logger,
            "run_finished",
            resource=result.resource,
            status=result.status,
            pages=result.pages_fetched,
            rows=result.rows_upserted,
            error=result.error_summary,
        )
        if result.status != "succeeded":
            exit_code = 1
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
