using BankingAPI.Data;
using BankingAPI.Models;
using BankingAPI.Services.AI;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BankingAPI.Tests;

public sealed class TicketAiWorkflowLeasePostgresIntegrationTests
{
    [PostgresFact]
    public async Task ReleaseManualStep_OnlyReleasesOwnedLeaseAndPreservesCompletedOutput()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var workflow = await CreateWorkflowAsync(database, previousSummary: "saved summary", previousVersion: 2);
        var replacementToken = Guid.NewGuid();
        await using var db = database.CreateContext();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "Status" = 'Completed', "SummaryStatus" = 'Completed', "ActiveStepPriorStatus" = 'Completed',
                "LeaseToken" = NULL, "LeaseExpiresAt" = NULL,
                "ActiveStepLeaseToken" = {replacementToken}, "ActiveStepLeaseExpiresAt" = clock_timestamp() + interval '4 minutes'
            WHERE "Id" = {workflow.Id};
            """);

        var releasedByOldOwner = await TicketAiWorkflowCoordinator.ReleaseManualStepAsync(
            db, workflow.Id, "Summary", workflow.ActiveStepLeaseToken!.Value, CancellationToken.None);

        Assert.False(releasedByOldOwner);
        var stillOwned = await db.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Equal(replacementToken, stillOwned.ActiveStepLeaseToken);

        var releasedByOwner = await TicketAiWorkflowCoordinator.ReleaseManualStepAsync(
            db, workflow.Id, "Summary", replacementToken, CancellationToken.None);

        Assert.True(releasedByOwner);
        var result = await db.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Null(result.ActiveStep);
        Assert.Null(result.ActiveStepLeaseToken);
        Assert.Equal("Completed", result.SummaryStatus);
        Assert.Equal("saved summary", result.Summary);
        Assert.Equal(2, result.SummaryVersion);
    }

    [PostgresFact]
    public async Task TryClaimStep_ManualRequestReclaimsExpiredLeaseUsingDatabaseClock()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var workflow = await CreateWorkflowAsync(database, previousSummary: "saved summary", previousVersion: 2);
        await using var db = database.CreateContext();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "Status" = 'Completed', "SummaryStatus" = 'Completed', "ActiveStepPriorStatus" = 'Completed',
                "LeaseToken" = NULL, "LeaseExpiresAt" = NULL,
                "ActiveStepLeaseExpiresAt" = clock_timestamp() - interval '1 second'
            WHERE "Id" = {workflow.Id};
            """);

        var replacement = await TicketAiWorkflowCoordinator.TryClaimStepAsync(
            db, workflow.Id, "Summary", workerLease: null, manual: true, leaseSeconds: 60,
            CancellationToken.None);

        Assert.NotNull(replacement);
        var result = await db.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Equal(replacement, result.ActiveStepLeaseToken);
        Assert.Equal("Completed", result.SummaryStatus);
        Assert.Equal("saved summary", result.Summary);
        Assert.Equal(2, result.SummaryVersion);
    }

    [PostgresFact]
    public async Task CompleteStep_ValidWorkerAndStepLeasesPersistOutputAndIncrementVersion()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var workflow = await CreateWorkflowAsync(database);

        await using var db = database.CreateContext();
        var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(
            db, workflow.Id, "Summary", workflow.ActiveStepLeaseToken!.Value, workflow.LeaseToken,
            "current summary", 0, null, CancellationToken.None);

        Assert.True(saved);
        var result = await db.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Equal("current summary", result.Summary);
        Assert.Equal(1, result.SummaryVersion);
        Assert.Null(result.ActiveStepLeaseToken);
    }

    [PostgresFact]
    public async Task CompleteStep_ValidManualStepLeasePersistsWithoutWorkflowLease()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var workflow = await CreateWorkflowAsync(database);
        await using var db = database.CreateContext();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "LeaseToken" = NULL, "LeaseExpiresAt" = NULL
            WHERE "Id" = {workflow.Id};
            """);

        var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(
            db, workflow.Id, "Summary", workflow.ActiveStepLeaseToken!.Value,
            workerLease: null, output: "manual summary", inputMessageHighWatermark: 0,
            nbaSentimentState: null, cancellationToken: CancellationToken.None);

        Assert.True(saved);
        var result = await db.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Equal("manual summary", result.Summary);
        Assert.Equal(1, result.SummaryVersion);
    }

    [PostgresFact]
    public async Task CompleteStep_RejectsExpiredWorkflowLease()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var workflow = await CreateWorkflowAsync(database);
        await using var db = database.CreateContext();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "LeaseExpiresAt" = clock_timestamp() - interval '1 second'
            WHERE "Id" = {workflow.Id};
            """);

        var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(
            db, workflow.Id, "Summary", workflow.ActiveStepLeaseToken!.Value, workflow.LeaseToken,
            "stale summary", 0, null, CancellationToken.None);

        Assert.False(saved);
        var result = await db.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Null(result.Summary);
        Assert.Equal(0, result.SummaryVersion);
    }

    [PostgresFact]
    public async Task CompleteStep_RejectsExpiredStepLease()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var workflow = await CreateWorkflowAsync(database);
        await using var db = database.CreateContext();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "ActiveStepLeaseExpiresAt" = clock_timestamp() - interval '1 second'
            WHERE "Id" = {workflow.Id};
            """);

        var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(
            db, workflow.Id, "Summary", workflow.ActiveStepLeaseToken!.Value, workflow.LeaseToken,
            "stale summary", 0, null, CancellationToken.None);

        Assert.False(saved);
        var result = await db.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Null(result.Summary);
        Assert.Equal(0, result.SummaryVersion);
    }

    [PostgresFact]
    public async Task CompleteStep_RejectsOldWorkerAfterLeaseReclaimAndPreservesPreviousOutput()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var workflow = await CreateWorkflowAsync(database, previousSummary: "previous summary", previousVersion: 3);
        var replacementWorkflowLease = Guid.NewGuid();
        var replacementStepLease = Guid.NewGuid();
        await using var db = database.CreateContext();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "LeaseToken" = {replacementWorkflowLease},
                "LeaseExpiresAt" = clock_timestamp() + interval '5 minutes',
                "ActiveStepLeaseToken" = {replacementStepLease},
                "ActiveStepLeaseExpiresAt" = clock_timestamp() + interval '5 minutes'
            WHERE "Id" = {workflow.Id};
            """);

        var saved = await TicketAiWorkflowCoordinator.CompleteStepAsync(
            db, workflow.Id, "Summary", workflow.ActiveStepLeaseToken!.Value, workflow.LeaseToken,
            "stale summary", 0, null, CancellationToken.None);

        Assert.False(saved);
        var result = await db.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Equal("previous summary", result.Summary);
        Assert.Equal(3, result.SummaryVersion);
        Assert.Equal(replacementWorkflowLease, result.LeaseToken);
        Assert.Equal(replacementStepLease, result.ActiveStepLeaseToken);
    }

    [PostgresFact]
    public async Task CompleteStep_RechecksDatabaseClockAfterWaitingForWorkflowRowLock()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var workflow = await CreateWorkflowAsync(database);
        await using var locker = database.CreateContext();
        await using var transaction = await locker.Database.BeginTransactionAsync();
        _ = await locker.TicketAiWorkflows
            .FromSqlInterpolated($"SELECT * FROM \"TicketAiWorkflows\" WHERE \"Id\" = {workflow.Id} FOR UPDATE")
            .AsNoTracking().SingleAsync();
        await locker.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "LeaseExpiresAt" = clock_timestamp() + interval '800 milliseconds',
                "ActiveStepLeaseExpiresAt" = clock_timestamp() + interval '800 milliseconds'
            WHERE "Id" = {workflow.Id};
            """);

        await using var writer = database.CreateContext();
        var write = TicketAiWorkflowCoordinator.CompleteStepAsync(
            writer, workflow.Id, "Summary", workflow.ActiveStepLeaseToken!.Value, workflow.LeaseToken,
            "late summary", 0, null, CancellationToken.None);
        await Task.Delay(TimeSpan.FromMilliseconds(150));
        Assert.False(write.IsCompleted);
        await Task.Delay(TimeSpan.FromMilliseconds(900));
        await transaction.CommitAsync();

        Assert.False(await write.WaitAsync(TimeSpan.FromSeconds(10)));
        var result = await writer.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.Id == workflow.Id);
        Assert.Null(result.Summary);
        Assert.Equal(0, result.SummaryVersion);
    }

    private static async Task<TicketAiWorkflow> CreateWorkflowAsync(
        PostgresTestDatabase database, string? previousSummary = null, int previousVersion = 0)
    {
        var customerId = await database.CreateCustomerAsync();
        var ticket = await database.CreateTicketAsync(customerId);
        var workflowLease = Guid.NewGuid();
        var stepLease = Guid.NewGuid();
        await using var db = database.CreateContext();
        var workflow = new TicketAiWorkflow
        {
            SupportTicketId = ticket.Id,
            Status = "Processing",
            SummaryStatus = "Pending",
            Summary = previousSummary,
            SummaryVersion = previousVersion,
            LeaseToken = workflowLease,
            LeaseExpiresAt = DateTime.UtcNow.AddMinutes(5),
            ActiveStep = "Summary",
            ActiveStepLeaseToken = stepLease,
            ActiveStepLeaseExpiresAt = DateTime.UtcNow.AddMinutes(5)
        };
        db.TicketAiWorkflows.Add(workflow);
        await db.SaveChangesAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE "TicketAiWorkflows"
            SET "LeaseExpiresAt" = clock_timestamp() + interval '5 minutes',
                "ActiveStepLeaseExpiresAt" = clock_timestamp() + interval '5 minutes'
            WHERE "Id" = {workflow.Id};
            """);
        return workflow;
    }
}
