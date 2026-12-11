from __future__ import annotations

import asyncio

from app.schemas.tickets import TicketContext
from app.services.response_generation import SuggestedResponseService

_REVIEW = (
    '{"safe":true,"grounded":true,"attribution_preserved":true,"issue_addressed":true,'
    '"no_internal_disclosure":true,"complete_review":true,"reason_code":"clear","claim_checks":[]}'
)


class CapturingProvider:
    def __init__(self) -> None:
        self.calls: list[dict[str, object]] = []
        self.responses = [
            "I understand your card payment was declined. An officer can review the details you shared.",
            _REVIEW,
        ]

    async def generate(self, **kwargs: object) -> str:
        self.calls.append(kwargs)
        return self.responses.pop(0)


def test_suggested_response_uses_bounded_reasoning_and_emits_editable_draft():
    provider = CapturingProvider()
    ticket = TicketContext(
        subject="Card payment declined",
        description="My card payment was declined at a grocery store today. Please help.",
        messages=[],
    )

    result = asyncio.run(SuggestedResponseService(provider).generate(ticket, audit={}))

    assert result.startswith("I understand your card payment was declined.")
    assert provider.calls[0]["reasoning_effort"] == "low"
    assert provider.calls[0]["max_tokens"] == 1400
