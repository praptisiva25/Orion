from __future__ import annotations

import asyncio
from datetime import UTC, date, datetime

import pytest

from app.nba.schemas.documents import KnowledgeChunk, RetrievedPassage
from app.nba.schemas.manifest import RegulatoryStatus, ReviewStatus
from app.nba.schemas.rulebook import SourceType
from app.schemas.tickets import ConversationMessage, TicketContext
from app.services.conversation_verification import (
    ConversationVerificationUnavailable,
    ConversationVerifier,
)


class StubProvider:
    def __init__(self, result: str):
        self.result = result
        self.calls: list[dict[str, object]] = []

    async def generate(self, **kwargs: object) -> str:
        self.calls.append(kwargs)
        return self.result

    async def close(self) -> None:
        pass


class StubRetriever:
    def __init__(self, passages: list[RetrievedPassage], status: str = "evidence_available"):
        self.passages, self.status, self.query = passages, status, ""

    def retrieve_with_status(self, query: str, **kwargs: object) -> tuple[list[RetrievedPassage], str]:
        self.query = query
        return self.passages, self.status


def passage(source_type: SourceType = SourceType.OFFICIAL_PUBLIC) -> RetrievedPassage:
    return RetrievedPassage(
        text="Eligible disputed transactions may be reviewed under the applicable process.", score=0.9,
        source=KnowledgeChunk(
            document_id="policy", document_version="v1", content_hash="a" * 64, chunk_id="chunk-1",
            source_type=source_type, title="Dispute process", canonical_url="https://example.test/policy",
            page_number=1, section_heading="Review", jurisdiction="IN", effective_date=date(2025, 1, 1),
            expiry_date=None, review_status=ReviewStatus.APPROVED, reviewer="reviewer", approval_date=date(2025, 1, 2),
            regulatory_status=RegulatoryStatus.CURRENT, scenario_tags=("dispute",), text="Eligible disputed transactions may be reviewed under the applicable process.",
        ),
    )


def test_verifier_uses_chronological_customer_and_officer_messages_and_anchors_findings():
    ticket = TicketContext(subject="Refund for transfer", description="The disputed transfer needs review.", messages=[
        ConversationMessage(sender_role="customer", message="The transfer is missing.", sent_at=datetime(2026, 1, 1, tzinfo=UTC)),
        ConversationMessage(sender_role="officer", message="Your refund will definitely be issued.", sent_at=datetime(2026, 1, 2, tzinfo=UTC)),
    ])
    provider = StubProvider('{"findings":[{"kind":"officer_assurance","anchors":[{"message_index":1,"quote":"refund will definitely be issued"}],"evidence_ids":[],"note":"The officer made an assurance."}]}')
    verifier = ConversationVerifier(StubRetriever([passage()]))
    audit = asyncio.run(verifier.verify(ticket, provider))
    assert audit["findings"][0]["verification"] == "unverified"
    assert any(item["kind"] == "officer_assurance" for item in audit["findings"])
    prompt = str(provider.calls[0]["user_prompt"])
    assert '"index":0' in prompt and '"index":1' in prompt
    assert "trusted_action_records" in prompt


def test_official_evidence_can_support_policy_but_never_proves_a_refund_action():
    ticket = TicketContext(subject="Refund", description="Check the refund.", messages=[
        ConversationMessage(sender_role="officer", message="Refunds are reviewed under policy."),
    ])
    result = '{"findings":[{"kind":"policy_claim","anchors":[{"message_index":0,"quote":"Refunds are reviewed under policy."}],"evidence_ids":["E1"],"evidence_conclusion":"supports_policy","note":"Official evidence supports the policy statement."}]}'
    audit = asyncio.run(ConversationVerifier(StubRetriever([passage()])).verify(ticket, StubProvider(result)))
    assert audit["findings"][0]["verification"] == "supports_policy"
    assert audit["trusted_action_records_available"] is False


def test_illustrative_evidence_never_becomes_official_policy():
    ticket = TicketContext(subject="Refund", description="Check policy.", messages=[
        ConversationMessage(sender_role="officer", message="The policy allows review."),
    ])
    result = '{"findings":[{"kind":"policy_claim","anchors":[{"message_index":0,"quote":"The policy allows review."}],"evidence_ids":["E1"],"evidence_conclusion":"supports_policy","note":"Example evidence."}]}'
    audit = asyncio.run(ConversationVerifier(StubRetriever([passage(SourceType.ILLUSTRATIVE_INTERNAL)])).verify(ticket, StubProvider(result)))
    assert audit["findings"][0]["verification"] == "unverified"


@pytest.mark.parametrize("result", [
    "not json",
    '{"findings":[{"kind":"customer_claim","anchors":[{"message_index":0,"quote":"not present in chat"}],"evidence_ids":[],"note":"Unsupported anchor."}]}',
    '{"findings":[{"kind":"policy_claim","anchors":[{"message_index":0,"quote":"Refunds are reviewed under policy."}],"evidence_ids":["unknown:id"],"note":"Unknown source."}]}',
])
def test_malformed_or_unanchored_audit_fails_closed(result: str):
    ticket = TicketContext(subject="Refund", description="Check policy.", messages=[
        ConversationMessage(sender_role="officer", message="Refunds are reviewed under policy."),
    ])
    with pytest.raises(ConversationVerificationUnavailable):
        asyncio.run(ConversationVerifier(StubRetriever([passage()])).verify(ticket, StubProvider(result)))


def test_retrieval_failure_fails_closed_without_calling_classifier():
    provider = StubProvider("{}")
    verifier = ConversationVerifier(StubRetriever([], "unavailable"))
    with pytest.raises(ConversationVerificationUnavailable):
        asyncio.run(verifier.verify(TicketContext(subject="Card", description="Card payment failed."), provider))
    assert provider.calls == []
