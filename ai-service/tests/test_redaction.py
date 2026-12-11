import pytest

from app.services.redaction import RedactionError, redact_sensitive_text


@pytest.mark.parametrize(
    ("source", "expected_marker"),
    [
        ("PAN ABCDE1234F", "[REDACTED PAN]"),
        ("Aadhaar 1234 5678 9012", "[REDACTED AADHAAR OR ID NUMBER]"),
        ("Email user@example.com", "[REDACTED EMAIL]"),
        ("Call +91 98765 43210", "[REDACTED PHONE OR NUMBER]"),
        ("Account number: 123456789012", "[REDACTED]"),
        ("OTP: 482913", "[REDACTED]"),
        ("address: 12 Example Street, Chennai", "[REDACTED ADDRESS]"),
        ("customer name: Example Person", "customer name: [REDACTED NAME]"),
        ("My name is Rahul Sharma. I need help.", "My name is [REDACTED NAME]"),
        ("My name is Test Customer and I cannot view a transaction.", "My name is [REDACTED NAME]"),
        ("Account holder name is Priya Nair.", "Account holder name is [REDACTED NAME]"),
        ("DOB: 15/05/2003", "[REDACTED DATE]"),
        ("Authorization: Bearer abcdefghijklmnop", "[REDACTED]"),
    ],
)
def test_redacts_common_banking_pii_and_secrets(source: str, expected_marker: str) -> None:
    assert expected_marker in redact_sensitive_text(source)


def test_preserves_non_sensitive_text() -> None:
    text = "The customer cannot see a recent payment in the transaction history."
    assert redact_sensitive_text(text) == text


def test_rejects_non_string_input_closed() -> None:
    with pytest.raises(RedactionError):
        redact_sensitive_text(None)  # type: ignore[arg-type]
