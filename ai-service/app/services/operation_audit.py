from __future__ import annotations

import logging
import re
import uuid
from datetime import UTC, datetime

from fastapi import Request

from app.core.config import get_settings

logger = logging.getLogger("app.ai_operation_audit")
_OPERATION_ID = re.compile(r"^[a-fA-F0-9]{32}$")


def _safe_label(value: object, fallback: str = "unknown", limit: int = 200) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._:-]", "_", str(value))[:limit]
    return cleaned or fallback


def log_ai_operation(
    request: Request,
    *,
    operation: str,
    ticket_id: int | None,
    outcome: str,
    stage: str,
    safety_outcome: str = "unavailable",
    safety_reason: str = "unavailable",
    verification_outcome: str = "not_run",
    evidence_ids: list[str] | None = None,
    model_version: str | None = None,
) -> None:
    """Emit only bounded identifiers/status metadata; never include content or exception text."""
    headers = getattr(request, "headers", {})
    operation_id = headers.get("x-orion-operation-id", "")
    if not _OPERATION_ID.fullmatch(operation_id):
        operation_id = uuid.uuid4().hex
    try:
        model = _safe_label(get_settings().groq_model, limit=100)
    except RuntimeError:
        model = "unavailable"
    safe_ids = sorted({_safe_label(value) for value in (evidence_ids or []) if value})[:10]
    embedding_model = getattr(getattr(request.app.state, "embedding_provider", None), "model_id", "unavailable")
    embedding_version = getattr(getattr(request.app.state, "embedding_provider", None), "model_version", "unavailable")
    logger.info(
        "AI operation audit; operation_id=%s ticket_id=%s operation=%s timestamp=%s "
        "provider=groq model=%s model_version=%s outcome=%s stage=%s "
        "safety_outcome=%s safety_reason=%s verification=%s embedding_model=%s "
        "embedding_version=%s evidence_ids=%s",
        operation_id, ticket_id, operation, datetime.now(UTC).isoformat(), model,
        _safe_label(model_version or "provider_managed", limit=100),
        _safe_label(outcome, limit=40), _safe_label(stage, limit=80),
        _safe_label(safety_outcome, limit=40), _safe_label(safety_reason, limit=48),
        _safe_label(verification_outcome, limit=40), _safe_label(embedding_model, limit=100),
        _safe_label(embedding_version, limit=100), ",".join(safe_ids),
    )
