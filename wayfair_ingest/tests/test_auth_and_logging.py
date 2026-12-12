from __future__ import annotations

import httpx
import pytest
import respx

from wayfair_ingest.auth import AuthError, TokenProvider
from wayfair_ingest.config import Settings
from wayfair_ingest.logging_utils import safe_error_summary, sanitize_message


@respx.mock
def test_token_fetch_does_not_raise_body_on_failure(settings: Settings) -> None:
    respx.post(settings.token_url).mock(
        return_value=httpx.Response(
            401, json={"error": "invalid_client", "client_secret": "super-secret"}
        )
    )
    tokens = TokenProvider(settings, client=httpx.Client())
    with pytest.raises(AuthError) as exc:
        tokens.get_token()
    assert "super-secret" not in str(exc.value)
    assert "401" in str(exc.value)
    tokens.close()


def test_sanitize_redacts_bearer_and_secrets() -> None:
    msg = "Authorization: Bearer abc.def.ghi client_secret=hunter2"
    redacted = sanitize_message(msg)
    assert "hunter2" not in redacted
    assert "abc.def.ghi" not in redacted
    assert "REDACTED" in redacted


def test_safe_error_summary_truncates() -> None:
    exc = RuntimeError("x" * 2000)
    summary = safe_error_summary(exc, max_len=80)
    assert len(summary) <= 80
