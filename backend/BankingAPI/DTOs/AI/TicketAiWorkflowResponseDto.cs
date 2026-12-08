namespace BankingAPI.DTOs.AI;

public sealed record TicketAiWorkflowResponseDto
{
    public int SupportTicketId { get; init; }
    public string Status { get; init; } = string.Empty;
    public int Attempts { get; init; }
    public DateTime UpdatedAt { get; init; }
    public DateTime? CompletedAt { get; init; }
    public string? LastFailureCategory { get; init; }
    public long? InputEventSequence { get; init; }
    public string SummaryStatus { get; init; } = string.Empty;
    public int SummaryVersion { get; init; }
    public string? Summary { get; init; }
    public DateTime? SummaryGeneratedAt { get; init; }
    public string? SummaryErrorCategory { get; init; }
    public string SuggestedResponseStatus { get; init; } = string.Empty;
    public int SuggestedResponseVersion { get; init; }
    public string? SuggestedResponseDraft { get; init; }
    public DateTime? SuggestedResponseGeneratedAt { get; init; }
    public string? SuggestedResponseErrorCategory { get; init; }
    public string NbaStatus { get; init; } = string.Empty;
    public int NbaVersion { get; init; }
    public string? NbaRecommendationsJson { get; init; }
    public DateTime? NbaGeneratedAt { get; init; }
    public string? NbaErrorCategory { get; init; }
    public string NbaSentimentState { get; init; } = string.Empty;
    public string? SentimentLabel { get; init; }
    public double? SentimentConfidence { get; init; }
    public string? SentimentModelName { get; init; }
    public DateTime? SentimentAnalyzedAt { get; init; }
    public string? SentimentStatus { get; init; }
    public int? SentimentAttempts { get; init; }
    public string? SentimentErrorCategory { get; init; }
}
