"""OAuth2 client-credentials token fetch. Secrets never logged."""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any

import httpx

from wayfair_ingest.config import Settings
from wayfair_ingest.logging_utils import get_logger, safe_error_summary

logger = get_logger(__name__)


class AuthError(RuntimeError):
    pass


@dataclass
class AccessToken:
    token: str
    expires_at: float  # epoch seconds

    def valid(self, skew_sec: float = 60.0) -> bool:
        return time.time() < (self.expires_at - skew_sec)


class TokenProvider:
    def __init__(self, settings: Settings, client: httpx.Client | None = None) -> None:
        self._settings = settings
        self._client = client or httpx.Client(timeout=settings.request_timeout_sec)
        self._owns_client = client is None
        self._cached: AccessToken | None = None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def get_token(self) -> str:
        if self._cached and self._cached.valid():
            return self._cached.token
        self._cached = self._fetch()
        return self._cached.token

    def _fetch(self) -> AccessToken:
        payload = {
            "grant_type": "client_credentials",
            "client_id": self._settings.wayfair_client_id,
            "client_secret": self._settings.wayfair_client_secret,
            "audience": self._settings.oauth_audience,
        }
        try:
            response = self._client.post(
                self._settings.token_url,
                json=payload,
                headers={"Content-Type": "application/json", "Accept": "application/json"},
            )
        except httpx.HTTPError as exc:
            raise AuthError(safe_error_summary(exc)) from exc

        if response.status_code >= 400:
            # Do not include response body (may echo credentials).
            raise AuthError(f"token_endpoint_http_{response.status_code}")

        data: dict[str, Any] = response.json()
        token = data.get("access_token")
        if not token or not isinstance(token, str):
            raise AuthError("token_endpoint_missing_access_token")
        expires_in = int(data.get("expires_in") or 3600)
        logger.info("oauth_token_acquired expires_in=%s", expires_in)
        return AccessToken(token=token, expires_at=time.time() + expires_in)
