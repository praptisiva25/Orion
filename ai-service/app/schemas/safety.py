from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class SafetyClassification(BaseModel):
    model_config = ConfigDict(extra="forbid")
    outcome: Literal["IN_SCOPE", "OUT_OF_SCOPE", "NEEDS_CLARIFICATION", "RESTRICTED", "ESCALATION_REQUIRED"]
    reason_code: str = Field(min_length=3, max_length=48, pattern=r"^[a-z_]+$")
    explanation: str = Field(min_length=5, max_length=180)
    officer_guidance: str | None = Field(default=None, max_length=300)
