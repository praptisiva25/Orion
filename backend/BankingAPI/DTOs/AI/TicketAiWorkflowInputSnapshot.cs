namespace BankingAPI.DTOs.AI;

/// <summary>Immutable AI input metadata. Conversation content stays in TicketMessages.</summary>
public sealed class TicketAiWorkflowInputSnapshot
{
    public int TicketId { get; init; }
    public string Subject { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public string Priority { get; init; } = string.Empty;
    public int? MessageHighWatermark { get; init; }
    public long CustomerMessageSequence { get; init; }
    public string? CustomerCity { get; init; }
    public string? CustomerState { get; init; }
    public DateTime CapturedAt { get; init; }
}
