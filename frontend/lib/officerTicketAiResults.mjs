export function mapPersistedAiResults(result) {
  let nextBestAction = null;
  if (result.nbaStatus === "Completed" && result.nbaRecommendationsJson) {
    try {
      const parsed = JSON.parse(result.nbaRecommendationsJson);
      if (parsed && Array.isArray(parsed.recommendations)) nextBestAction = parsed;
    } catch {
      // Ignore an invalid persisted payload and leave the other completed results visible.
    }
  }

  return {
    summary: result.summaryStatus === "Completed" ? result.summary ?? "" : "",
    suggestedResponse:
      result.suggestedResponseStatus === "Completed" ? result.suggestedResponseDraft ?? "" : "",
    nextBestAction,
  };
}
