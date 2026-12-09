import assert from "node:assert/strict";
import test from "node:test";
import { mapPersistedAiResults } from "../lib/officerTicketAiResults.mjs";

test("maps completed persisted AI outputs for ticket reopening", () => {
  const nba = {
    recommendation_mode: "general_guidance",
    evidence_available: false,
    recommendations: [],
    disclaimer: "Review before use.",
    advisory_only: true,
  };

  assert.deepEqual(
    mapPersistedAiResults({
      summaryStatus: "Completed",
      summary: "Saved summary",
      suggestedResponseStatus: "Completed",
      suggestedResponseDraft: "Saved response",
      nbaStatus: "Completed",
      nbaRecommendationsJson: JSON.stringify(nba),
    }),
    { summary: "Saved summary", suggestedResponse: "Saved response", nextBestAction: nba },
  );
});

test("does not display incomplete or malformed persisted results", () => {
  assert.deepEqual(
    mapPersistedAiResults({
      summaryStatus: "Pending",
      summary: "Unfinished summary",
      suggestedResponseStatus: "Failed",
      suggestedResponseDraft: "Old draft",
      nbaStatus: "Completed",
      nbaRecommendationsJson: "not-json",
    }),
    { summary: "", suggestedResponse: "", nextBestAction: null },
  );
});
