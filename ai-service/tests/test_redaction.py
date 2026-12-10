import asyncio

import pytest

from app.api.routes.sentiment import analyze_sentiment
from app.schemas.sentiment import SentimentRequest
from app.schemas.tickets import ConversationMessage, TicketContext
from app.services.redaction import redact_sensitive_text
from app.services.sentiment_analysis import SentimentPrediction
from app.services.ticket_context import to_minimized_context


def test_redacts_indian_and_international_phones_and_email():
    text = "Mobile +91 98765 43210, alternate 09876543210, US +1 (415) 555-2671; a@bank.example"
    result = redact_sensitive_text(text)
    assert result.count("[PHONE_REDACTED]") == 3
    assert "[EMAIL_REDACTED]" in result
    assert "98765" not in result


def test_redacts_account_card_aadhaar_pan_and_customer_id():
    text = "Account number: 123456789012, card 4111 1111 1111 1111, Aadhaar 2345 6789 0123, PAN ABCDE1234F, customer ID CUST-1234"
    result = redact_sensitive_text(text)
    for placeholder in ("[ACCOUNT_NUMBER_REDACTED]", "[CARD_NUMBER_REDACTED]", "[AADHAAR_REDACTED]", "[PAN_REDACTED]", "[CUSTOMER_ID_REDACTED]"):
        assert placeholder in result
    assert "4111 1111" not in result


def test_redacts_authentication_secrets_addresses_names_and_dob():
    text = "OTP: 123456, PIN is 4321, CVV 123, password: hunter2; name is Ada Lovelace; address: 12 Main Street; DOB 01/02/1990"
    result = redact_sensitive_text(text)
    assert result.count("[AUTH_SECRET_REDACTED]") == 4
    assert "[PERSON_NAME_REDACTED]" in result
    assert "[ADDRESS_REDACTED]" in result
    assert "[DATE_OF_BIRTH_REDACTED]" in result


def test_preserves_transaction_context_and_ambiguous_numeric_references():
    text = "Transfer INR 12,500.00 on 2026-12-10; reference 12345678 failed."
    result = redact_sensitive_text(text)
    assert "INR 12,500.00" in result
    assert "2026-12-10" in result
    assert "reference 12345678" in result


def test_address_redaction_preserves_following_banking_issue_on_same_line():
    result = redact_sensitive_text(
        "Address: 10 Main St. My card payment failed."
    )

    assert result == "Address: [ADDRESS_REDACTED] My card payment failed."


def test_full_street_address_is_redacted_and_following_context_is_preserved():
    result = redact_sensitive_text(
        "Address: 12 Main Street, Mumbai, Maharashtra 400001. My UPI transfer failed."
    )

    assert result == "Address: [ADDRESS_REDACTED]. My UPI transfer failed."


@pytest.mark.parametrize(
    "amount",
    ["INR 9876543210", "₹ 9876543210", "€ 9876543210", "£ 9876543210"],
)
def test_currency_prefixed_ten_digit_amount_is_not_redacted_as_phone(amount: str):
    assert redact_sensitive_text(amount) == amount


def test_repeated_values_use_consistent_placeholders_and_non_luhn_numbers_survive():
    result = redact_sensitive_text("a@bank.example and a@bank.example; 1234567890123456")
    assert result.count("[EMAIL_REDACTED]") == 2
    assert "1234567890123456" in result


def test_rejects_non_text_input_closed():
    try:
        redact_sensitive_text(None)  # type: ignore[arg-type]
    except ValueError as error:
        assert "sanitization failed" in str(error)
    else:
        raise AssertionError("Non-text input should fail closed")


def test_ticket_ai_minimized_context_redacts_subject_description_and_messages():
    ticket = TicketContext(
        subject="Contact customer@example.com",
        description="Transfer INR 2500 on 2026-12-10 from account number 123456789012",
        messages=[ConversationMessage(sender_role="customer", message="Call +91 98765 43210")],
    )
    payload = to_minimized_context(ticket)
    assert "customer@example.com" not in payload
    assert "123456789012" not in payload
    assert "98765" not in payload
    assert "[EMAIL_REDACTED]" in payload
    assert "[ACCOUNT_NUMBER_REDACTED]" in payload
    assert "[PHONE_REDACTED]" in payload
    assert "INR 2500" in payload
    assert "2026-12-10" in payload


def test_sentiment_route_sanitizes_before_model_inference():
    class StubSentimentService:
        received: str | None = None

        def analyze(self, text: str) -> SentimentPrediction:
            self.received = text
            return SentimentPrediction("neutral", 0.8, "stub", "test")

    service = StubSentimentService()
    response = asyncio.run(analyze_sentiment(
        SentimentRequest(text="Call +91 98765 43210 about INR 250"),
        service,
    ))
    assert response.label == "neutral"
    assert "[PHONE_REDACTED]" in service.received
    assert "98765" not in service.received
    assert "INR 250" in service.received
