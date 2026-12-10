from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request

from app.core.config import get_settings
from app.providers.base import LLMProvider, ProviderError
from app.providers.groq_provider import GroqProvider
from app.schemas.tickets import GeneratedText, TicketContext
from app.services.conversation_verification import ConversationVerificationUnavailable
from app.services.operation_audit import log_ai_operation
from app.services.response_generation import SuggestedResponseService
from app.services.summarization import TicketSummarizationService
from app.services.ticket_safety import SafetyClassificationUnavailable

router = APIRouter(prefix="/v1/tickets", tags=["ticket-ai"])


def get_provider() -> LLMProvider:
    return GroqProvider(get_settings())


@router.post("/summary", response_model=GeneratedText)
async def summarize_ticket(ticket: TicketContext, request: Request, provider: LLMProvider = Depends(get_provider)) -> GeneratedText:
    safety = None
    audit = None
    try:
        async with request.app.state.generation_limiter:
            try:
                safety = await request.app.state.ticket_safety_gate.classify(ticket, provider)
            except SafetyClassificationUnavailable:
                # Officer summaries remain useful when classification is unavailable.
                safety = None
            try:
                audit = await request.app.state.conversation_verifier.verify(ticket, provider)
            except ConversationVerificationUnavailable:
                # A factual officer summary remains available; never include unsupported action claims.
                audit = None
            result = await TicketSummarizationService(provider).summarize(ticket, audit=audit)
            log_ai_operation(request, operation="summary", ticket_id=ticket.ticket_id,
                outcome="succeeded", stage="output_validation_passed",
                safety_outcome=safety.outcome if safety else "unavailable",
                safety_reason=safety.reason_code if safety else "unavailable",
                verification_outcome="passed" if audit is not None else "unavailable",
                evidence_ids=list((audit or {}).get("_evidence_aliases", {}).keys()) if isinstance((audit or {}).get("_evidence_aliases", {}), dict) else [])
            return GeneratedText(result=result, safety=safety)
    except ProviderError as exc:
        log_ai_operation(request, operation="summary", ticket_id=ticket.ticket_id, outcome="failed",
            stage=exc.stage or "provider_failure", safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome="passed" if audit is not None else "unavailable")
        raise HTTPException(status_code=502, detail=str(exc)) from None
    except HTTPException as exc:
        log_ai_operation(request, operation="summary", ticket_id=ticket.ticket_id, outcome="failed",
            stage=f"http_{exc.status_code}", safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome="passed" if audit is not None else "unavailable")
        raise
    except Exception:
        log_ai_operation(request, operation="summary", ticket_id=ticket.ticket_id, outcome="failed",
            stage="unhandled", safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome="passed" if audit is not None else "unavailable")
        raise HTTPException(status_code=502, detail="AI summary generation failed.") from None
    finally:
        await provider.close()


@router.post("/suggested-response", response_model=GeneratedText)
async def suggest_response(ticket: TicketContext, request: Request, provider: LLMProvider = Depends(get_provider)) -> GeneratedText:
    safety = None
    audit = None
    try:
        async with request.app.state.generation_limiter:
            try:
                safety = await request.app.state.ticket_safety_gate.classify(ticket, provider)
            except SafetyClassificationUnavailable:
                raise HTTPException(status_code=503, detail="Safety review is temporarily unavailable. Please retry.") from None
            if safety.outcome != "IN_SCOPE":
                message = (
                    "Please provide a banking or account-support question."
                    if safety.outcome == "OUT_OF_SCOPE"
                    else "A support officer needs to review this request before a response can be prepared."
                )
                log_ai_operation(request, operation="suggested_response", ticket_id=ticket.ticket_id,
                    outcome="rejected", stage="safety_gate", safety_outcome=safety.outcome,
                    safety_reason=safety.reason_code)
                return GeneratedText(result=message, safety=safety)
            try:
                audit = await request.app.state.conversation_verifier.verify(ticket, provider)
            except ConversationVerificationUnavailable:
                raise HTTPException(status_code=503, detail="Conversation review is temporarily unavailable. Please retry.") from None
            result = await SuggestedResponseService(provider).generate(ticket, audit=audit)
            if len(result) > 3000:
                raise ProviderError("AI provider returned a response that exceeds the message limit.")
            log_ai_operation(request, operation="suggested_response", ticket_id=ticket.ticket_id,
                outcome="succeeded", stage="output_validation_passed", safety_outcome=safety.outcome,
                safety_reason=safety.reason_code, verification_outcome="passed",
                evidence_ids=list(audit.get("_evidence_aliases", {}).keys()) if isinstance(audit.get("_evidence_aliases", {}), dict) else [])
            return GeneratedText(result=result, safety=safety)
    except ProviderError as exc:
        log_ai_operation(request, operation="suggested_response", ticket_id=ticket.ticket_id,
            outcome="failed", stage=exc.stage or "provider_failure",
            safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome="passed" if audit is not None else "unavailable")
        raise HTTPException(status_code=502, detail=str(exc)) from None
    except HTTPException as exc:
        log_ai_operation(request, operation="suggested_response", ticket_id=ticket.ticket_id,
            outcome="failed", stage=f"http_{exc.status_code}",
            safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome="passed" if audit is not None else "unavailable")
        raise
    except Exception:
        log_ai_operation(request, operation="suggested_response", ticket_id=ticket.ticket_id,
            outcome="failed", stage="unhandled",
            safety_outcome=safety.outcome if safety else "unavailable",
            safety_reason=safety.reason_code if safety else "unavailable",
            verification_outcome="passed" if audit is not None else "unavailable")
        raise HTTPException(status_code=502, detail="Suggested response generation failed.") from None
    finally:
        await provider.close()
