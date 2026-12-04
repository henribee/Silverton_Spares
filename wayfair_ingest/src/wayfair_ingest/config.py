"""Configuration from environment variables only. Never hard-code secrets."""

from __future__ import annotations

import os
from dataclasses import dataclass


class ConfigError(ValueError):
    pass


def _require(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise ConfigError(f"Missing required environment variable: {name}")
    return value


def _optional(name: str, default: str) -> str:
    return os.environ.get(name, default).strip() or default


@dataclass(frozen=True)
class Settings:
    """Runtime settings. Secrets come from env / secrets manager injection."""

    wayfair_client_id: str
    wayfair_client_secret: str
    wayfair_supplier_id: str
    wayfair_environment: str  # sandbox | production
    database_url: str
    token_url: str
    catalog_graphql_url: str
    inventory_graphql_url: str
    oauth_audience: str
    request_timeout_sec: float
    min_request_interval_sec: float
    max_retries: int
    catalog_page_size: int
    inventory_page_size: int

    @classmethod
    def from_env(cls) -> "Settings":
        env = _optional("WAYFAIR_ENVIRONMENT", "sandbox").lower()
        if env not in {"sandbox", "production"}:
            raise ConfigError("WAYFAIR_ENVIRONMENT must be 'sandbox' or 'production'")

        if env == "sandbox":
            default_catalog = (
                "https://api.wayfair.io/sandbox/v1/product-catalog-api/graphql"
            )
            default_inventory = (
                "https://api.wayfair.io/sandbox/v1/supplier-order-api/graphql"
            )
        else:
            default_catalog = "https://api.wayfair.io/product-catalog-api/graphql"
            default_inventory = "https://api.wayfair.io/v1/supplier-order-api/graphql"

        page_size = int(_optional("WAYFAIR_CATALOG_PAGE_SIZE", "30"))
        if page_size < 1 or page_size > 30:
            raise ConfigError("WAYFAIR_CATALOG_PAGE_SIZE must be 1..30")

        inv_page = int(_optional("WAYFAIR_INVENTORY_PAGE_SIZE", "100"))
        if inv_page < 1 or inv_page > 100:
            raise ConfigError("WAYFAIR_INVENTORY_PAGE_SIZE must be 1..100")

        return cls(
            wayfair_client_id=_require("WAYFAIR_CLIENT_ID"),
            wayfair_client_secret=_require("WAYFAIR_CLIENT_SECRET"),
            wayfair_supplier_id=_require("WAYFAIR_SUPPLIER_ID"),
            wayfair_environment=env,
            database_url=_require("DATABASE_URL"),
            token_url=_optional(
                "WAYFAIR_TOKEN_URL", "https://sso.auth.wayfair.com/oauth/token"
            ),
            catalog_graphql_url=_optional("WAYFAIR_CATALOG_GRAPHQL_URL", default_catalog),
            inventory_graphql_url=_optional(
                "WAYFAIR_INVENTORY_GRAPHQL_URL", default_inventory
            ),
            oauth_audience=_optional("WAYFAIR_OAUTH_AUDIENCE", "https://api.wayfair.com/"),
            request_timeout_sec=float(_optional("WAYFAIR_HTTP_TIMEOUT_SEC", "30")),
            min_request_interval_sec=float(
                _optional("WAYFAIR_MIN_REQUEST_INTERVAL_SEC", "0.35")
            ),
            max_retries=int(_optional("WAYFAIR_MAX_RETRIES", "5")),
            catalog_page_size=page_size,
            inventory_page_size=inv_page,
        )
