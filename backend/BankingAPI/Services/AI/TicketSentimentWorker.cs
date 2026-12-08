using BankingAPI.Data;
using BankingAPI.DTOs.AI;
using BankingAPI.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using System.Text.Json;

namespace BankingAPI.Services.AI;

public sealed class TicketSentimentWorker(
    IServiceScopeFactory scopeFactory,
    ILogger<TicketSentimentWorker> logger,
    IOptions<AiServiceOptions> aiOptions) : BackgroundService
{
    private const int MaxAttempts = 8;
    private readonly int _leaseSeconds = (int)ComputeLeaseDuration(aiOptions.Value.TimeoutSeconds).TotalSeconds;
    private bool _preferWorkflow;

    public static TimeSpan ComputeRetryDelay(int attempt) =>
        TimeSpan.FromSeconds(Math.Min(1800, 10 * Math.Pow(2, Math.Max(0, attempt - 1))));

    public static TimeSpan ComputeLeaseDuration(int timeoutSeconds)
    {
        var safeTimeout = timeoutSeconds is >= 1 and <= 180 ? timeoutSeconds : 75;
        return TimeSpan.FromSeconds(safeTimeout + 60);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var processed = _preferWorkflow
                    ? await ProcessOneWorkflowAsync(stoppingToken)
                    : await ProcessOneSentimentAsync(stoppingToken);
                if (!processed)
                    processed = _preferWorkflow
                        ? await ProcessOneSentimentAsync(stoppingToken)
                        : await ProcessOneWorkflowAsync(stoppingToken);
                if (processed) _preferWorkflow = !_preferWorkflow;
                if (!processed)
                    await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch
            {
                // Do not attach exception/request content; any upstream details may be sensitive.
                logger.LogWarning("Ticket sentiment worker cycle failed.");
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }

    private async Task<bool> ProcessOneWorkflowAsync(CancellationToken cancellationToken)
    {
        var lease = Guid.NewGuid();
        long? workflowId;
        await using (var scope = scopeFactory.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketAiWorkflows"
                SET "Status" = 'Pending', "LeaseToken" = NULL, "LeaseExpiresAt" = NULL,
                    "SummaryStatus" = CASE WHEN "ActiveStep" = 'Summary' AND "SummaryAttempts" >= {TicketAiWorkflowCoordinator.MaxStepAttempts} THEN 'Failed' ELSE "SummaryStatus" END,
                    "SummaryErrorCategory" = CASE WHEN "ActiveStep" = 'Summary' AND "SummaryAttempts" >= {TicketAiWorkflowCoordinator.MaxStepAttempts} THEN 'WorkerLeaseExpired' ELSE "SummaryErrorCategory" END,
                    "SuggestedResponseStatus" = CASE WHEN "ActiveStep" = 'SuggestedResponse' AND "SuggestedResponseAttempts" >= {TicketAiWorkflowCoordinator.MaxStepAttempts} THEN 'Failed' ELSE "SuggestedResponseStatus" END,
                    "SuggestedResponseErrorCategory" = CASE WHEN "ActiveStep" = 'SuggestedResponse' AND "SuggestedResponseAttempts" >= {TicketAiWorkflowCoordinator.MaxStepAttempts} THEN 'WorkerLeaseExpired' ELSE "SuggestedResponseErrorCategory" END,
                    "NbaStatus" = CASE WHEN "ActiveStep" = 'Nba' AND "NbaAttempts" >= {TicketAiWorkflowCoordinator.MaxStepAttempts} THEN 'Failed' ELSE "NbaStatus" END,
                    "NbaErrorCategory" = CASE WHEN "ActiveStep" = 'Nba' AND "NbaAttempts" >= {TicketAiWorkflowCoordinator.MaxStepAttempts} THEN 'WorkerLeaseExpired' ELSE "NbaErrorCategory" END,
                    "ActiveStep" = NULL, "ActiveStepLeaseToken" = NULL, "ActiveStepLeaseExpiresAt" = NULL,
                    "ActiveStepPriorStatus" = NULL, "NextAttemptAt" = now(), "UpdatedAt" = now()
                WHERE "Status" = 'Processing' AND "LeaseExpiresAt" < now();
                """, cancellationToken);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketAiWorkflows"
                SET "Status" = 'Failed', "LastFailureCategory" = 'StepFailure', "CompletedAt" = NULL
                WHERE "Status" = 'Pending' AND "LeaseToken" IS NULL AND "ActiveStep" IS NULL
                  AND "SummaryStatus" IN ('Completed', 'NotRequested', 'Failed')
                  AND "SuggestedResponseStatus" IN ('Completed', 'NotRequested', 'Failed')
                  AND "NbaStatus" IN ('Completed', 'NotRequested', 'Failed')
                  AND ("SummaryStatus" = 'Failed' OR "SuggestedResponseStatus" = 'Failed' OR "NbaStatus" = 'Failed');
                """, cancellationToken);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketAiWorkflows"
                SET "Status" = 'Completed', "CompletedAt" = now(), "LastFailureCategory" = NULL
                WHERE "Status" = 'Pending' AND "LeaseToken" IS NULL AND "ActiveStep" IS NULL
                  AND "SummaryStatus" IN ('Completed', 'NotRequested')
                  AND "SuggestedResponseStatus" IN ('Completed', 'NotRequested')
                  AND "NbaStatus" IN ('Completed', 'NotRequested');
                """, cancellationToken);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketAiWorkflows"
                SET "Status" = 'Pending', "LeaseToken" = NULL, "LeaseExpiresAt" = NULL,
                    "NextAttemptAt" = now(), "UpdatedAt" = now()
                WHERE "Status" = 'Processing' AND "LeaseExpiresAt" < now() AND "Attempts" < {MaxAttempts};
                """, cancellationToken);
            var ids = await db.Database.SqlQuery<long>($"""
                WITH candidate AS (
                    SELECT workflow."Id" FROM "TicketAiWorkflows" workflow
                    WHERE workflow."Status" IN ('Pending', 'WaitingForSentiment')
                      AND workflow."NextAttemptAt" <= now()
                      AND (workflow."ActiveStep" IS NULL OR workflow."ActiveStepLeaseExpiresAt" < now())
                      AND (
                        (workflow."SummaryStatus" = 'Pending' AND workflow."SummaryAttempts" < {TicketAiWorkflowCoordinator.MaxStepAttempts}) OR
                        (workflow."SuggestedResponseStatus" = 'Pending' AND workflow."SuggestedResponseAttempts" < {TicketAiWorkflowCoordinator.MaxStepAttempts}) OR
                        (workflow."NbaStatus" = 'Pending' AND workflow."NbaAttempts" < {TicketAiWorkflowCoordinator.MaxStepAttempts} AND NOT EXISTS (
                            SELECT 1 FROM "TicketSentimentJobs" sentiment_job
                            WHERE sentiment_job."SupportTicketId" = workflow."SupportTicketId"
                              AND sentiment_job."EventSequence" <= COALESCE(workflow."InputEventSequence", 0)
                              AND sentiment_job."Status" NOT IN ('Completed', 'Failed')
                        ))
                      )
                    ORDER BY workflow."CreatedAt", workflow."Id" FOR UPDATE SKIP LOCKED LIMIT 1
                )
                UPDATE "TicketAiWorkflows" workflow
                SET "Status" = 'Processing', "LeaseToken" = {lease},
                    "LeaseExpiresAt" = now() + make_interval(secs => {_leaseSeconds * 4}),
                    "Attempts" = workflow."Attempts" + 1, "UpdatedAt" = now()
                FROM candidate WHERE workflow."Id" = candidate."Id"
                RETURNING workflow."Id" AS "Value"
                """).ToListAsync(cancellationToken);
            workflowId = ids.Count == 0 ? null : ids[0];
            await transaction.CommitAsync(cancellationToken);
        }
        if (workflowId is null or 0) return false;

        await using var workScope = scopeFactory.CreateAsyncScope();
        var workDb = workScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var workflow = await workDb.TicketAiWorkflows.FirstAsync(
            item => item.Id == workflowId && item.LeaseToken == lease, cancellationToken);
        var snapshot = await GetOrCaptureSnapshotAsync(workDb, workflow, cancellationToken);
        var conversation = snapshot.MessageHighWatermark is int highWatermark
            ? await workDb.TicketMessages.AsNoTracking()
                .Where(message => message.SupportTicketId == snapshot.TicketId && message.Id <= highWatermark)
                .OrderByDescending(message => message.SentAt).ThenByDescending(message => message.Id)
                .Take(100).Select(message => new { message.SenderRole, message.Message })
                .ToListAsync(cancellationToken)
            : [];
        conversation.Reverse();
        var ticketContext = new AiTicketContextRequestDto
        {
            Subject = snapshot.Subject,
            Description = snapshot.Description,
            Messages = conversation.Select(message => new AiConversationMessageDto
            {
                SenderRole = message.SenderRole.ToLowerInvariant(),
                Message = message.Message
            }).ToList()
        };
        var nbaMessages = conversation.Where(message => message.SenderRole.Equals("Customer", StringComparison.OrdinalIgnoreCase))
            .Select(message => new AiCustomerMessageDto { Message = message.Message }).ToList();
        var location = snapshot.CustomerCity is null && snapshot.CustomerState is null ? null : new AiCustomerContextDto
        {
            City = snapshot.CustomerCity,
            State = snapshot.CustomerState
        };
        var ai = workScope.ServiceProvider.GetRequiredService<IAiTicketService>();

        var summaryToken = await TicketAiWorkflowCoordinator.TryClaimStepAsync(
            workDb, workflow.Id, "Summary", lease, manual: false, _leaseSeconds, cancellationToken);
        if (summaryToken is Guid claimedSummary)
        {
            try
            {
                var summary = await ai.GenerateSummaryAsync(ticketContext, cancellationToken);
                var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(workDb, workflow.Id, "Summary", claimedSummary,
                    lease, summary, snapshot.MessageHighWatermark ?? 0, null, cancellationToken);
                if (!saved) return true;
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { throw; }
            catch (Exception error)
            {
                await TicketAiWorkflowCoordinator.FailStepAsync(workDb, workflow.Id, "Summary", claimedSummary,
                    lease, ErrorCategory(error), manual: false, cancellationToken);
            }
        }
        var responseToken = await TicketAiWorkflowCoordinator.TryClaimStepAsync(
            workDb, workflow.Id, "SuggestedResponse", lease, manual: false, _leaseSeconds, cancellationToken);
        if (responseToken is Guid claimedResponse)
        {
            try
            {
                var responseDraft = await ai.GenerateSuggestedResponseAsync(ticketContext, cancellationToken);
                var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(workDb, workflow.Id, "SuggestedResponse", claimedResponse,
                    lease, responseDraft, snapshot.MessageHighWatermark ?? 0, null, cancellationToken);
                if (!saved) return true;
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { throw; }
            catch (Exception error)
            {
                await TicketAiWorkflowCoordinator.FailStepAsync(workDb, workflow.Id, "SuggestedResponse", claimedResponse,
                    lease, ErrorCategory(error), manual: false, cancellationToken);
            }
        }

        var initialSentimentJob = await workDb.TicketSentimentJobs.AsNoTracking()
            .Where(job => job.SupportTicketId == workflow.SupportTicketId && job.EventSequence == 0)
            .Select(job => new { job.Status })
            .FirstOrDefaultAsync(cancellationToken);
        var sentimentStillRunning = await workDb.TicketSentimentJobs.AsNoTracking()
            .AnyAsync(job => job.SupportTicketId == workflow.SupportTicketId &&
                job.EventSequence <= snapshot.CustomerMessageSequence &&
                job.Status != "Completed" && job.Status != "Failed", cancellationToken);
        if (sentimentStillRunning)
        {
            await FinalizeWorkflowAsync(workDb, workflow.Id, lease, waitingForSentiment: true, cancellationToken);
            return true;
        }

        var nbaToken = await TicketAiWorkflowCoordinator.TryClaimStepAsync(
            workDb, workflow.Id, "Nba", lease, manual: false, _leaseSeconds, cancellationToken);
        if (nbaToken is Guid claimedNba)
        {
            var sentiment = await workDb.TicketSentiments.AsNoTracking()
                .Where(item => item.SupportTicketId == snapshot.TicketId && item.EventSequence <= snapshot.CustomerMessageSequence)
                .OrderByDescending(item => item.EventSequence).ThenByDescending(item => item.Id)
                .Select(item => new { item.SentimentLabel, item.Confidence })
                .FirstOrDefaultAsync(cancellationToken);
            var sentimentState = sentiment is not null ? "Available" : initialSentimentJob is null
                ? "InitialJobMissing" : initialSentimentJob.Status == "Failed"
                    ? "UnavailableAfterInitialFailure" : "NoSuccessfulSentiment";
            if (sentiment is null)
                logger.LogWarning("NBA is proceeding without sentiment; state={SentimentState}.", sentimentState);
            try
            {
                var request = new AiNextBestActionRequestDto
                {
                    TicketId = snapshot.TicketId,
                    Subject = snapshot.Subject,
                    Description = snapshot.Description,
                    Status = snapshot.Status,
                    Priority = snapshot.Priority,
                    Messages = nbaMessages,
                    LatestSentiment = sentiment is null ? null : new AiLatestSentimentDto
                    {
                        Label = sentiment.SentimentLabel.ToLowerInvariant(),
                        Confidence = sentiment.Confidence
                    },
                    CustomerContext = location
                };
                var result = await ai.GenerateNextBestActionAsync(request, cancellationToken);
                var json = JsonSerializer.Serialize(result, new JsonSerializerOptions(JsonSerializerDefaults.Web));
                var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(workDb, workflow.Id, "Nba", claimedNba,
                    lease, json, snapshot.MessageHighWatermark ?? 0, sentimentState, cancellationToken);
                if (!saved) return true;
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { throw; }
            catch (Exception error)
            {
                await workDb.TicketAiWorkflows.Where(item => item.Id == workflow.Id && item.LeaseToken == lease &&
                        item.ActiveStep == "Nba" && item.ActiveStepLeaseToken == claimedNba)
                    .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.NbaSentimentState, sentimentState), cancellationToken);
                await TicketAiWorkflowCoordinator.FailStepAsync(workDb, workflow.Id, "Nba", claimedNba,
                    lease, ErrorCategory(error), manual: false, cancellationToken);
            }
        }
        await FinalizeWorkflowAsync(workDb, workflow.Id, lease, waitingForSentiment: false, cancellationToken);
        return true;
    }

    private async Task<TicketAiWorkflowInputSnapshot> GetOrCaptureSnapshotAsync(
        ApplicationDbContext db, TicketAiWorkflow workflow, CancellationToken cancellationToken)
    {
        var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        if (!string.IsNullOrWhiteSpace(workflow.InputSnapshotJson))
            return JsonSerializer.Deserialize<TicketAiWorkflowInputSnapshot>(workflow.InputSnapshotJson, jsonOptions)
                ?? throw new InvalidOperationException("AI workflow input snapshot is invalid.");

        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var ticket = await db.SupportTickets.FromSqlInterpolated(
                $"SELECT * FROM \"SupportTickets\" WHERE \"Id\" = {workflow.SupportTicketId} FOR UPDATE")
            .AsNoTracking().FirstAsync(cancellationToken);
        var messageHighWatermark = await db.TicketMessages.AsNoTracking()
            .Where(message => message.SupportTicketId == ticket.Id)
            .Select(message => (int?)message.Id)
            .MaxAsync(cancellationToken);
        var location = await db.CustomerProfiles.AsNoTracking()
            .Where(profile => profile.UserId == ticket.UserId)
            .Select(profile => new AiCustomerContextDto
            {
                City = string.IsNullOrWhiteSpace(profile.City) ? null : profile.City.Trim(),
                State = string.IsNullOrWhiteSpace(profile.State) ? null : profile.State.Trim()
            }).FirstOrDefaultAsync(cancellationToken);
        var snapshot = new TicketAiWorkflowInputSnapshot
        {
            TicketId = ticket.Id,
            Subject = ticket.Subject,
            Description = ticket.Description,
            Status = ticket.Status,
            Priority = ticket.Priority,
            MessageHighWatermark = messageHighWatermark,
            CustomerMessageSequence = ticket.SentimentEventSequence,
            CustomerCity = location?.City,
            CustomerState = location?.State,
            CapturedAt = DateTime.UtcNow
        };
        var snapshotJson = JsonSerializer.Serialize(snapshot, jsonOptions);
        var saved = await db.TicketAiWorkflows
            .Where(item => item.Id == workflow.Id && item.LeaseToken == workflow.LeaseToken &&
                item.LeaseExpiresAt > DateTime.UtcNow && item.InputSnapshotJson == null)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(item => item.InputSnapshotJson, snapshotJson)
                .SetProperty(item => item.InputMessageHighWatermark, messageHighWatermark)
                .SetProperty(item => item.InputEventSequence, ticket.SentimentEventSequence), cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        if (saved == 1) return snapshot;
        var firstSnapshot = await db.TicketAiWorkflows.AsNoTracking()
            .Where(item => item.Id == workflow.Id)
            .Select(item => item.InputSnapshotJson)
            .FirstOrDefaultAsync(cancellationToken);
        return JsonSerializer.Deserialize<TicketAiWorkflowInputSnapshot>(firstSnapshot!, jsonOptions)
            ?? throw new InvalidOperationException("AI workflow input snapshot could not be captured.");
    }

    private async Task FinalizeWorkflowAsync(
        ApplicationDbContext db, long workflowId, Guid lease, bool waitingForSentiment,
        CancellationToken cancellationToken)
    {
        var row = await db.TicketAiWorkflows.AsNoTracking().Where(item => item.Id == workflowId && item.LeaseToken == lease)
            .Select(item => new
            {
                item.SummaryStatus,
                item.SuggestedResponseStatus,
                item.NbaStatus,
                item.SummaryAttempts,
                item.SuggestedResponseAttempts,
                item.NbaAttempts,
                item.ActiveStep,
                item.ActiveStepLeaseExpiresAt
            }).FirstOrDefaultAsync(cancellationToken);
        if (row is null) return;

        var statuses = new[] { row.SummaryStatus, row.SuggestedResponseStatus, row.NbaStatus };
        var complete = statuses.All(status => status is "Completed" or "NotRequested");
        var terminal = statuses.All(status => status is "Completed" or "NotRequested" or "Failed");
        var nextStatus = complete ? "Completed" : waitingForSentiment ? "WaitingForSentiment"
            : terminal ? "Failed" : "Pending";
        var now = DateTime.UtcNow;
        var failed = statuses.Any(status => status == "Failed");
        var retryAttempt = new[] { row.SummaryAttempts, row.SuggestedResponseAttempts, row.NbaAttempts }.Max();
        var nextAttempt = waitingForSentiment ? now : now.Add(ComputeRetryDelay(Math.Max(1, retryAttempt)));
        await db.TicketAiWorkflows.Where(item => item.Id == workflowId && item.LeaseToken == lease &&
                item.LeaseExpiresAt > now)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(item => item.Status, nextStatus)
                .SetProperty(item => item.NbaSentimentState, item => waitingForSentiment
                    ? "WaitingForSentiment" : item.NbaSentimentState == "WaitingForSentiment"
                        ? "WaitingForInitial" : item.NbaSentimentState)
                .SetProperty(item => item.CompletedAt, complete ? now : (DateTime?)null)
                .SetProperty(item => item.LastFailureCategory, complete ? null : failed ? "StepFailure" : null)
                .SetProperty(item => item.NextAttemptAt, nextAttempt)
                .SetProperty(item => item.UpdatedAt, now)
                .SetProperty(item => item.LeaseToken, (Guid?)null)
                .SetProperty(item => item.LeaseExpiresAt, (DateTime?)null), cancellationToken);
    }

    private static string ErrorCategory(Exception error) => error is AiTicketServiceException aiError
        ? $"AiHttp{aiError.StatusCode}"
        : "ProcessingFailure";

    private async Task<bool> ProcessOneSentimentAsync(CancellationToken cancellationToken)
    {
        var lease = Guid.NewGuid();
        long? jobId;
        await using (var scope = scopeFactory.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketSentimentJobs"
                SET "Status" = 'Failed', "LastFailureCategory" = 'RetryLimit', "UpdatedAt" = now()
                WHERE "Status" = 'Processing' AND "LeaseExpiresAt" < now() AND "Attempts" >= {MaxAttempts};
                """, cancellationToken);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketSentimentJobs"
                SET "Status" = 'Pending', "LeaseToken" = NULL, "LeaseExpiresAt" = NULL,
                    "NextAttemptAt" = now(), "UpdatedAt" = now()
                WHERE "Status" = 'Processing' AND "LeaseExpiresAt" < now() AND "Attempts" < {MaxAttempts};
                """, cancellationToken);

            var claimedIds = await db.Database.SqlQuery<long>($"""
                WITH candidate AS (
                    SELECT "Id" FROM "TicketSentimentJobs"
                    WHERE "Status" = 'Pending' AND "NextAttemptAt" <= now() AND "Attempts" < {MaxAttempts}
                    ORDER BY "CreatedAt", "Id"
                    FOR UPDATE SKIP LOCKED
                    LIMIT 1
                )
                UPDATE "TicketSentimentJobs" job
                SET "Status" = 'Processing', "LeaseToken" = {lease},
                    "LeaseExpiresAt" = now() + make_interval(secs => {_leaseSeconds}),
                    "Attempts" = job."Attempts" + 1, "UpdatedAt" = now()
                FROM candidate WHERE job."Id" = candidate."Id"
                RETURNING job."Id" AS "Value"
                """).ToListAsync(cancellationToken);
            jobId = claimedIds.Count == 0 ? null : claimedIds[0];
            await transaction.CommitAsync(cancellationToken);
        }

        if (jobId is null or 0)
            return false;

        try
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var client = scope.ServiceProvider.GetRequiredService<ISentimentAnalysisClient>();
            var job = await db.TicketSentimentJobs.AsNoTracking()
                .FirstAsync(j => j.Id == jobId && j.LeaseToken == lease, cancellationToken);
            var ticket = await db.SupportTickets.AsNoTracking()
                .FirstAsync(t => t.Id == job.SupportTicketId, cancellationToken);
            var text = await TicketSentimentContextBuilder.BuildAnalysisTextAsync(db, ticket, job, cancellationToken);
            var result = await client.AnalyzeAsync(text, cancellationToken);

            await using var completionScope = scopeFactory.CreateAsyncScope();
            var completionDb = completionScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            await using var completionTransaction = await completionDb.Database.BeginTransactionAsync(cancellationToken);
            var completed = await completionDb.Database.ExecuteSqlInterpolatedAsync($"""
                WITH lease_row AS MATERIALIZED (
                    SELECT "Id" FROM "TicketSentimentJobs" WHERE "Id" = {jobId} FOR UPDATE
                )
                UPDATE "TicketSentimentJobs" AS job
                SET "Status" = 'Completed', "LeaseToken" = NULL, "LeaseExpiresAt" = NULL,
                    "LastFailureCategory" = NULL, "UpdatedAt" = clock_timestamp()
                FROM lease_row
                WHERE job."Id" = lease_row."Id" AND job."Status" = 'Processing'
                  AND job."LeaseToken" = {lease}
                  AND job."LeaseExpiresAt" > clock_timestamp();
                """, cancellationToken);
            if (completed == 1)
            {
                completionDb.TicketSentiments.Add(new TicketSentiment
                {
                    SupportTicketId = job.SupportTicketId,
                    TicketMessageId = job.TicketMessageId,
                    JobId = job.Id,
                    EventSequence = job.EventSequence,
                    AnalysisStage = job.AnalysisStage,
                    SentimentLabel = result.Label,
                    Confidence = result.Confidence,
                    ModelName = result.ModelName,
                    ModelRevision = result.ModelVersion,
                    AnalyzedAt = DateTime.UtcNow
                });
                await completionDb.SaveChangesAsync(cancellationToken);
            }
            else
            {
                logger.LogDebug("Sentiment worker lost its lease before result persistence.");
            }
            await completionTransaction.CommitAsync(cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (SentimentServiceException exception)
        {
            await RecordFailureAsync(jobId.Value, lease,
                exception.Kind == SentimentFailureKind.Transient, exception.Kind.ToString(), cancellationToken);
        }
        catch (DbUpdateException exception)
        {
            var transient = PersistenceFailureClassifier.IsTransient(exception);
            await RecordFailureAsync(jobId.Value, lease, transient,
                transient ? "TransientPersistenceFailure" : "PermanentPersistenceFailure", cancellationToken);
            logger.LogWarning("Ticket sentiment result persistence failed; retryable={Retryable}.", transient);
        }
        catch
        {
            await RecordFailureAsync(jobId.Value, lease, true, "ProcessingFailure", cancellationToken);
            logger.LogWarning("Ticket sentiment job processing failed.");
        }

        return true;
    }

    private async Task RecordFailureAsync(long jobId, Guid lease, bool transient, string category,
        CancellationToken cancellationToken)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var job = await db.TicketSentimentJobs.FirstOrDefaultAsync(
            j => j.Id == jobId && j.Status == "Processing" && j.LeaseToken == lease &&
                j.LeaseExpiresAt > DateTime.UtcNow, cancellationToken);
        if (job is null)
            return;

        job.LastFailureCategory = category;
        job.LeaseToken = null;
        job.LeaseExpiresAt = null;
        job.UpdatedAt = DateTime.UtcNow;
        if (!transient || job.Attempts >= MaxAttempts)
        {
            job.Status = "Failed";
        }
        else
        {
            job.Status = "Pending";
            job.NextAttemptAt = DateTime.UtcNow.Add(ComputeRetryDelay(job.Attempts));
        }
        await db.SaveChangesAsync(cancellationToken);
    }
}
