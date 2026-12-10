from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Request

from app.api.routes.tickets import get_provider
from app.nba.schemas.recommendations import (
    NextBestActionRequest,
    NextBestActionResponse,
)
from app.nba.services.recommendation_service import NextBestActionService
from app.providers.base import LLMProvider, ProviderError
from app.schemas.tickets import TicketContext
from app.services.conversation_verification import ConversationVerificationUnavailable
from app.services.operation_audit import log_ai_operation
from app.services.ticket_safety import SafetyClassificationUnavailable

router = APIRouter(prefix="/v1/nba", tags=["next-best-action"])
logger = logging.getLogger(__name__)


@router.post("/recommendations", response_model=NextBestActionResponse)
async def generate_next_best_actions(
    context: NextBestActionRequest,
    request: Request,
    provider: LLMProvider = Depends(get_provider),
) -> NextBestActionResponse:
    safety = None
    audit = None
    try:
        async with request.app.state.generation_limiter:
            try:
                safety = await request.app.state.ticket_safety_gate.classify(
                    TicketContext(
                        ticket_id=context.ticket_id,
                        subject=context.subject,
                        description=context.description,
                        messages=context.safety_messages if context.safety_messages is not None else [
                            {"sender_role": message.sender_role, "message": message.message, "sent_at": message.sent_at}
                            for message in context.messages
                        ],
                    ),
                    provider,
                )
            except SafetyClassificationUnavailable:
                raise HTTPException(status_code=503, detail="Safety review is temporarily unavailable. Please retry.") from None
            if safety.outcome != "IN_SCOPE":
                log_ai_operation(request, operation="next_best_action", ticket_id=context.ticket_id,
                    outcome="rejected", stage="safety_gate", safety_outcome=safety.outcome,
                    safety_reason=safety.reason_code)
                return NextBestActionResponse(
                    recommendation_mode="general_guidance",
                    evidence_available=False,
                    recommendations=[],
                    disclaimer=None,
                    safety=safety,
                )
            ticket_context = TicketContext(
                ticket_id=context.ticket_id,
                subject=context.subject, description=context.description,
                messages=context.safety_messages if context.safety_messages is not None else [
                    {"sender_role": message.sender_role, "message": message.message, "sent_at": message.sent_at}
                    for message in context.messages],
            )
            try:
                audit = await request.app.state.conversation_verifier.verify(ticket_context, provider)
            except ConversationVerificationUnavailable:
                raise HTTPException(status_code=503, detail="Conversation review is temporarily unavailable. Please retry.") from None
            generated = await NextBestActionService(provider, retriever=request.app.state.knowledge_retriever).generate(context, audit=audit)
            evidence_ids = [reference.evidence_id for item in generated.recommendations for reference in item.evidence_references]
            log_ai_operation(request, operation="next_best_action", ticket_id=context.ticket_id,
                outcome="succeeded", stage="output_validation_passed", safety_outcome=safety.outcome,
                safety_reason=safety.reason_code, verification_outcome=str(audit.get("evidence_status", "passed")),
                evidence_ids=evidence_ids)
            return generated.model_copy(update={"safety": safety})
    except ProviderError as error:
        log_ai_operation(request, operation="next_best_action", ticket_id=context.ticket_id,
            outcome="failed", stage=error.stage or "provider_failure",
            safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome=str(audit.get("evidence_status", "unavailable")) if audit else "unavailable")
        logger.warning(
            "NBA generation failed; stage=%s upstream_status_code=%s",
            error.stage,
            error.upstream_status_code,
        )
        raise HTTPException(status_code=503, detail="Next Best Action service is temporarily unavailable. Please retry.") from None
    except ConversationVerificationUnavailable:
        log_ai_operation(request, operation="next_best_action", ticket_id=context.ticket_id,
            outcome="failed", stage="conversation_verification_unavailable",
            safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable", verification_outcome="unavailable")
        raise HTTPException(status_code=503, detail="Conversation review is temporarily unavailable. Please retry.") from None
    except HTTPException as error:
        log_ai_operation(request, operation="next_best_action", ticket_id=context.ticket_id,
            outcome="failed", stage=f"http_{error.status_code}",
            safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome=str(audit.get("evidence_status", "unavailable")) if audit else "unavailable")
        raise
    except Exception as error:
        log_ai_operation(request, operation="next_best_action", ticket_id=context.ticket_id,
            outcome="failed", stage="unhandled",
            safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome=str(audit.get("evidence_status", "unavailable")) if audit else "unavailable")
        logger.error("NBA generation failed; stage=unhandled exception_type=%s", type(error).__name__)
        raise HTTPException(status_code=502, detail="Next Best Action service is unavailable.") from None
    finally:
        await provider.close()
