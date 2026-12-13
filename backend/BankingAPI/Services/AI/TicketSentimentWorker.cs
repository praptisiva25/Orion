using BankingAPI.Data;
using BankingAPI.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BankingAPI.Services.AI;

public sealed class TicketSentimentWorker(
    IServiceScopeFactory scopeFactory,
    ILogger<TicketSentimentWorker> logger,
    IOptions<AiServiceOptions> aiOptions) : BackgroundService
{
    private const int MaxAttempts = 8;
    private readonly int _leaseSeconds = (int)ComputeLeaseDuration(aiOptions.Value.TimeoutSeconds).TotalSeconds;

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
                var processed = await ProcessOneSentimentAsync(stoppingToken);
                if (!processed)
                    await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                logger.LogWarning(
                    exception,
                    "Ticket sentiment worker cycle failed; failureCategory={FailureCategory}.",
                    exception.GetType().Name);
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }

    // Ticket AI content is generated only by the authenticated Officer endpoints.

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
            logger.LogWarning(
                exception,
                "Ticket sentiment job {JobId} failed; failureCategory={FailureCategory}.",
                jobId.Value,
                exception.Kind);
            await RecordFailureAsync(jobId.Value, lease,
                exception.Kind == SentimentFailureKind.Transient, exception.Kind.ToString(), cancellationToken);
        }
        catch (DbUpdateException exception)
        {
            var transient = PersistenceFailureClassifier.IsTransient(exception);
            logger.LogWarning(
                exception,
                "Ticket sentiment result persistence failed; failureCategory={FailureCategory}; retryable={Retryable}.",
                transient ? "TransientPersistenceFailure" : "PermanentPersistenceFailure",
                transient);
            await RecordFailureAsync(jobId.Value, lease, transient,
                transient ? "TransientPersistenceFailure" : "PermanentPersistenceFailure", cancellationToken);
        }
        catch (Exception exception)
        {
            logger.LogWarning(
                exception,
                "Ticket sentiment job {JobId} processing failed; failureCategory={FailureCategory}.",
                jobId.Value,
                "ProcessingFailure");
            await RecordFailureAsync(jobId.Value, lease, true, "ProcessingFailure", cancellationToken);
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
