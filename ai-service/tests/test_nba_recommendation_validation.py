import pytest
from pydantic import ValidationError

from app.nba.services.recommendation_service import (
    GENERAL_GUIDANCE_DISCLAIMER,
    _parse_result,
    _safe_recommendation,
    _validated_response,
)
from app.providers.base import ProviderError


def test_generated_recommendation_accepts_scalar_optional_suggestion_and_missing_actions():
    generated = _parse_result(
        '{"evidence_sufficient":false,"recommendations":[{"title":"Review the report",'
        '"rationale":"The reported issue needs officer review.",'
        '"additional_suggestions":"Check the customer-provided details."}]}'
    )
    recommendation = _safe_recommendation(generated.recommendations[0], {})

    assert recommendation.additional_suggestions == ["Check the customer-provided details."]
    assert recommendation.suggested_actions == []
    assert _validated_response(
        recommendation_mode="general_guidance",
        evidence_available=False,
        recommendations=[recommendation],
        disclaimer=GENERAL_GUIDANCE_DISCLAIMER,
    ).recommendations[0].suggested_actions == []


def test_generated_recommendation_rejects_invalid_suggestion_shape_without_fabricating_steps():
    with pytest.raises(ProviderError, match="invalid recommendation response"):
        _parse_result(
            '{"evidence_sufficient":false,"recommendations":[{"title":"Review the report",'
            '"rationale":"The reported issue needs officer review.",'
            '"additional_suggestions":{"step":"invented"}}]}'
        )
