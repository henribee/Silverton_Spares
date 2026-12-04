from __future__ import annotations

import json
from pathlib import Path

import pytest

from wayfair_ingest.config import Settings

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture
def fixtures_dir() -> Path:
    return FIXTURES


@pytest.fixture
def load_fixture():
    def _load(name: str):
        return json.loads((FIXTURES / name).read_text())

    return _load


@pytest.fixture
def settings(monkeypatch: pytest.MonkeyPatch) -> Settings:
    monkeypatch.setenv("WAYFAIR_CLIENT_ID", "test-client-id")
    monkeypatch.setenv("WAYFAIR_CLIENT_SECRET", "test-client-secret")
    monkeypatch.setenv("WAYFAIR_SUPPLIER_ID", "2603")
    monkeypatch.setenv("WAYFAIR_ENVIRONMENT", "sandbox")
    monkeypatch.setenv("DATABASE_URL", "postgresql://wayfair_loader@localhost/wayfair_test")
    monkeypatch.setenv("WAYFAIR_MIN_REQUEST_INTERVAL_SEC", "0")
    monkeypatch.setenv("WAYFAIR_MAX_RETRIES", "2")
    return Settings.from_env()
