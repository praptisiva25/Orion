using BankingAPI.Data;
using BankingAPI.DTOs.AI;
using BankingAPI.DTOs.SupportTickets;
using BankingAPI.Models;
using BankingAPI.Services;
using BankingAPI.Services.AI;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Data;
using System.Security.Claims;
using System.Text.Json;

namespace BankingAPI.Controllers;

[ApiController]
[Route("api/officer/tickets")]
[Authorize(Roles = "Officer")]
public class OfficerTicketsController : ControllerBase
{
    private readonly ApplicationDbContext _db;
    private readonly AuditLogService _auditLog;
    private readonly NotificationService _notifications;
    private readonly IAiTicketService _aiTicketService;
    private readonly ILogger<OfficerTicketsController>? _logger;

    public OfficerTicketsController(
        ApplicationDbContext db,
        AuditLogService auditLog,
        NotificationService notifications,
        IAiTicketService aiTicketService,
        ILogger<OfficerTicketsController>? logger = null)
    {
        _db = db;
        _auditLog = auditLog;
        _notifications = notifications;
        _aiTicketService = aiTicketService;
        _logger = logger;
    }

    private int GetOfficerId()
    {
        return int.Parse(
            User.FindFirstValue(ClaimTypes.NameIdentifier)!
        );
    }

    // Get tickets assigned to this officer
    [HttpGet]
    public async Task<IActionResult> GetAssignedTickets()
    {
        var officerId = GetOfficerId();

        var tickets = await _db.SupportTickets
            .AsNoTracking()
            .Where(t => t.AssignedOfficerId == officerId && t.Status != "Resolved" && t.Status != "Closed")
            .OrderByDescending(t => t.UpdatedAt)
            .Select(t => new SupportTicketResponseDto
            {
                Id = t.Id,
                UserId = t.UserId,
                AssignedOfficerId = t.AssignedOfficerId,
                Subject = t.Subject,
                Description = t.Description,
                Status = t.Status,
                Priority = t.Priority,
                CreatedAt = t.CreatedAt,
                UpdatedAt = t.UpdatedAt
            })
            .ToListAsync();

        return Ok(tickets);
    }

    [HttpGet("history")]
    public async Task<IActionResult> GetTicketHistory([FromQuery] string? status, [FromQuery] string? priority,
        [FromQuery] DateTime? fromDate, [FromQuery] DateTime? toDate)
    {
        var officerId = GetOfficerId();
        var query = _db.SupportTickets.AsNoTracking().Where(t => t.AssignedOfficerId == officerId && (t.Status == "Resolved" || t.Status == "Closed"));
        if (!string.IsNullOrWhiteSpace(status) && status != "All")
        {
            if (status is not ("Resolved" or "Closed")) return BadRequest("Invalid history status.");
            query = query.Where(t => t.Status == status);
        }
        if (!string.IsNullOrWhiteSpace(priority)) query = query.Where(t => t.Priority == priority);
        if (fromDate.HasValue) query = query.Where(t => t.CreatedAt >= fromDate.Value);
        if (toDate.HasValue) query = query.Where(t => t.CreatedAt < toDate.Value.Date.AddDays(1));
        return Ok(await query.OrderByDescending(t => t.UpdatedAt).Select(t => new SupportTicketResponseDto
        {
            Id = t.Id,
            UserId = t.UserId,
            AssignedOfficerId = t.AssignedOfficerId,
            Subject = t.Subject,
            Description = t.Description,
            Status = t.Status,
            Priority = t.Priority,
            CreatedAt = t.CreatedAt,
            UpdatedAt = t.UpdatedAt
        }).ToListAsync());
    }

    [HttpPost("{id:int}/ai-summary")]
    public Task<IActionResult> GenerateAiSummary(int id, CancellationToken cancellationToken) =>
        GenerateAiResultAsync(id, _aiTicketService.GenerateSummaryAsync, "Summary", cancellationToken);

    [HttpPost("{id:int}/suggested-response")]
    public Task<IActionResult> GenerateSuggestedResponse(int id, CancellationToken cancellationToken) =>
        GenerateAiResultAsync(id, _aiTicketService.GenerateSuggestedResponseAsync, "SuggestedResponse", cancellationToken);

