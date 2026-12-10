using System.Security.Claims;
using BankingAPI.Controllers;
using BankingAPI.Data;
using BankingAPI.DTOs.AI;
using BankingAPI.Models;
using BankingAPI.Services;
using BankingAPI.Services.AI;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BankingAPI.Tests;

public sealed class OfficerManualNbaSnapshotPostgresIntegrationTests
{
    [PostgresFact]
    public async Task ManualGenerationEndpoints_PersistOnlyOfficerRequestedResults()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var (ticket, officerId) = await CreateAssignedTicketAsync(database, sentimentSequence: 0);
        await using var controllerDb = database.CreateContext();
        var controller = CreateOfficerController(controllerDb, officerId, new ImmediateAiService());

        Assert.IsType<OkObjectResult>(await controller.GenerateAiSummary(ticket.Id, CancellationToken.None));
        Assert.IsType<OkObjectResult>(await controller.GenerateSuggestedResponse(ticket.Id, CancellationToken.None));
        Assert.IsType<OkObjectResult>(await controller.GenerateNextBestAction(ticket.Id, CancellationToken.None));

        await using var verify = database.CreateContext();
        var workflow = await verify.TicketAiWorkflows.AsNoTracking()
            .SingleAsync(item => item.SupportTicketId == ticket.Id);
        Assert.Equal("Completed", workflow.SummaryStatus);
        Assert.Equal("Officer requested summary.", workflow.Summary);
        Assert.Equal("Completed", workflow.SuggestedResponseStatus);
        Assert.Equal("Officer requested response.", workflow.SuggestedResponseDraft);
        Assert.Equal("Completed", workflow.NbaStatus);
        Assert.Contains("Review the reported details", workflow.NbaRecommendationsJson);
        var persistedTicket = await verify.SupportTickets.AsNoTracking().SingleAsync(item => item.Id == ticket.Id);
        Assert.Equal(ticket.Status, persistedTicket.Status);
    }

    [PostgresFact]
    public async Task ManualSummaryCancellation_ReleasesItsLeaseAndPreservesCompletedOutput()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var (ticket, officerId) = await CreateAssignedTicketAsync(database, sentimentSequence: 0);
        const string savedSummary = "Previously completed summary.";
        await using (var seed = database.CreateContext())
        {
            seed.TicketAiWorkflows.Add(new TicketAiWorkflow
            {
                SupportTicketId = ticket.Id,
                Status = "Completed",
                SummaryStatus = "Completed",
                SummaryVersion = 1,
                Summary = savedSummary,
                SuggestedResponseStatus = "NotRequested",
                NbaStatus = "NotRequested",
                CompletedAt = DateTime.UtcNow
            });
            await seed.SaveChangesAsync();
        }

        var ai = new BlockingSummaryService();
        await using var controllerDb = database.CreateContext();
        var controller = CreateOfficerController(controllerDb, officerId, ai);
        using var cancellation = new CancellationTokenSource();
        var generation = controller.GenerateAiSummary(ticket.Id, cancellation.Token);
        await ai.Started.Task.WaitAsync(TimeSpan.FromSeconds(10));
        cancellation.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => generation);

        await using var verify = database.CreateContext();
        var result = await verify.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.SupportTicketId == ticket.Id);
        Assert.Null(result.ActiveStep);
        Assert.Null(result.ActiveStepLeaseToken);
        Assert.Null(result.ActiveStepLeaseExpiresAt);
        Assert.Equal("Completed", result.Status);
        Assert.Equal("Completed", result.SummaryStatus);
        Assert.Equal(savedSummary, result.Summary);
        Assert.Equal(1, result.SummaryVersion);
    }

    [PostgresFact]
    public async Task ManualNbaCancellation_ReleasesItsLeaseAndPreservesCompletedOutput()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var (ticket, officerId) = await CreateAssignedTicketAsync(database, sentimentSequence: 0);
        const string savedRecommendations = "{\"recommendation_mode\":\"general_guidance\",\"evidence_available\":false,\"recommendations\":[],\"disclaimer\":null,\"advisory_only\":true}";
        await using (var seed = database.CreateContext())
        {
            seed.TicketAiWorkflows.Add(new TicketAiWorkflow
            {
                SupportTicketId = ticket.Id,
                Status = "Completed",
                NbaStatus = "Completed",
                NbaVersion = 1,
                NbaRecommendationsJson = savedRecommendations,
                SuggestedResponseStatus = "NotRequested",
                SummaryStatus = "NotRequested",
                CompletedAt = DateTime.UtcNow
            });
            await seed.SaveChangesAsync();
        }

        var ai = new BlockingNbaService();
        await using var controllerDb = database.CreateContext();
        var controller = CreateOfficerController(controllerDb, officerId, ai);
        using var cancellation = new CancellationTokenSource();
        var generation = controller.GenerateNextBestAction(ticket.Id, cancellation.Token);
        await ai.CapturedRequest.Task.WaitAsync(TimeSpan.FromSeconds(10));
        cancellation.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => generation);

        await using var verify = database.CreateContext();
        var result = await verify.TicketAiWorkflows.AsNoTracking().SingleAsync(item => item.SupportTicketId == ticket.Id);
        Assert.Null(result.ActiveStep);
        Assert.Null(result.ActiveStepLeaseToken);
        Assert.Null(result.ActiveStepLeaseExpiresAt);
        Assert.Equal("Completed", result.Status);
        Assert.Equal("Completed", result.NbaStatus);
        Assert.Equal(savedRecommendations, result.NbaRecommendationsJson);
        Assert.Equal(1, result.NbaVersion);
    }

    [PostgresFact]
    public async Task NewMessageDuringGeneration_DoesNotChangeCapturedMessagesOrSentiment()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var (ticket, officerId) = await CreateAssignedTicketAsync(database, sentimentSequence: 1);
        int includedMessageId;
        await using (var seed = database.CreateContext())
        {
            var message = NewCustomerMessage(ticket.Id, officerId, "captured customer message", DateTime.UtcNow);
            seed.TicketMessages.Add(message);
            seed.TicketMessages.Add(new TicketMessage
            {
                SupportTicketId = ticket.Id,
                SenderUserId = officerId,
                SenderRole = "officer",
                Message = "Officer noted the customer's contact at officer-note@example.com.",
                SentAt = DateTime.UtcNow.AddSeconds(1)
            });
            await seed.SaveChangesAsync();
            includedMessageId = message.Id;
            await AddCompletedSentimentAsync(seed, ticket.Id, 1, includedMessageId, "negative");
            await AddCompletedSentimentAsync(seed, ticket.Id, 0, null, "neutral");
        }

        var ai = new BlockingNbaService();
        await using var controllerDb = database.CreateContext();
        var controller = CreateOfficerController(controllerDb, officerId, ai);
        var generation = controller.GenerateNextBestAction(ticket.Id, CancellationToken.None);
        var capturedRequest = await ai.CapturedRequest.Task.WaitAsync(TimeSpan.FromSeconds(10));

        await using (var update = database.CreateContext())
        await using (var transaction = await update.Database.BeginTransactionAsync())
        {
            var persistedTicket = await update.SupportTickets
                .FromSqlInterpolated($"SELECT * FROM \"SupportTickets\" WHERE \"Id\" = {ticket.Id} FOR UPDATE")
                .SingleAsync();
            var newMessage = NewCustomerMessage(ticket.Id, officerId, "arrived during generation", DateTime.UtcNow.AddMinutes(1));
            update.TicketMessages.Add(newMessage);
            persistedTicket.SentimentEventSequence++;
            await update.SaveChangesAsync();
            await AddCompletedSentimentAsync(update, ticket.Id, persistedTicket.SentimentEventSequence,
                newMessage.Id, "positive");
            await transaction.CommitAsync();
        }

        ai.Release();
        var result = await generation.WaitAsync(TimeSpan.FromSeconds(10));

        Assert.IsType<OkObjectResult>(result);
        Assert.Single(capturedRequest.Messages);
        Assert.Equal("captured customer message", capturedRequest.Messages[0].Message);
        Assert.Contains(capturedRequest.SafetyMessages, message => message.SenderRole == "officer" && message.Message.Contains("officer-note@example.com"));
        Assert.Equal("negative", capturedRequest.LatestSentiment?.Label);
        Assert.DoesNotContain(capturedRequest.Messages, message => message.Message == "arrived during generation");
    }

    [PostgresFact]
    public async Task SentimentAttachedToMessageOutsideBoundedWindow_IsNotUsedForNba()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;
        var (ticket, officerId) = await CreateAssignedTicketAsync(database, sentimentSequence: 101);
        int excludedMessageId;
        int includedMessageId;
        await using (var seed = database.CreateContext())
        {
            var messages = Enumerable.Range(0, 101)
                .Select(index => NewCustomerMessage(ticket.Id, officerId, $"customer message {index}",
                    DateTime.UtcNow.AddMinutes(index)))
                .ToList();
            seed.TicketMessages.AddRange(messages);
            await seed.SaveChangesAsync();
            excludedMessageId = messages[0].Id;
            includedMessageId = messages[^1].Id;
            await AddCompletedSentimentAsync(seed, ticket.Id, 101, excludedMessageId, "negative");
            await AddCompletedSentimentAsync(seed, ticket.Id, 100, includedMessageId, "positive");
        }

        var ai = new CapturingNbaService();
        await using var controllerDb = database.CreateContext();
        var controller = CreateOfficerController(controllerDb, officerId, ai);

        var result = await controller.GenerateNextBestAction(ticket.Id, CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        Assert.Equal(100, ai.Request!.Messages.Count);
        Assert.DoesNotContain(ai.Request.Messages, message => message.Message == "customer message 0");
        Assert.Equal("positive", ai.Request.LatestSentiment?.Label);
    }

    private static async Task<(SupportTicket Ticket, int OfficerId)> CreateAssignedTicketAsync(
        PostgresTestDatabase database, long sentimentSequence)
    {
        var officerId = await database.CreateCustomerAsync();
        var ticket = await database.CreateTicketAsync(officerId, sentimentSequence);
        await using var db = database.CreateContext();
        var persistedTicket = await db.SupportTickets.SingleAsync(item => item.Id == ticket.Id);
        persistedTicket.AssignedOfficerId = officerId;
        await db.SaveChangesAsync();
        return (ticket, officerId);
    }

    private static TicketMessage NewCustomerMessage(int ticketId, int senderId, string message, DateTime sentAt) => new()
    {
        SupportTicketId = ticketId,
        SenderUserId = senderId,
        SenderRole = "Customer",
        Message = message,
        SentAt = sentAt
    };

    private static async Task AddCompletedSentimentAsync(
        ApplicationDbContext db, int ticketId, long sequence, int? messageId, string label)
    {
        var job = new TicketSentimentJob
        {
            SupportTicketId = ticketId,
            TicketMessageId = messageId,
            EventSequence = sequence,
            AnalysisStage = sequence == 0 ? "Initial" : "CustomerFollowUp",
            Status = "Completed"
        };
        db.TicketSentimentJobs.Add(job);
        await db.SaveChangesAsync();
        db.TicketSentiments.Add(new TicketSentiment
        {
            SupportTicketId = ticketId,
            TicketMessageId = messageId,
            JobId = job.Id,
            EventSequence = sequence,
            AnalysisStage = job.AnalysisStage,
            SentimentLabel = label,
            Confidence = 0.9,
            ModelName = "synthetic-model",
            ModelRevision = "test"
        });
        await db.SaveChangesAsync();
    }

    private static OfficerTicketsController CreateOfficerController(
        ApplicationDbContext db, int officerId, IAiTicketService ai)
    {
        var controller = new OfficerTicketsController(db, new AuditLogService(db),
            new NotificationService(db), ai);
        var identity = new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, officerId.ToString()), new Claim(ClaimTypes.Role, "Officer")],
            "IntegrationTest");
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(identity) }
        };
        return controller;
    }

    private class CapturingNbaService : IAiTicketService
    {
        public AiNextBestActionRequestDto? Request { get; protected set; }

        public virtual Task<AiNextBestActionResponseDto> GenerateNextBestActionAsync(
            AiNextBestActionRequestDto ticket, CancellationToken cancellationToken)
        {
            Request = ticket;
            return Task.FromResult(new AiNextBestActionResponseDto
            {
                RecommendationMode = "test",
                AdvisoryOnly = true
            });
        }

        public virtual Task<AiGeneratedTextResponseDto> GenerateSummaryAsync(AiTicketContextRequestDto ticket, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        public Task<AiGeneratedTextResponseDto> GenerateSuggestedResponseAsync(AiTicketContextRequestDto ticket, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
    }

    private sealed class BlockingNbaService : CapturingNbaService
    {
        private readonly TaskCompletionSource<bool> _release = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource<AiNextBestActionRequestDto> CapturedRequest { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async Task<AiNextBestActionResponseDto> GenerateNextBestActionAsync(
            AiNextBestActionRequestDto ticket, CancellationToken cancellationToken)
        {
            CapturedRequest.TrySetResult(ticket);
            await _release.Task.WaitAsync(cancellationToken);
            return new AiNextBestActionResponseDto { RecommendationMode = "test", AdvisoryOnly = true };
        }

        public void Release() => _release.TrySetResult(true);
    }

    private sealed class BlockingSummaryService : CapturingNbaService
    {
        public TaskCompletionSource<bool> Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override async Task<AiGeneratedTextResponseDto> GenerateSummaryAsync(
            AiTicketContextRequestDto ticket, CancellationToken cancellationToken)
        {
            Started.TrySetResult(true);
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            return new AiGeneratedTextResponseDto { Result = "unreachable" };
        }
    }

    private sealed class ImmediateAiService : IAiTicketService
    {
        public Task<AiGeneratedTextResponseDto> GenerateSummaryAsync(AiTicketContextRequestDto ticket, CancellationToken cancellationToken) =>
            Task.FromResult(new AiGeneratedTextResponseDto { Result = "Officer requested summary." });

        public Task<AiGeneratedTextResponseDto> GenerateSuggestedResponseAsync(AiTicketContextRequestDto ticket, CancellationToken cancellationToken) =>
            Task.FromResult(new AiGeneratedTextResponseDto { Result = "Officer requested response." });

        public Task<AiNextBestActionResponseDto> GenerateNextBestActionAsync(
            AiNextBestActionRequestDto ticket, CancellationToken cancellationToken) =>
            Task.FromResult(new AiNextBestActionResponseDto
            {
                RecommendationMode = "general_guidance",
                AdvisoryOnly = true,
                Recommendations =
                [
                    new AiNextBestActionRecommendationDto
                    {
                        Title = "Review the reported details",
                        Rationale = "The customer report needs officer review.",
                        SuggestedActions = ["Review the available ticket information."],
                        RequiresOfficerReview = true
                    }
                ]
            });
    }
}
