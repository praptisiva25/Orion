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
        var affected = step switch
        {
            "Summary" => await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketAiWorkflows"
                SET "ActiveStep" = {step}, "ActiveStepLeaseToken" = {token},
                    "ActiveStepLeaseExpiresAt" = clock_timestamp() + make_interval(secs => {leaseSeconds}),
                    "ActiveStepPriorStatus" = "SummaryStatus",
                    "LeaseToken" = CASE WHEN {manual} THEN NULL ELSE "LeaseToken" END,
                    "LeaseExpiresAt" = CASE WHEN {manual} THEN NULL ELSE "LeaseExpiresAt" END,
                    "Status" = CASE WHEN {manual} AND "Status" = 'Processing' THEN 'Pending' ELSE "Status" END,
                    "SummaryAttempts" = CASE WHEN {manual} THEN "SummaryAttempts" ELSE "SummaryAttempts" + 1 END
                WHERE "Id" = {workflowId}
                  AND ("ActiveStep" IS NULL OR "ActiveStepLeaseExpiresAt" < clock_timestamp())
                  AND (({manual} AND ("LeaseToken" IS NULL OR "LeaseExpiresAt" < clock_timestamp())) OR
                       (NOT {manual} AND "LeaseToken" = {workerLease} AND "LeaseExpiresAt" > clock_timestamp() AND "Status" = 'Processing'))
                  AND ({manual} OR ("SummaryStatus" = 'Pending' AND "SummaryAttempts" < {MaxStepAttempts}));
                """, cancellationToken),
            "SuggestedResponse" => await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketAiWorkflows"
                SET "ActiveStep" = {step}, "ActiveStepLeaseToken" = {token},
                    "ActiveStepLeaseExpiresAt" = clock_timestamp() + make_interval(secs => {leaseSeconds}),
                    "ActiveStepPriorStatus" = "SuggestedResponseStatus",
                    "LeaseToken" = CASE WHEN {manual} THEN NULL ELSE "LeaseToken" END,
                    "LeaseExpiresAt" = CASE WHEN {manual} THEN NULL ELSE "LeaseExpiresAt" END,
                    "Status" = CASE WHEN {manual} AND "Status" = 'Processing' THEN 'Pending' ELSE "Status" END,
                    "SuggestedResponseAttempts" = CASE WHEN {manual} THEN "SuggestedResponseAttempts" ELSE "SuggestedResponseAttempts" + 1 END
                WHERE "Id" = {workflowId}
                  AND ("ActiveStep" IS NULL OR "ActiveStepLeaseExpiresAt" < clock_timestamp())
                  AND (({manual} AND ("LeaseToken" IS NULL OR "LeaseExpiresAt" < clock_timestamp())) OR
                       (NOT {manual} AND "LeaseToken" = {workerLease} AND "LeaseExpiresAt" > clock_timestamp() AND "Status" = 'Processing'))
                  AND ({manual} OR ("SuggestedResponseStatus" = 'Pending' AND "SuggestedResponseAttempts" < {MaxStepAttempts}));
                """, cancellationToken),
            "Nba" => await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE "TicketAiWorkflows"
                SET "ActiveStep" = {step}, "ActiveStepLeaseToken" = {token},
                    "ActiveStepLeaseExpiresAt" = clock_timestamp() + make_interval(secs => {leaseSeconds}),
                    "ActiveStepPriorStatus" = "NbaStatus",
                    "LeaseToken" = CASE WHEN {manual} THEN NULL ELSE "LeaseToken" END,
                    "LeaseExpiresAt" = CASE WHEN {manual} THEN NULL ELSE "LeaseExpiresAt" END,
                    "Status" = CASE WHEN {manual} AND "Status" = 'Processing' THEN 'Pending' ELSE "Status" END,
                    "NbaAttempts" = CASE WHEN {manual} THEN "NbaAttempts" ELSE "NbaAttempts" + 1 END
                WHERE "Id" = {workflowId}
                  AND ("ActiveStep" IS NULL OR "ActiveStepLeaseExpiresAt" < clock_timestamp())
                  AND (({manual} AND ("LeaseToken" IS NULL OR "LeaseExpiresAt" < clock_timestamp())) OR
                       (NOT {manual} AND "LeaseToken" = {workerLease} AND "LeaseExpiresAt" > clock_timestamp() AND "Status" = 'Processing'))
                  AND ({manual} OR ("NbaStatus" = 'Pending' AND "NbaAttempts" < {MaxStepAttempts}));
                """, cancellationToken),
            _ => throw new ArgumentOutOfRangeException(nameof(step))
        };
        return affected == 1 ? token : null;
    }

    public static async Task<bool> ReleaseManualStepAsync(
        ApplicationDbContext db,
        long workflowId,
        string step,
        Guid token,
        CancellationToken cancellationToken)
    {
        var affected = await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "ActiveStep" = NULL, "ActiveStepLeaseToken" = NULL,
                "ActiveStepLeaseExpiresAt" = NULL, "ActiveStepPriorStatus" = NULL,
                "UpdatedAt" = clock_timestamp()
            WHERE "Id" = {workflowId} AND "ActiveStep" = {step}
              AND "ActiveStepLeaseToken" = {token}
              AND "LeaseToken" IS NULL AND "LeaseExpiresAt" IS NULL;
            """, cancellationToken);
        return affected == 1;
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
