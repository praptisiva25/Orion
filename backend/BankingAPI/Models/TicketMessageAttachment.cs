using System.ComponentModel.DataAnnotations;

namespace BankingAPI.Models;

public class TicketMessageAttachment
{
    public int Id { get; set; }
    public int TicketMessageId { get; set; }

    [Required, MaxLength(180)]
    public string FileName { get; set; } = string.Empty;

    [Required, MaxLength(150)]
    public string ContentType { get; set; } = string.Empty;

    public long SizeBytes { get; set; }

    [Required, MaxLength(20)]
    public string StorageProvider { get; set; } = string.Empty;

    [Required, MaxLength(512)]
    public string StorageKey { get; set; } = string.Empty;
}