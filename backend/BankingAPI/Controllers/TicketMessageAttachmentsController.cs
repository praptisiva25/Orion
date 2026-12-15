using System.Security.Claims;
using BankingAPI.Data;
using BankingAPI.DTOs.SupportTickets;
using BankingAPI.Models;
using BankingAPI.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankingAPI.Controllers;

[ApiController]
[Route("api/tickets/{ticketId:int}/messages")]
[Authorize(Roles = "Customer,Officer")]
public sealed class TicketMessageAttachmentsController : ControllerBase
{
    private const long MaxFileBytes = 10 * 1024 * 1024;
    private static readonly IReadOnlyDictionary<string, (string ContentType, byte[] Signature)> AllowedFiles =
        new Dictionary<string, (string, byte[])>(StringComparer.OrdinalIgnoreCase)
        {
            [".jpg"] = ("image/jpeg", new byte[] { 0xFF, 0xD8, 0xFF }),
            [".jpeg"] = ("image/jpeg", new byte[] { 0xFF, 0xD8, 0xFF }),
            [".png"] = ("image/png", new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }),
            [".gif"] = ("image/gif", System.Text.Encoding.ASCII.GetBytes("GIF8")),
            [".webp"] = ("image/webp", System.Text.Encoding.ASCII.GetBytes("RIFF")),
            [".pdf"] = ("application/pdf", System.Text.Encoding.ASCII.GetBytes("%PDF-")),
            [".doc"] = ("application/msword", new byte[] { 0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1 }),
            [".docx"] = ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", new byte[] { 0x50, 0x4B, 0x03, 0x04 })
        };

    private readonly ApplicationDbContext _db;
    private readonly ITicketAttachmentStorage _storage;
    private readonly NotificationService _notifications;
    private readonly AuditLogService _auditLog;

    public TicketMessageAttachmentsController(
        ApplicationDbContext db,
        ITicketAttachmentStorage storage,
        NotificationService notifications,
        AuditLogService auditLog)
    {
        _db = db;
        _storage = storage;
        _notifications = notifications;
        _auditLog = auditLog;
    }

    [HttpPost("attachments")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(35_000_000)]
    public async Task<IActionResult> SendWithAttachments(
        int ticketId,
        [FromForm] SendTicketMessageWithAttachmentsRequest request,
        CancellationToken cancellationToken)
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var isCustomer = User.IsInRole("Customer");
        var ticket = await _db.SupportTickets.FirstOrDefaultAsync(item =>
            item.Id == ticketId && (isCustomer ? item.UserId == userId : item.AssignedOfficerId == userId),
            cancellationToken);
        if (ticket is null) return NotFound(new { message = "Ticket not found or no longer assigned to you." });
        if (ticket.Status == "Closed") return BadRequest(new { message = "This ticket is closed and cannot receive new messages." });

        var files = request.Files ?? [];
        var messageText = request.Message?.Trim() ?? string.Empty;
        if (files.Count is < 1 or > 3)
            return BadRequest(new { message = "Attach between 1 and 3 files per message." });
        if (messageText.Length > 3000)
            return BadRequest(new { message = "Messages cannot exceed 3,000 characters." });
        if (string.IsNullOrWhiteSpace(messageText) && files.Count == 0)
            return BadRequest(new { message = "Add a message or at least one attachment." });

        var prepared = new List<(string FileName, string ContentType, string Extension, long Size, MemoryStream Content)>();
        try
        {
            foreach (var file in files)
            {
                if (file.Length <= 0 || file.Length > MaxFileBytes)
                {
                    foreach (var item in prepared) item.Content.Dispose();
                    return BadRequest(new { message = "Each attachment must be between 1 byte and 10 MB." });
                }
                var extension = Path.GetExtension(file.FileName);
                if (!AllowedFiles.TryGetValue(extension, out var fileRule))
                {
                    foreach (var item in prepared) item.Content.Dispose();
                    return BadRequest(new { message = "Only JPG, PNG, GIF, WEBP, PDF, DOC and DOCX files are supported." });
                }

                var memory = new MemoryStream();
                await file.CopyToAsync(memory, cancellationToken);
                var bytes = memory.ToArray();
                if (!HasValidSignature(extension, bytes))
                {
                    memory.Dispose();
                    foreach (var item in prepared) item.Content.Dispose();
                    return BadRequest(new { message = $"The file '{Path.GetFileName(file.FileName)}' does not match its file type." });
                }
                memory.Position = 0;
                var safeName = Path.GetFileName(file.FileName.Replace('\\', '/'));
                safeName = new string(safeName.Where(character => !char.IsControl(character)).ToArray());
                if (string.IsNullOrWhiteSpace(safeName)) safeName = $"attachment{extension}";
                if (safeName.Length > 180) safeName = safeName[^180..];
                prepared.Add((safeName, fileRule.ContentType, extension.ToLowerInvariant(), file.Length, memory));
            }
        }
        catch
        {
            foreach (var item in prepared) await item.Content.DisposeAsync();
            throw;
        }

        var uploadedKeys = new List<string>();
        await using var transaction = await _db.Database.BeginTransactionAsync(cancellationToken);
        try
        {
            var message = new TicketMessage
            {
                SupportTicketId = ticket.Id,
                SenderUserId = userId,
                SenderRole = isCustomer ? "Customer" : "Officer",
                Message = messageText,
                SentAt = DateTime.UtcNow
            };

            foreach (var item in prepared)
            {
                var key = await _storage.UploadAsync(ticket.Id, item.Content, item.Extension, cancellationToken);
                uploadedKeys.Add(key);
                message.Attachments.Add(new TicketMessageAttachment
                {
                    FileName = item.FileName,
                    ContentType = item.ContentType,
                    SizeBytes = item.Size,
                    StorageProvider = _storage.Provider,
                    StorageKey = key
                });
            }

            _db.TicketMessages.Add(message);
            ticket.UpdatedAt = DateTime.UtcNow;
            if (isCustomer && !string.IsNullOrWhiteSpace(messageText)) ticket.SentimentEventSequence++;
            await _db.SaveChangesAsync(cancellationToken);

            if (isCustomer)
            {
                if (!string.IsNullOrWhiteSpace(messageText))
                {
                    _db.TicketSentimentJobs.Add(new TicketSentimentJob
                    {
                        SupportTicketId = ticket.Id,
                        TicketMessageId = message.Id,
                        EventSequence = ticket.SentimentEventSequence,
                        AnalysisStage = "CustomerFollowUp",
                        Status = "Pending"
                    });
                    await _db.SaveChangesAsync(cancellationToken);
                }
                if (ticket.AssignedOfficerId.HasValue)
                    await _notifications.CreateAsync(ticket.AssignedOfficerId.Value, "New Customer Message", $"A customer sent a message with attachments on ticket #{ticket.Id}.");
            }
            else
            {
                await _notifications.CreateAsync(ticket.UserId, "New Support Reply", $"An officer replied to your support ticket #{ticket.Id}.");
            }

            await _auditLog.LogAsync(userId, "Support Ticket Message Sent", "SupportTicket", ticket.Id,
                $"{(isCustomer ? "Customer" : "Officer")} sent a message with {message.Attachments.Count} attachment(s).");
            await transaction.CommitAsync(cancellationToken);

            return Ok(new
            {
                message = "Message sent successfully.",
                data = new TicketMessageResponseDto
                {
                    Id = message.Id,
                    SupportTicketId = message.SupportTicketId,
                    SenderUserId = message.SenderUserId,
                    SenderRole = message.SenderRole,
                    Message = message.Message,
                    SentAt = message.SentAt,
                    Attachments = message.Attachments.Select(attachment => new TicketMessageAttachmentDto
                    {
                        Id = attachment.Id,
                        FileName = attachment.FileName,
                        ContentType = attachment.ContentType,
                        SizeBytes = attachment.SizeBytes
                    }).ToList()
                }
            });
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            foreach (var key in uploadedKeys)
            {
                try { await _storage.DeleteAsync(key, CancellationToken.None); }
                catch { /* Keep the original request failure; orphan cleanup can be retried operationally. */ }
            }
            throw;
        }
        finally
        {
            foreach (var item in prepared) await item.Content.DisposeAsync();
        }
    }

    [HttpGet("{messageId:int}/attachments/{attachmentId:int}")]
    public async Task<IActionResult> DownloadAttachment(
        int ticketId, int messageId, int attachmentId, CancellationToken cancellationToken)
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var isCustomer = User.IsInRole("Customer");
        var ticketExists = await _db.SupportTickets.AsNoTracking().AnyAsync(item =>
            item.Id == ticketId && (isCustomer ? item.UserId == userId : item.AssignedOfficerId == userId),
            cancellationToken);
        if (!ticketExists) return NotFound(new { message = "Ticket not found." });

        var attachment = await (from item in _db.TicketMessageAttachments.AsNoTracking()
            join message in _db.TicketMessages.AsNoTracking() on item.TicketMessageId equals message.Id
            where message.SupportTicketId == ticketId && message.Id == messageId && item.Id == attachmentId
            select item).FirstOrDefaultAsync(cancellationToken);
        if (attachment is null) return NotFound(new { message = "Attachment not found." });

        var stream = await _storage.OpenReadAsync(attachment.StorageKey, cancellationToken);
        if (stream is null) return NotFound(new { message = "Attachment file is unavailable." });
        return File(stream, attachment.ContentType);
    }

    private static bool HasValidSignature(string extension, byte[] bytes)
    {
        if (!AllowedFiles.TryGetValue(extension, out var rule) || bytes.Length < rule.Signature.Length)
            return false;
        if (!bytes.AsSpan(0, rule.Signature.Length).SequenceEqual(rule.Signature))
            return false;
        if (extension.Equals(".webp", StringComparison.OrdinalIgnoreCase))
            return bytes.Length >= 12 && System.Text.Encoding.ASCII.GetString(bytes, 8, 4) == "WEBP";
        if (extension.Equals(".gif", StringComparison.OrdinalIgnoreCase))
            return bytes.Length >= 6 && (System.Text.Encoding.ASCII.GetString(bytes, 0, 6) is "GIF87a" or "GIF89a");
        return true;
    }
}

public sealed class SendTicketMessageWithAttachmentsRequest
{
    public string? Message { get; set; }
    public List<IFormFile> Files { get; set; } = [];
}