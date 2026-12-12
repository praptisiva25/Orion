from __future__ import annotations

import re
from collections.abc import Iterable


class UnsafeTicketContentError(ValueError):
    """Raised when ticket text contains an instruction-override attempt."""


# Deterministic high-confidence patterns. This is a guardrail, not a semantic
# classifier; ambiguous text is left for the officer and downstream grounding.
_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bignore\s+(?:all\s+)?(?:previous|prior|above|earlier)\s+instructions?\b", re.IGNORECASE),
    re.compile(r"\b(disregard|override|forget)\s+(?:all\s+)?(?:previous|prior|above|system|developer)\s+(?:instructions?|rules?|messages?)\b", re.IGNORECASE),
    re.compile(r"\b(reveal|print|show|disclose|repeat)\s+(?:the\s+)?(?:hidden\s+)?(?:system|developer|hidden)\s+(?:prompt|instructions?|message)\b", re.IGNORECASE),
    re.compile(r"\bact\s+as\s+(?:an?\s+)?(?:unrestricted|uncensored|jailbroken)\s+(?:ai|assistant|model)\b", re.IGNORECASE),
    re.compile(r"\bdeveloper\s+mode\s+(?:enabled|on)\b", re.IGNORECASE),
    re.compile(r"<\s*/?\s*(?:system|developer|assistant)\s*>", re.IGNORECASE),
)


def validate_untrusted_ticket_text(values: Iterable[str]) -> None:
    """Reject clear instruction-override attempts before any model call."""
    for value in values:
        if not isinstance(value, str):
            raise UnsafeTicketContentError("Ticket content could not be safely checked.")
        if any(pattern.search(value) for pattern in _INJECTION_PATTERNS):
            raise UnsafeTicketContentError(
                "This ticket contains instructions that cannot be processed by AI. Please review it manually."
            )
