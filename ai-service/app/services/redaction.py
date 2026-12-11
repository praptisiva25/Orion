from __future__ import annotations

import re


class RedactionError(RuntimeError):
    """Raised when sensitive text cannot be safely sanitized."""


# Ordered from specific identifiers to broad numeric/credential patterns.
_SENSITIVE_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    # Indian identity and banking identifiers.
    (re.compile(r"(?<![A-Z0-9])[A-Z]{5}[0-9]{4}[A-Z](?![A-Z0-9])", re.IGNORECASE), "[REDACTED PAN]"),
    (re.compile(r"(?<!\d)(?:\d{4}[ -]?){2}\d{4}(?!\d)"), "[REDACTED AADHAAR OR ID NUMBER]"),
    (re.compile(r"\b[A-Z]{4}0[A-Z0-9]{6}\b", re.IGNORECASE), "[REDACTED IFSC]"),
    # Payment card numbers, including common space/hyphen groupings.
    (re.compile(r"(?<!\d)(?:\d[ -]?){13,19}(?!\d)"), "[REDACTED CARD OR ACCOUNT NUMBER]"),
    # Email and phone identifiers.
    (re.compile(r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b"), "[REDACTED EMAIL]"),
    # Explicitly labelled account identifiers, including alphanumeric account IDs.
    (re.compile(r"\b(account|acct|card)\s*(?:number|no\.?|#|:|=)\s*[A-Z0-9-]{5,}", re.IGNORECASE), r"\1 [REDACTED]"),
    (re.compile(r"(?<!\w)(?:\+?\d[\d ()-]{7,}\d)(?!\w)"), "[REDACTED PHONE OR NUMBER]"),
    # Natural-language name introductions and labelled personal details.
    (re.compile(r"(?i:(my name is|customer name is|account holder name is))\s+[A-Z][a-zA-Z'’\-]*(?:\s+[A-Z][a-zA-Z'’\-]*){0,2}"), r"\1 [REDACTED NAME]"),
    (re.compile(r"\b(customer|account holder|cardholder)\s+name\s*[:=]\s*[^,;\n]+", re.IGNORECASE), r"\1 name: [REDACTED NAME]"),
    (re.compile(r"\b(address|residential address|mailing address)\s*[:=]\s*[^;\n]+", re.IGNORECASE), r"\1: [REDACTED ADDRESS]"),
    (re.compile(r"\b(date of birth|dob)\s*[:=]\s*[^,;\n]+", re.IGNORECASE), r"\1: [REDACTED DATE]"),
    # Secrets and authentication material.
    (re.compile(
        r"\b(password|passcode|otp|pin|cvv|cvc|secret|token|api\s+key|access\s+key|security\s+code|authorization)\s*(?::|=|#|is)?\s*(?:bearer\s+)?[^\s,;]+",
        re.IGNORECASE,
    ), r"\1 [REDACTED]"),
    (re.compile(r"\bBearer\s+[A-Za-z0-9._~+/=-]{12,}", re.IGNORECASE), "Bearer [REDACTED]"),
)


def redact_sensitive_text(value: str) -> str:
    """Redact common banking PII and secrets before any model or embedding call.

    This is a defense-in-depth filter, not a guarantee that every possible PII
    format can be detected. Invalid input or a redaction failure is fail-closed.
    """
    if not isinstance(value, str):
        raise RedactionError("Sensitive text must be a string.")

    try:
        sanitized = value
        for pattern, replacement in _SENSITIVE_PATTERNS:
            sanitized = pattern.sub(replacement, sanitized)
        return sanitized
    except Exception as exc:
        raise RedactionError("Sensitive text could not be safely redacted.") from exc