    [HttpPost("{id:int}/next-best-action")]
    public async Task<IActionResult> GenerateNextBestAction(int id, CancellationToken cancellationToken)
    {
        var officerId = GetOfficerId();
        var operationId = Guid.NewGuid().ToString("N");
        AiNextBestActionRequestDto request;
        int highWatermark;
        string sentimentState;
        await using (var snapshotTransaction = await _db.Database.BeginTransactionAsync(
            IsolationLevel.RepeatableRead, cancellationToken))
        {
            var ticket = await _db.SupportTickets
                .AsNoTracking()
                .Where(t => t.Id == id && t.AssignedOfficerId == officerId)
                .Select(t => new { t.Id, t.UserId, t.Subject, t.Description, t.Status, t.Priority, t.SentimentEventSequence })
                .FirstOrDefaultAsync(cancellationToken);

            if (ticket == null)
                return NotFound(new { message = "Assigned ticket not found." });

            // RepeatableRead pins ticket sequence, messages, sentiment jobs/results, and
            // profile context to one PostgreSQL snapshot. NBA only receives sentiment
            // tied to the initial ticket or one of the customer messages in this window.
            var customerMessages = await _db.TicketMessages
                .AsNoTracking()
                .Where(message => message.SupportTicketId == id && message.SenderRole.ToLower() == "customer")
                .OrderByDescending(message => message.SentAt)
                .ThenByDescending(message => message.Id)
                .Take(100)
                .Select(message => new { message.Id, message.Message, message.SentAt })
                .ToListAsync(cancellationToken);
            var conversationMessages = await _db.TicketMessages
                .AsNoTracking()
                .Where(message => message.SupportTicketId == id)
                .OrderByDescending(message => message.SentAt)
                .ThenByDescending(message => message.Id)
                .Take(100)
                .Select(message => new { message.SenderRole, message.Message, message.SentAt })
                .ToListAsync(cancellationToken);
            var includedMessageIds = customerMessages.Select(message => message.Id).ToArray();
            var initialSentimentJob = await _db.TicketSentimentJobs.AsNoTracking()
                .Where(job => job.SupportTicketId == id && job.EventSequence == 0)
                .Select(job => new { job.Status })
                .FirstOrDefaultAsync(cancellationToken);
            var relevantPendingSentiment = await _db.TicketSentimentJobs.AsNoTracking()
                .AnyAsync(job => job.SupportTicketId == id &&
                    job.EventSequence <= ticket.SentimentEventSequence &&
                    (job.EventSequence == 0 ||
                     (job.TicketMessageId.HasValue && includedMessageIds.Contains(job.TicketMessageId.Value))) &&
                    job.Status != "Completed" && job.Status != "Failed", cancellationToken);
            if (relevantPendingSentiment)
                return Conflict(new { message = "Sentiment analysis for the current conversation is still running. Retry NBA generation shortly." });

            var latestSentiment = await _db.TicketSentiments.AsNoTracking()
                .Where(item => item.SupportTicketId == id &&
                    item.EventSequence <= ticket.SentimentEventSequence &&
                    (item.EventSequence == 0 ||
                     (item.TicketMessageId.HasValue && includedMessageIds.Contains(item.TicketMessageId.Value))))
                .OrderByDescending(item => item.EventSequence)
                .ThenByDescending(item => item.Id)
                .Select(item => new { item.SentimentLabel, item.Confidence })
                .FirstOrDefaultAsync(cancellationToken);
            request = new AiNextBestActionRequestDto
            {
                TicketId = ticket.Id,
                OperationId = operationId,
                Subject = ticket.Subject,
                Description = ticket.Description,
                Status = ticket.Status,
                Priority = ticket.Priority,
                Messages = customerMessages
                    .AsEnumerable()
                    .Reverse()
                    .Select(message => new AiCustomerMessageDto { SenderRole = "customer", Message = message.Message, SentAt = message.SentAt })
                    .ToList(),
                SafetyMessages = conversationMessages
                    .AsEnumerable()
                    .Reverse()
                    .Select(message => new AiConversationMessageDto
                    {
                        SenderRole = message.SenderRole.ToLowerInvariant(),
                        Message = message.Message,
                        SentAt = message.SentAt
                    })
                    .ToList(),
                LatestSentiment = latestSentiment is null ? null : new AiLatestSentimentDto
                {
                    Label = latestSentiment.SentimentLabel.ToLowerInvariant(),
                    Confidence = latestSentiment.Confidence
                },
                CustomerContext = null
            };
            highWatermark = customerMessages.Count == 0 ? 0 : customerMessages.Max(message => message.Id);
            sentimentState = latestSentiment is not null ? "Available" : initialSentimentJob is null
                ? "InitialJobMissing" : initialSentimentJob.Status == "Failed"
                    ? "UnavailableAfterInitialFailure" : "NoSuccessfulSentiment";
            await snapshotTransaction.CommitAsync(cancellationToken);
        }

        var workflow = await EnsureAiWorkflowAsync(id, cancellationToken);
        var nbaToken = await TicketAiWorkflowCoordinator.TryClaimStepAsync(
            _db, workflow.Id, "Nba", workerLease: null, manual: true,
            leaseSeconds: (int)TicketSentimentWorker.ComputeLeaseDuration(180).TotalSeconds,
            cancellationToken);
        if (nbaToken is null)
        {
            await RecordAiOperationAsync(officerId, id, operationId, "Next Best Action", "Rejected", "LeaseAlreadyOwned");
            return Conflict(new { message = "AI generation is already running for this ticket. Retry shortly." });
        }

        try
        {
            var result = await _aiTicketService.GenerateNextBestActionAsync(request, cancellationToken);
            var resultJson = System.Text.Json.JsonSerializer.Serialize(
                result, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web));
            var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(
                _db, workflow.Id, "Nba", nbaToken.Value, workerLease: null, resultJson, highWatermark, sentimentState, cancellationToken);
            if (!saved)
            {
                await RecordAiOperationAsync(officerId, id, operationId, "Next Best Action", "Rejected", "LeaseOwnershipLost",
                    result.Safety?.Outcome, result.Safety?.ReasonCode,
                    result.Recommendations.SelectMany(item => item.EvidenceReferences).Select(item => item.EvidenceId));
                return Conflict(new { message = "AI generation ownership expired. Retry the request." });
            }
            await TicketAiWorkflowCoordinator.RecalculateManualAggregateAsync(_db, workflow.Id, cancellationToken);
            await RecordAiOperationAsync(officerId, id, operationId, "Next Best Action", "Succeeded", "OutputPersisted",
                result.Safety?.Outcome, result.Safety?.ReasonCode,
                result.Recommendations.SelectMany(item => item.EvidenceReferences).Select(item => item.EvidenceId));
            return Ok(result);
        }
        catch (AiTicketServiceException exception) when (!cancellationToken.IsCancellationRequested)
        {
            await TicketAiWorkflowCoordinator.FailStepAsync(_db, workflow.Id, "Nba", nbaToken.Value,
                workerLease: null, $"AiHttp{exception.StatusCode}", manual: true, cancellationToken);
            await TicketAiWorkflowCoordinator.RecalculateManualAggregateAsync(_db, workflow.Id, cancellationToken);
            await RecordAiOperationAsync(officerId, id, operationId, "Next Best Action", "Failed", $"AiHttp{exception.StatusCode}");
            return StatusCode(exception.StatusCode, new { message = exception.Message });
        }
        catch (Exception) when (cancellationToken.IsCancellationRequested)
        {
            await ReleaseCancelledManualStepAsync(workflow.Id, "Nba", nbaToken.Value);
            await RecordAiOperationAsync(officerId, id, operationId, "Next Best Action", "Cancelled", "RequestCancelled");
            throw;
        }
        catch
        {
            await TicketAiWorkflowCoordinator.FailStepAsync(_db, workflow.Id, "Nba", nbaToken.Value,
                workerLease: null, "ManualGenerationFailure", manual: true, cancellationToken);
            await TicketAiWorkflowCoordinator.RecalculateManualAggregateAsync(_db, workflow.Id, cancellationToken);
            await RecordAiOperationAsync(officerId, id, operationId, "Next Best Action", "Failed", "ManualGenerationFailure");
            return StatusCode(502, new { message = "Next Best Action generation failed." });
        }
    }

    private async Task<IActionResult> GenerateAiResultAsync(
        int ticketId,
        Func<AiTicketContextRequestDto, CancellationToken, Task<AiGeneratedTextResponseDto>> generate,
        string resultKind,
        CancellationToken cancellationToken)
    {
        var officerId = GetOfficerId();
        var ticket = await _db.SupportTickets
            .AsNoTracking()
            .Where(t => t.Id == ticketId && t.AssignedOfficerId == officerId)
            .Select(t => new { t.Subject, t.Description })
            .FirstOrDefaultAsync(cancellationToken);

        if (ticket == null)
            return NotFound(new { message = "Assigned ticket not found." });

        // FastAPI accepts at most 100 messages. Send the latest messages while retaining
        // chronological order for context when older tickets exceed that limit.
        var recentMessages = await _db.TicketMessages
            .AsNoTracking()
            .Where(message => message.SupportTicketId == ticketId)
            .OrderByDescending(message => message.SentAt)
            .ThenByDescending(message => message.Id)
            .Take(100)
            .Select(message => new { message.Id, message.SenderRole, message.Message, message.SentAt })
            .ToListAsync(cancellationToken);

        var operationId = Guid.NewGuid().ToString("N");
        var request = new AiTicketContextRequestDto
        {
            TicketId = ticketId,
            OperationId = operationId,
            Subject = ticket.Subject,
            Description = ticket.Description,
            Messages = recentMessages
                .AsEnumerable()
                .Reverse()
                .Select(message => new AiConversationMessageDto
                {
                    SenderRole = message.SenderRole.ToLowerInvariant(),
                    Message = message.Message,
                    SentAt = message.SentAt
                })
                .ToList()
        };

        var workflow = await EnsureAiWorkflowAsync(ticketId, cancellationToken);
        var step = resultKind;
        var stepToken = await TicketAiWorkflowCoordinator.TryClaimStepAsync(
            _db, workflow.Id, step, workerLease: null, manual: true,
            leaseSeconds: (int)TicketSentimentWorker.ComputeLeaseDuration(180).TotalSeconds,
            cancellationToken);
        if (stepToken is null)
        {
            await RecordAiOperationAsync(officerId, ticketId, operationId, resultKind, "Rejected", "LeaseAlreadyOwned");
            return Conflict(new { message = "AI generation is already running for this ticket. Retry shortly." });
        }

        try
        {
            var generated = await generate(request, cancellationToken);
            if (resultKind == "SuggestedResponse" && generated.Safety?.Outcome is not null and not "IN_SCOPE")
            {
                await ReleaseManualStepAsync(workflow.Id, step, stepToken.Value);
                await RecordAiOperationAsync(officerId, ticketId, operationId, resultKind, "Rejected", "SafetyGate",
                    generated.Safety.Outcome, generated.Safety.ReasonCode);
                return Ok(generated);
            }
            var result = generated.Result;
            var highWatermark = recentMessages.Count == 0 ? 0 : recentMessages[0].Id;
            var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(
                _db, workflow.Id, step, stepToken.Value, workerLease: null, result, highWatermark,
                nbaSentimentState: null, cancellationToken);
            if (!saved)
            {
                await RecordAiOperationAsync(officerId, ticketId, operationId, resultKind, "Rejected", "LeaseOwnershipLost",
                    generated.Safety?.Outcome, generated.Safety?.ReasonCode);
                return Conflict(new { message = "AI generation ownership expired. Retry the request." });
            }
            await TicketAiWorkflowCoordinator.RecalculateManualAggregateAsync(_db, workflow.Id, cancellationToken);
            await RecordAiOperationAsync(officerId, ticketId, operationId, resultKind, "Succeeded", "OutputPersisted",
                generated.Safety?.Outcome, generated.Safety?.ReasonCode);
            return Ok(generated);
        }
        catch (AiTicketServiceException exception) when (!cancellationToken.IsCancellationRequested)
        {
            await TicketAiWorkflowCoordinator.FailStepAsync(_db, workflow.Id, step, stepToken.Value,
                workerLease: null, $"AiHttp{exception.StatusCode}", manual: true, cancellationToken);
            await TicketAiWorkflowCoordinator.RecalculateManualAggregateAsync(_db, workflow.Id, cancellationToken);
            await RecordAiOperationAsync(officerId, ticketId, operationId, resultKind, "Failed", $"AiHttp{exception.StatusCode}");
            return StatusCode(exception.StatusCode, new { message = exception.Message });
        }
        catch (Exception) when (cancellationToken.IsCancellationRequested)
        {
            await ReleaseCancelledManualStepAsync(workflow.Id, step, stepToken.Value);
            await RecordAiOperationAsync(officerId, ticketId, operationId, resultKind, "Cancelled", "RequestCancelled");
            throw;
        }
        catch
        {
            await TicketAiWorkflowCoordinator.FailStepAsync(_db, workflow.Id, step, stepToken.Value,
                workerLease: null, "ManualGenerationFailure", manual: true, cancellationToken);
            await TicketAiWorkflowCoordinator.RecalculateManualAggregateAsync(_db, workflow.Id, cancellationToken);
            await RecordAiOperationAsync(officerId, ticketId, operationId, resultKind, "Failed", "ManualGenerationFailure");
            return StatusCode(502, new { message = "AI generation failed." });
        }
    }

    private async Task<TicketAiWorkflow> EnsureAiWorkflowAsync(int ticketId, CancellationToken cancellationToken)
    {
        var workflow = await _db.TicketAiWorkflows.FirstOrDefaultAsync(item => item.SupportTicketId == ticketId, cancellationToken);
        if (workflow is not null) return workflow;
        workflow = new TicketAiWorkflow { SupportTicketId = ticketId, Status = "Partial" };
        _db.TicketAiWorkflows.Add(workflow);
        await _db.SaveChangesAsync(cancellationToken);
        return workflow;
    }

    private async Task ReleaseCancelledManualStepAsync(long workflowId, string step, Guid token)
    {
        using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try
        {
            if (await TicketAiWorkflowCoordinator.ReleaseManualStepAsync(
                    _db, workflowId, step, token, cleanup.Token))
            {
                await TicketAiWorkflowCoordinator.RecalculateManualAggregateAsync(
                    _db, workflowId, cleanup.Token);
            }
        }
        catch (Exception)
        {
            // The lease expires and can be reclaimed if this bounded cleanup cannot reach the database.
        }
    }

    private async Task ReleaseManualStepAsync(long workflowId, string step, Guid token)
    {
        using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        if (await TicketAiWorkflowCoordinator.ReleaseManualStepAsync(
                _db, workflowId, step, token, cleanup.Token))
        {
            await TicketAiWorkflowCoordinator.RecalculateManualAggregateAsync(
                _db, workflowId, cleanup.Token);
        }
    }

    private async Task RecordAiOperationAsync(
        int officerId,
        int ticketId,
        string operationId,
        string operation,
        string outcome,
        string stage,
        string? safetyOutcome = null,
        string? safetyReason = null,
        IEnumerable<string>? evidenceIds = null)
    {
        var metadata = new
        {
            operation_id = operationId,
            operation,
            provider = "FastAPI/Groq",
            model_version = "Provider-managed; see AI service operation audit",
            verification = outcome == "Succeeded" ? "OutputValidationPassed" : "NotConfirmed",
            safety_outcome = safetyOutcome,
            safety_reason = safetyReason,
            evidence_ids = (evidenceIds ?? []).Where(value => !string.IsNullOrWhiteSpace(value)).Distinct().Take(4).ToArray(),
            outcome,
            stage
        };
        try
        {
            await _auditLog.LogAsync(officerId, $"AI {operation} {outcome}", "SupportTicket", ticketId,
                JsonSerializer.Serialize(metadata));
        }
        catch (Exception)
        {
            _logger?.LogWarning("AI operation audit write failed; operation_id={OperationId} ticket_id={TicketId}.", operationId, ticketId);
        }
    }

    // Get one assigned ticket
    [HttpGet("{id:int}")]
    public async Task<IActionResult> GetTicketById(int id)
    {
        var officerId = GetOfficerId();

        var ticket = await _db.SupportTickets
            .AsNoTracking()
            .Where(t =>
                t.Id == id &&
                t.AssignedOfficerId == officerId)
            .Select(t => new SupportTicketResponseDto
            {
                Id = t.Id,
                UserId = t.UserId,
                AssignedOfficerId = t.AssignedOfficerId,
                Subject = t.Subject,
                Description = t.Description,
                Status = t.Status,
                Priority = t.Priority,
                CreatedAt = t.CreatedAt,
                UpdatedAt = t.UpdatedAt
            })
            .FirstOrDefaultAsync();

        if (ticket == null)
            return NotFound(new { message = "Assigned ticket not found." });

        return Ok(ticket);
    }

    // Update ticket status
    [HttpPut("{id:int}/status")]
    public async Task<IActionResult> UpdateTicketStatus(
        int id,
        UpdateTicketStatusRequestDto request)
    {
        var officerId = GetOfficerId();

        var allowedStatuses = new[]
        {
            "Open", "InProgress", "Resolved", "Closed"
        };

        if (!allowedStatuses.Contains(request.Status))
        {
            return BadRequest(new
            {
                message = "Invalid ticket status."
            });
        }

        var ticket = await _db.SupportTickets
            .FirstOrDefaultAsync(t =>
                t.Id == id &&
                t.AssignedOfficerId == officerId);

        if (ticket == null)
            return NotFound(new { message = "Assigned ticket not found." });

        if (ticket.Status == "Closed")
            return BadRequest(new
            {
                message = "Closed tickets cannot be updated."
            });

        var oldStatus = ticket.Status;

        await using var transaction = await _db.Database.BeginTransactionAsync();
        ticket.Status = request.Status;
        ticket.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();

        await _notifications.CreateAsync(
            ticket.UserId,
            "Support Ticket Updated",
            $"Your ticket #{ticket.Id} status changed to {ticket.Status}."
        );

        await _auditLog.LogAsync(
            officerId,
            "Support Ticket Status Updated",
            "SupportTicket",
            ticket.Id,
            $"Officer changed ticket status from {oldStatus} to {ticket.Status}."
        );
        await transaction.CommitAsync();

        return Ok(new
        {
            message = "Ticket status updated successfully.",
            ticketId = ticket.Id,
            status = ticket.Status
        });
    }

    // Get messages for an assigned ticket
    [HttpGet("{id:int}/messages")]
    public async Task<IActionResult> GetMessages(int id)
    {
        var officerId = GetOfficerId();

        var ownsAssignment = await _db.SupportTickets
            .AnyAsync(t =>
                t.Id == id &&
                t.AssignedOfficerId == officerId);

        if (!ownsAssignment)
            return NotFound(new { message = "Assigned ticket not found." });

        var messages = await _db.TicketMessages
            .AsNoTracking()
            .Where(m => m.SupportTicketId == id)
            .OrderBy(m => m.SentAt)
            .Select(m => new TicketMessageResponseDto
            {
                Id = m.Id,
                SupportTicketId = m.SupportTicketId,
                SenderUserId = m.SenderUserId,
                SenderRole = m.SenderRole,
                Message = m.Message,
                SentAt = m.SentAt
            })
            .ToListAsync();

        return Ok(messages);
    }

    // Officer replies to customer
    [HttpPost("{id:int}/messages")]
    public async Task<IActionResult> SendMessage(
        int id,
        CreateTicketMessageRequestDto request)
    {
        var officerId = GetOfficerId();

        var ticket = await _db.SupportTickets
            .FirstOrDefaultAsync(t =>
                t.Id == id &&
                t.AssignedOfficerId == officerId);

        if (ticket == null)
            return NotFound(new { message = "Assigned ticket not found." });

        if (ticket.Status == "Closed")
            return BadRequest(new
            {
                message = "This ticket is closed and cannot receive new messages."
            });

        var messageText = request.Message.Trim();

        if (string.IsNullOrWhiteSpace(messageText))
            return BadRequest(new { message = "Message cannot be empty." });

        var message = new TicketMessage
        {
            SupportTicketId = ticket.Id,
            SenderUserId = officerId,
            SenderRole = "Officer",
            Message = messageText,
            SentAt = DateTime.UtcNow
        };

        await using var transaction = await _db.Database.BeginTransactionAsync();
        _db.TicketMessages.Add(message);

        ticket.UpdatedAt = DateTime.UtcNow;

        await _db.SaveChangesAsync();

        await _notifications.CreateAsync(
            ticket.UserId,
            "New Support Reply",
            $"An officer replied to your support ticket #{ticket.Id}."
        );

        await _auditLog.LogAsync(
            officerId,
            "Support Ticket Message Sent",
            "SupportTicket",
            ticket.Id,
            "Officer sent a reply to the customer."
        );
        await transaction.CommitAsync();

        return Ok(new
        {
            message = "Reply sent successfully.",
            data = new TicketMessageResponseDto
            {
                Id = message.Id,
                SupportTicketId = message.SupportTicketId,
                SenderUserId = message.SenderUserId,
                SenderRole = message.SenderRole,
                Message = message.Message,
                SentAt = message.SentAt
            }
        });
    }
}
