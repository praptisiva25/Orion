namespace BankingAPI.Models;
public class TicketAssignmentHistory
{
    public int Id { get; set; }
    public int SupportTicketId { get; set; }
    public int ActorUserId { get; set; }
    public string ActorRole { get; set; } = "Officer";
    public int? FromOfficerId { get; set; }
    public int? ToOfficerId { get; set; }
    public string Action { get; set; } = "Reassigned";
    public string Reason { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
