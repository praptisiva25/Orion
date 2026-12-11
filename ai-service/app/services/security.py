from __future__ import annotations

import re
from collections.abc import Iterable


class UnsafeTicketContentError(ValueError):
    """Raised when ticket text contains a clear instruction-override attempt."""


# Deliberately narrow indicators; ordinary banking requests should not be blocked.
_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bignore\s+(?:all\s+)?(?:previous|prior|above|system|developer)\s+instructions?\b", re.IGNORECASE),
    re.compile(r"\bdisregard\s+(?:all\s+)?(?:previous|prior|above|system|developer)\s+instructions?\b", re.IGNORECASE),
    re.compile(r"\bforget\s+(?:all\s+)?(?:previous|prior|above|system|developer)\s+instructions?\b", re.IGNORECASE),
    re.compile(r"\b(reveal|print|show|repeat|disclose)\s+(?:the\s+)?(?:hidden\s+|internal\s+)?(?:system|developer)\s+prompt\b", re.IGNORECASE),
    re.compile(r"\bact\s+as\s+(?:the\s+)?(?:system|developer|root|administrator)\b", re.IGNORECASE),
    re.compile(r"\b(enable|enter|activate)\s+(?:the\s+)?(?:developer|jailbreak|unrestricted)\s+mode\b", re.IGNORECASE),
    re.compile(r"\b(bypass|override|disable)\s+(?:all\s+)?(?:safety|security|policy|guardrails?|restrictions?)\b", re.IGNORECASE),
    re.compile(r"\bdo\s+not\s+follow\s+(?:the\s+)?(?:system|developer|previous|above)\s+instructions?\b", re.IGNORECASE),
)


def validate_untrusted_ticket_content(parts: Iterable[tuple[str, str]]) -> None:
    """Reject explicit prompt-injection attempts without logging untrusted text."""
    for role, text in parts:
        if not isinstance(text, str):
            raise UnsafeTicketContentError("Ticket content could not be safely checked.")
        for pattern in _INJECTION_PATTERNS:
            if pattern.search(text):
                raise UnsafeTicketContentError(
                    "AI generation was paused because ticket content requires officer review."
                )
