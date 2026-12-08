using BankingAPI.Data;
using BankingAPI.Models;
using Microsoft.EntityFrameworkCore;

namespace BankingAPI.Services.AI;

/// <summary>Database-conditional claims and writes shared by the worker and manual officer routes.</summary>
public static class TicketAiWorkflowCoordinator
{
    public const int MaxStepAttempts = 8;

    public static async Task<Guid?> TryClaimStepAsync(
        ApplicationDbContext db,
        long workflowId,
        string step,
        Guid? workerLease,
        bool manual,
        int leaseSeconds,
        CancellationToken cancellationToken)
    {
        var token = Guid.NewGuid();
        var now = DateTime.UtcNow;
        var query = db.TicketAiWorkflows.Where(workflow => workflow.Id == workflowId &&
            (workflow.ActiveStep == null || workflow.ActiveStepLeaseExpiresAt < now));
        if (manual)
            query = query.Where(workflow => workflow.LeaseToken == null || workflow.LeaseExpiresAt < now);
        else
            query = query.Where(workflow => workflow.LeaseToken == workerLease &&
                workflow.LeaseExpiresAt > now && workflow.Status == "Processing");

        int affected = step switch
        {
            "Summary" => await query.Where(workflow => manual ||
                    (workflow.SummaryStatus == "Pending" && workflow.SummaryAttempts < MaxStepAttempts))
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(workflow => workflow.ActiveStep, step)
                    .SetProperty(workflow => workflow.ActiveStepLeaseToken, token)
                    .SetProperty(workflow => workflow.ActiveStepLeaseExpiresAt, now.AddSeconds(leaseSeconds))
                    .SetProperty(workflow => workflow.ActiveStepPriorStatus, workflow => workflow.SummaryStatus)
                    .SetProperty(workflow => workflow.LeaseToken, workflow => manual ? null : workflow.LeaseToken)
                    .SetProperty(workflow => workflow.LeaseExpiresAt, workflow => manual ? null : workflow.LeaseExpiresAt)
                    .SetProperty(workflow => workflow.Status, workflow => manual && workflow.Status == "Processing" ? "Pending" : workflow.Status)
                    .SetProperty(workflow => workflow.SummaryAttempts,
                        workflow => manual ? workflow.SummaryAttempts : workflow.SummaryAttempts + 1), cancellationToken),
            "SuggestedResponse" => await query.Where(workflow => manual ||
                    (workflow.SuggestedResponseStatus == "Pending" && workflow.SuggestedResponseAttempts < MaxStepAttempts))
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(workflow => workflow.ActiveStep, step)
                    .SetProperty(workflow => workflow.ActiveStepLeaseToken, token)
                    .SetProperty(workflow => workflow.ActiveStepLeaseExpiresAt, now.AddSeconds(leaseSeconds))
                    .SetProperty(workflow => workflow.ActiveStepPriorStatus, workflow => workflow.SuggestedResponseStatus)
                    .SetProperty(workflow => workflow.LeaseToken, workflow => manual ? null : workflow.LeaseToken)
                    .SetProperty(workflow => workflow.LeaseExpiresAt, workflow => manual ? null : workflow.LeaseExpiresAt)
                    .SetProperty(workflow => workflow.Status, workflow => manual && workflow.Status == "Processing" ? "Pending" : workflow.Status)
                    .SetProperty(workflow => workflow.SuggestedResponseAttempts,
                        workflow => manual ? workflow.SuggestedResponseAttempts : workflow.SuggestedResponseAttempts + 1), cancellationToken),
            "Nba" => await query.Where(workflow => manual ||
                    (workflow.NbaStatus == "Pending" && workflow.NbaAttempts < MaxStepAttempts))
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(workflow => workflow.ActiveStep, step)
                    .SetProperty(workflow => workflow.ActiveStepLeaseToken, token)
                    .SetProperty(workflow => workflow.ActiveStepLeaseExpiresAt, now.AddSeconds(leaseSeconds))
                    .SetProperty(workflow => workflow.ActiveStepPriorStatus, workflow => workflow.NbaStatus)
                    .SetProperty(workflow => workflow.LeaseToken, workflow => manual ? null : workflow.LeaseToken)
                    .SetProperty(workflow => workflow.LeaseExpiresAt, workflow => manual ? null : workflow.LeaseExpiresAt)
                    .SetProperty(workflow => workflow.Status, workflow => manual && workflow.Status == "Processing" ? "Pending" : workflow.Status)
                    .SetProperty(workflow => workflow.NbaAttempts,
                        workflow => manual ? workflow.NbaAttempts : workflow.NbaAttempts + 1), cancellationToken),
            _ => throw new ArgumentOutOfRangeException(nameof(step))
        };
        return affected == 1 ? token : null;
    }

    public static async Task<bool> CompleteStepAsync(
        ApplicationDbContext db,
        long workflowId,
        string step,
        Guid token,
        Guid? workerLease,
        string output,
        int inputMessageHighWatermark,
        string? nbaSentimentState,
        CancellationToken cancellationToken)
    {
        // PostgreSQL evaluates clock_timestamp() as part of this UPDATE, after any
        // row-lock wait, so a lease that expires while the command is blocked is rejected.
        var affected = step switch
        {
            "Summary" => await db.Database.ExecuteSqlInterpolatedAsync($"""
                WITH lease_row AS MATERIALIZED (
                    SELECT "Id" FROM "TicketAiWorkflows" WHERE "Id" = {workflowId} FOR UPDATE
                )
                UPDATE "TicketAiWorkflows" AS workflow
                SET "Summary" = {output}, "SummaryStatus" = 'Completed',
                    "SummaryVersion" = "SummaryVersion" + 1,
                    "SummaryGeneratedAt" = clock_timestamp(),
                    "SummaryInputMessageHighWatermark" = {inputMessageHighWatermark},
                    "SummaryErrorCategory" = NULL, "UpdatedAt" = clock_timestamp(),
                    "ActiveStep" = NULL, "ActiveStepLeaseToken" = NULL,
                    "ActiveStepLeaseExpiresAt" = NULL, "ActiveStepPriorStatus" = NULL
                FROM lease_row
                WHERE workflow."Id" = lease_row."Id" AND workflow."ActiveStep" = {step}
                  AND workflow."ActiveStepLeaseToken" = {token}
                  AND workflow."ActiveStepLeaseExpiresAt" > clock_timestamp()
                  AND (({workerLease.HasValue} AND workflow."LeaseToken" = {workerLease} AND workflow."LeaseExpiresAt" > clock_timestamp())
                    OR (NOT {workerLease.HasValue} AND workflow."LeaseToken" IS NULL AND workflow."LeaseExpiresAt" IS NULL));
                """, cancellationToken),
            "SuggestedResponse" => await db.Database.ExecuteSqlInterpolatedAsync($"""
                WITH lease_row AS MATERIALIZED (
                    SELECT "Id" FROM "TicketAiWorkflows" WHERE "Id" = {workflowId} FOR UPDATE
                )
                UPDATE "TicketAiWorkflows" AS workflow
                SET "SuggestedResponseDraft" = {output}, "SuggestedResponseStatus" = 'Completed',
                    "SuggestedResponseVersion" = "SuggestedResponseVersion" + 1,
                    "SuggestedResponseGeneratedAt" = clock_timestamp(),
                    "SuggestedResponseInputMessageHighWatermark" = {inputMessageHighWatermark},
                    "SuggestedResponseErrorCategory" = NULL, "UpdatedAt" = clock_timestamp(),
                    "ActiveStep" = NULL, "ActiveStepLeaseToken" = NULL,
                    "ActiveStepLeaseExpiresAt" = NULL, "ActiveStepPriorStatus" = NULL
                FROM lease_row
                WHERE workflow."Id" = lease_row."Id" AND workflow."ActiveStep" = {step}
                  AND workflow."ActiveStepLeaseToken" = {token}
                  AND workflow."ActiveStepLeaseExpiresAt" > clock_timestamp()
                  AND (({workerLease.HasValue} AND workflow."LeaseToken" = {workerLease} AND workflow."LeaseExpiresAt" > clock_timestamp())
                    OR (NOT {workerLease.HasValue} AND workflow."LeaseToken" IS NULL AND workflow."LeaseExpiresAt" IS NULL));
                """, cancellationToken),
            "Nba" => await db.Database.ExecuteSqlInterpolatedAsync($"""
                WITH lease_row AS MATERIALIZED (
                    SELECT "Id" FROM "TicketAiWorkflows" WHERE "Id" = {workflowId} FOR UPDATE
                )
                UPDATE "TicketAiWorkflows" AS workflow
                SET "NbaRecommendationsJson" = CAST({output} AS jsonb), "NbaStatus" = 'Completed',
                    "NbaVersion" = "NbaVersion" + 1, "NbaGeneratedAt" = clock_timestamp(),
                    "NbaInputMessageHighWatermark" = {inputMessageHighWatermark},
                    "NbaSentimentState" = COALESCE({nbaSentimentState}, "NbaSentimentState"),
                    "NbaErrorCategory" = NULL, "UpdatedAt" = clock_timestamp(),
                    "ActiveStep" = NULL, "ActiveStepLeaseToken" = NULL,
                    "ActiveStepLeaseExpiresAt" = NULL, "ActiveStepPriorStatus" = NULL
                FROM lease_row
                WHERE workflow."Id" = lease_row."Id" AND workflow."ActiveStep" = {step}
                  AND workflow."ActiveStepLeaseToken" = {token}
                  AND workflow."ActiveStepLeaseExpiresAt" > clock_timestamp()
                  AND (({workerLease.HasValue} AND workflow."LeaseToken" = {workerLease} AND workflow."LeaseExpiresAt" > clock_timestamp())
                    OR (NOT {workerLease.HasValue} AND workflow."LeaseToken" IS NULL AND workflow."LeaseExpiresAt" IS NULL));
                """, cancellationToken),
            _ => throw new ArgumentOutOfRangeException(nameof(step))
        };
        return affected == 1;
    }

    public static async Task<bool> FailStepAsync(
        ApplicationDbContext db,
        long workflowId,
        string step,
        Guid token,
        Guid? workerLease,
        string category,
        bool manual,
        CancellationToken cancellationToken)
    {
        var now = DateTime.UtcNow;
        var query = db.TicketAiWorkflows.Where(workflow => workflow.Id == workflowId &&
            workflow.ActiveStep == step && workflow.ActiveStepLeaseToken == token &&
            workflow.ActiveStepLeaseExpiresAt > now);
        if (workerLease.HasValue)
            query = query.Where(workflow => workflow.LeaseToken == workerLease && workflow.LeaseExpiresAt > now);
        var affected = step switch
        {
            "Summary" => await query.ExecuteUpdateAsync(setters => setters
                .SetProperty(workflow => workflow.SummaryStatus, workflow => manual
                    ? workflow.ActiveStepPriorStatus == "Completed" ? "Completed" : "Failed"
                    : workflow.SummaryAttempts >= MaxStepAttempts ? "Failed" : "Pending")
                .SetProperty(workflow => workflow.SummaryErrorCategory, category)
                .SetProperty(workflow => workflow.UpdatedAt, now)
                .SetProperty(workflow => workflow.ActiveStep, (string?)null)
                .SetProperty(workflow => workflow.ActiveStepLeaseToken, (Guid?)null)
                .SetProperty(workflow => workflow.ActiveStepLeaseExpiresAt, (DateTime?)null)
                .SetProperty(workflow => workflow.ActiveStepPriorStatus, (string?)null), cancellationToken),
            "SuggestedResponse" => await query.ExecuteUpdateAsync(setters => setters
                .SetProperty(workflow => workflow.SuggestedResponseStatus, workflow => manual
                    ? workflow.ActiveStepPriorStatus == "Completed" ? "Completed" : "Failed"
                    : workflow.SuggestedResponseAttempts >= MaxStepAttempts ? "Failed" : "Pending")
                .SetProperty(workflow => workflow.SuggestedResponseErrorCategory, category)
                .SetProperty(workflow => workflow.UpdatedAt, now)
                .SetProperty(workflow => workflow.ActiveStep, (string?)null)
                .SetProperty(workflow => workflow.ActiveStepLeaseToken, (Guid?)null)
                .SetProperty(workflow => workflow.ActiveStepLeaseExpiresAt, (DateTime?)null)
                .SetProperty(workflow => workflow.ActiveStepPriorStatus, (string?)null), cancellationToken),
            "Nba" => await query.ExecuteUpdateAsync(setters => setters
                .SetProperty(workflow => workflow.NbaStatus, workflow => manual
                    ? workflow.ActiveStepPriorStatus == "Completed" ? "Completed" : "Failed"
                    : workflow.NbaAttempts >= MaxStepAttempts ? "Failed" : "Pending")
                .SetProperty(workflow => workflow.NbaErrorCategory, category)
                .SetProperty(workflow => workflow.UpdatedAt, now)
                .SetProperty(workflow => workflow.ActiveStep, (string?)null)
                .SetProperty(workflow => workflow.ActiveStepLeaseToken, (Guid?)null)
                .SetProperty(workflow => workflow.ActiveStepLeaseExpiresAt, (DateTime?)null)
                .SetProperty(workflow => workflow.ActiveStepPriorStatus, (string?)null), cancellationToken),
            _ => throw new ArgumentOutOfRangeException(nameof(step))
        };
        return affected == 1;
    }

    public static async Task RecalculateManualAggregateAsync(
        ApplicationDbContext db,
        long workflowId,
        CancellationToken cancellationToken)
    {
        var row = await db.TicketAiWorkflows.AsNoTracking()
            .Where(workflow => workflow.Id == workflowId)
            .Select(workflow => new
            {
                workflow.SummaryStatus,
                workflow.SuggestedResponseStatus,
                workflow.NbaStatus,
                workflow.ActiveStep,
                workflow.LeaseToken,
                workflow.LeaseExpiresAt
            }).FirstOrDefaultAsync(cancellationToken);
        if (row is null || row.ActiveStep is not null ||
            (row.LeaseToken is not null && row.LeaseExpiresAt > DateTime.UtcNow)) return;

        var statuses = new[] { row.SummaryStatus, row.SuggestedResponseStatus, row.NbaStatus };
        var complete = statuses.All(status => status is "Completed" or "NotRequested");
        var failed = statuses.Any(status => status == "Failed");
        var nextStatus = complete ? "Completed" : failed && statuses.All(status => status is "Completed" or "NotRequested" or "Failed")
            ? "Failed" : "Pending";
        var now = DateTime.UtcNow;
        await db.TicketAiWorkflows.Where(workflow => workflow.Id == workflowId && workflow.ActiveStep == null &&
                workflow.LeaseToken == null)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(workflow => workflow.Status, nextStatus)
                .SetProperty(workflow => workflow.CompletedAt, complete ? now : (DateTime?)null)
                .SetProperty(workflow => workflow.LastFailureCategory,
                    complete ? null : failed ? "StepFailure" : null)
                .SetProperty(workflow => workflow.UpdatedAt, now), cancellationToken);
    }
}
