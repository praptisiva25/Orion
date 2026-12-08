namespace BankingAPI.Models;

/// <summary>One durable, retryable initial-ticket AI workflow with independently persisted outputs.</summary>
public sealed class TicketAiWorkflow
{
    public long Id { get; set; }
    public int SupportTicketId { get; set; }
    public string Status { get; set; } = "Pending";
    public int Attempts { get; set; }
    public DateTime NextAttemptAt { get; set; } = DateTime.UtcNow;
    public DateTime? LeaseExpiresAt { get; set; }
    public Guid? LeaseToken { get; set; }
    public string? LastFailureCategory { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? CompletedAt { get; set; }
    public string? ActiveStep { get; set; }
    public Guid? ActiveStepLeaseToken { get; set; }
    public DateTime? ActiveStepLeaseExpiresAt { get; set; }
    public string? ActiveStepPriorStatus { get; set; }
    public string? InputSnapshotJson { get; set; }
    public int? InputMessageHighWatermark { get; set; }
    public long? InputEventSequence { get; set; }
    public string NbaSentimentState { get; set; } = "WaitingForInitial";

    public string SummaryStatus { get; set; } = "NotRequested";
    public int SummaryVersion { get; set; }
    public int SummaryAttempts { get; set; }
    public int SummaryInputMessageHighWatermark { get; set; }
    public string? Summary { get; set; }
    public DateTime? SummaryGeneratedAt { get; set; }
    public string? SummaryErrorCategory { get; set; }

    public string SuggestedResponseStatus { get; set; } = "NotRequested";
    public int SuggestedResponseVersion { get; set; }
    public int SuggestedResponseAttempts { get; set; }
    public int SuggestedResponseInputMessageHighWatermark { get; set; }
    public string? SuggestedResponseDraft { get; set; }
    public DateTime? SuggestedResponseGeneratedAt { get; set; }
    public string? SuggestedResponseErrorCategory { get; set; }

    public string NbaStatus { get; set; } = "NotRequested";
    public int NbaVersion { get; set; }
    public int NbaAttempts { get; set; }
    public int NbaInputMessageHighWatermark { get; set; }
    public string? NbaRecommendationsJson { get; set; }
    public DateTime? NbaGeneratedAt { get; set; }
    public string? NbaErrorCategory { get; set; }
}
