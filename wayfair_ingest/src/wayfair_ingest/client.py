"""Shared HTTPS GraphQL client: rate limiting, retries, no payload logging."""

from __future__ import annotations

import random
import time
from typing import Any, Mapping

import httpx

from wayfair_ingest.auth import TokenProvider
from wayfair_ingest.config import Settings
from wayfair_ingest.logging_utils import get_logger, log_event

logger = get_logger(__name__)


class WayfairApiError(RuntimeError):
    def __init__(self, message: str, *, status_code: int | None = None, retryable: bool = False):
        super().__init__(message)
        self.status_code = status_code
        self.retryable = retryable


class WayfairClient:
    """TLS GraphQL POST helper shared by all resource modules."""

    def __init__(
        self,
        settings: Settings,
        token_provider: TokenProvider,
        client: httpx.Client | None = None,
    ) -> None:
        self._settings = settings
        self._tokens = token_provider
        self._client = client or httpx.Client(timeout=settings.request_timeout_sec)
        self._owns_client = client is None
        self._last_request_at = 0.0

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def graphql(
        self,
        url: str,
        query: str,
        variables: Mapping[str, Any] | None = None,
        *,
        extra_headers: Mapping[str, str] | None = None,
        operation: str = "graphql",
    ) -> dict[str, Any]:
        attempt = 0
        while True:
            attempt += 1
            self._throttle()
            headers = {
                "Authorization": f"Bearer {self._tokens.get_token()}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            }
            if extra_headers:
                headers.update(extra_headers)

            try:
                response = self._client.post(
                    url,
                    json={"query": query, "variables": dict(variables or {})},
                    headers=headers,
                )
            except httpx.TransportError as exc:
                if attempt <= self._settings.max_retries:
                    self._backoff(attempt, retry_after=None)
                    continue
                raise WayfairApiError(f"transport_error:{type(exc).__name__}", retryable=True) from exc

            if response.status_code in {429, 500, 502, 503, 504}:
                if attempt <= self._settings.max_retries:
                    retry_after = response.headers.get("Retry-After")
                    log_event(
                        logger,
                        "graphql_retry",
                        operation=operation,
                        status=response.status_code,
                        attempt=attempt,
                    )
                    self._backoff(attempt, retry_after=retry_after)
                    continue
                raise WayfairApiError(
                    f"http_{response.status_code}",
                    status_code=response.status_code,
                    retryable=True,
                )

            if response.status_code >= 400:
                raise WayfairApiError(
                    f"http_{response.status_code}",
                    status_code=response.status_code,
                    retryable=False,
                )

            payload = response.json()
            # GraphQL validation errors — not retryable; never log full payload.
            errors = payload.get("errors")
            if errors:
                codes = []
                for err in errors:
                    if isinstance(err, dict):
                        ext = err.get("extensions") or {}
                        codes.append(str(ext.get("errorType") or ext.get("classification") or "error"))
                raise WayfairApiError(f"graphql_errors:{','.join(codes) or 'unknown'}")

            data = payload.get("data")
            if not isinstance(data, dict):
                raise WayfairApiError("graphql_missing_data")
            return data

    def _throttle(self) -> None:
        elapsed = time.monotonic() - self._last_request_at
        wait = self._settings.min_request_interval_sec - elapsed
        if wait > 0:
            time.sleep(wait)
        self._last_request_at = time.monotonic()

    def _backoff(self, attempt: int, retry_after: str | None) -> None:
        if retry_after:
            try:
                time.sleep(float(retry_after))
                return
            except ValueError:
                pass
        base = min(30.0, (2 ** (attempt - 1)) * 0.5)
        time.sleep(base + random.uniform(0, 0.25))
