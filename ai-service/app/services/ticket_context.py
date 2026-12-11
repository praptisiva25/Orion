from __future__ import annotations

import json

from app.schemas.tickets import TicketContext
from app.services.redaction import redact_sensitive_text
from app.services.safety import validate_untrusted_ticket_text


def to_minimized_context(ticket: TicketContext) -> str:
    """Validate untrusted text and redact identifiers before model use."""
    values = [ticket.subject, ticket.description, *(message.message for message in ticket.messages)]
    validate_untrusted_ticket_text(values)
    return json.dumps(
        {
            "subject": redact_sensitive_text(ticket.subject),
            "description": redact_sensitive_text(ticket.description),
            "conversation": [
                {"sender": message.sender_role, "text": redact_sensitive_text(message.message)}
                for message in ticket.messages
            ],
        },
        ensure_ascii=False,
    )
