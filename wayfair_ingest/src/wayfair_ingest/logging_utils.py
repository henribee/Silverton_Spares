"""Logging helpers that never emit secrets or raw API payloads."""

from __future__ import annotations

import logging
import re
from typing import Any

SECRET_PATTERNS = (
    (
        re.compile(r"(?i)\bauthorization\s*[:=]\s*bearer\s+\S+"),
        "Authorization=Bearer [REDACTED]",
    ),
    (
        re.compile(r"(?i)\bbearer\s+[a-z0-9._\-+/=]+"),
        "Bearer [REDACTED]",
    ),
    (
        re.compile(r"(?i)\b(client_secret|password|api[_-]?key)\b\s*[:=]\s*\S+"),
        r"\1=[REDACTED]",
    ),
)


def get_logger(name: str = "wayfair_ingest") -> logging.Logger:
    logger = logging.getLogger(name)
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s")
        )
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
    return logger


def sanitize_message(message: str) -> str:
    redacted = message
    for pattern, repl in SECRET_PATTERNS:
        redacted = pattern.sub(repl, redacted)
    return redacted


def safe_error_summary(exc: BaseException, *, max_len: int = 500) -> str:
    """Human-readable error without response bodies or credentials."""
    text = f"{type(exc).__name__}: {exc}"
    text = sanitize_message(text)
    if len(text) > max_len:
        return text[: max_len - 3] + "..."
    return text


def log_event(logger: logging.Logger, event: str, **fields: Any) -> None:
    """Structured-ish log line with allowlisted scalar fields only."""
    parts = [event]
    for key, value in fields.items():
        if value is None:
            continue
        if isinstance(value, (str, int, float, bool)):
            parts.append(f"{key}={sanitize_message(str(value))}")
    logger.info(" ".join(parts))
