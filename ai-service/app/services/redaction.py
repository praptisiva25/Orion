from __future__ import annotations

import re

# Order matters: labelled secrets and identifiers are handled before generic
# contact details. Numeric candidates require labels, phone cues, or validation.
_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:one[- ]time\s+(?:password|code)|otp|pin|cvv|cvc|security\s+code)\s*(?:is\s+|:|=|#)?\s*\d{3,8}\b", re.IGNORECASE), "[AUTH_SECRET_REDACTED]"),
    (re.compile(r"\b(?:password|passphrase|passcode|secret|token|api\s+key|access\s+key)\s*(?:is\s+|:|=|#)\s*(?:\"[^\"]*\"|'[^']*'|[^\s,;]+)", re.IGNORECASE), "[AUTH_SECRET_REDACTED]"),
    (re.compile(r"\bauthorization\s*:\s*bearer\s+[A-Z0-9._~+/-]+=*", re.IGNORECASE), "[AUTH_SECRET_REDACTED]"),
    (re.compile(r"\b(?:my\s+name\s+is|customer\s+name|client\s+name|name)\s*(?:is\s+|:|=)\s*[\w][\w' -]{0,60}", re.IGNORECASE), "[PERSON_NAME_REDACTED]"),
    (re.compile(r"\b(?:aadhaar|aadhar|uidai|uid)\s*(?:number|no\.?|#)?\s*(?:is\s+|:|=|#)?\s*\d(?:[ -]?\d){11}\b", re.IGNORECASE), "[AADHAAR_REDACTED]"),
    (re.compile(r"\b(?:permanent\s+account\s+number|pan(?:\s+card)?)\s*(?:is\s+|:|=|#)?\s*[A-Z]{5}\d{4}[A-Z]\b", re.IGNORECASE), "[PAN_REDACTED]"),
    (re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b", re.IGNORECASE), "[PAN_REDACTED]"),
    (re.compile(r"\b(?:customer|client|user|member)\s*(?:id|number|no\.?|#)\s*(?:is\s+|:|=|#)?\s*[A-Z0-9-]{3,24}\b", re.IGNORECASE), "[CUSTOMER_ID_REDACTED]"),
    (re.compile(r"\b(?:passport|voter\s+id|driver'?s?\s+license|driving\s+license|tax\s+id)\s*(?:number|no\.?|#)?\s*(?:is\s+|:|=|#)?\s*[A-Z0-9-]{5,24}\b", re.IGNORECASE), "[IDENTITY_NUMBER_REDACTED]"),
    (re.compile(r"\b(?:date\s+of\s+birth|dob)\s*(?:is\s+|:|=|#)?\s*\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b", re.IGNORECASE), "[DATE_OF_BIRTH_REDACTED]"),
    (re.compile(r"\b(?:bank\s+)?(?:account\s*(?:number|no\.?|#)|acct\s*(?:number|no\.?|#)|a/c)\s*(?:is\s+|:|=|#)?\s*[\d -]{8,24}\d\b", re.IGNORECASE), "[ACCOUNT_NUMBER_REDACTED]"),
    (re.compile(r"(?<!\w)[\w.%+-]+@(?:[\w-]+\.)+[A-Z]{2,}(?![\w-])", re.IGNORECASE), "[EMAIL_REDACTED]"),
    (re.compile(r"(?:\b(?:phone|mobile|telephone|tel|contact|call|whatsapp)\s*(?:number|no\.?|is|:|=|#)?\s*\+?\d[\d ()-]{5,18}\d|(?<!\w)\+\d{1,3}[ -]?(?:\d[ ()-]?){6,13}\d)(?!\w)", re.IGNORECASE), "[PHONE_REDACTED]"),
)

_ADDRESS = re.compile(
    r"(?P<prefix>\b(?:full\s+|home\s+|residential\s+|mailing\s+)?address\s*(?:is\s+|:|=)\s*)"
    r"(?P<value>.+?)"
    r"(?=(?:(?<!\b(?:St|Rd|Dr|Ln|Ct))(?<!\bAve)(?<!\bApt)(?<!\bBlvd)[.!?]\s+[A-Za-z]|"
    r"(?:(?<=\bSt\.)|(?<=\bRd\.)|(?<=\bDr\.)|(?<=\bLn\.)|(?<=\bCt\.)|"
    r"(?<=\bAve\.)|(?<=\bApt\.)|(?<=\bBlvd\.))\s+"
    r"(?=(?:I|My|We|Our|The|This|That|Your|A|An|It|After|Since|But|However|Card|Payment|Transfer|Transaction|UPI|ATM|Failed|Unable|Please)\b)|"
    r"[;\r\n]|$))",
    re.IGNORECASE,
)


def _luhn(value: str) -> bool:
    digits = [int(char) for char in value if char.isdigit()]
    if not 13 <= len(digits) <= 19 or len(set(digits)) == 1:
        return False
    total = 0
    for index, digit in enumerate(reversed(digits)):
        if index % 2:
            digit *= 2
            if digit > 9:
                digit -= 9
        total += digit
    return total % 10 == 0


_PHONE_CANDIDATE = re.compile(r"(?<!\w)(?P<value>\+?\d[\d ()-]{5,20}\d)(?!\w)")
_PHONE_CUE = re.compile(r"\b(?:phone|mobile|telephone|tel|contact|call|whatsapp)\b", re.IGNORECASE)
_NON_PHONE_CONTEXT = re.compile(r"\b(?:transaction|txn|reference|ref|amount|balance|date|interest|rate|ticket|case|receipt|invoice)\b", re.IGNORECASE)
_CURRENCY_CONTEXT = re.compile(r"(?:\b(?:INR|Rs\.?|USD|EUR|GBP)\s*|[₹$€£]\s*)$", re.IGNORECASE)


def _redact_phone(match: re.Match[str], text: str) -> str:
    value = match.group("value")
    digits = "".join(char for char in value if char.isdigit())
    before = text[max(0, match.start() - 40):match.start()]
    after = text[match.end():match.end() + 20]
    cued = bool(_PHONE_CUE.search(before) or _PHONE_CUE.search(after))
    likely_format = value.startswith("+") or digits.startswith("00") or (
        len(digits) == 10 and digits[0] in "6789"
    ) or (len(digits) == 11 and digits[0] == "0" and digits[1] in "6789") or (
        len(digits) == 12 and digits.startswith("91") and digits[2] in "6789"
    )
    if not 7 <= len(digits) <= 15 or (not cued and not likely_format):
        return value
    if not cued and (_NON_PHONE_CONTEXT.search(before) or _CURRENCY_CONTEXT.search(before)):
        return value
    return "[PHONE_REDACTED]"


def redact_sensitive_text(value: str) -> str:
    """Redact common personal and authentication data without masking ordinary amounts/dates."""
    if not isinstance(value, str):
        raise ValueError("AI input sanitization failed")
    sanitized = _ADDRESS.sub(lambda match: match.group("prefix") + "[ADDRESS_REDACTED]", value)
    for pattern, replacement in _PATTERNS:
        sanitized = pattern.sub(replacement, sanitized)
    sanitized = re.sub(r"(?<!\w)(?:\d[ -]?){12,18}\d(?!\w)",
                       lambda match: "[CARD_NUMBER_REDACTED]" if _luhn(match.group()) else match.group(), sanitized)
    sanitized = _PHONE_CANDIDATE.sub(lambda match: _redact_phone(match, sanitized), sanitized)
    return sanitized
