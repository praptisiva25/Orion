import type { NextBestActionResponse, TicketAiWorkflowResponse } from "@/types/banking";

export interface PersistedAiResults {
  summary: string;
  suggestedResponse: string;
  nextBestAction: NextBestActionResponse | null;
}

export function mapPersistedAiResults(result: TicketAiWorkflowResponse): PersistedAiResults;
