using System.Security.Claims;
using BankingAPI.Controllers;
using BankingAPI.Data;
using BankingAPI.DTOs.SupportTickets;
using BankingAPI.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace BankingAPI.Tests;

public sealed class OfficerTriggeredTicketAiTests
{
    [PostgresFact]
    public async Task CreateTicket_EnqueuesSentimentButLeavesAllAiContentNotRequested()
    {
        var database = await PostgresTestDatabase.CreateRequiredAsync();
        await using var dbLease = database;

        var customerId = await database.CreateCustomerAsync();

        await using var db = database.CreateContext();

        var controller = new SupportTicketsController(
            db,
            new AuditLogService(db),
            new NotificationService(db));

        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.NameIdentifier, customerId.ToString())],
                    "test"))
            }
        };

        var response = await controller.CreateTicket(
            new CreateSupportTicketRequestDto
            {
                Subject = "Card payment issue",
                Description = "The card payment is pending.",
                Priority = "Normal",
                Department = "Cards & Payments"
            },
            CancellationToken.None);

        Assert.IsType<OkObjectResult>(response);

        var workflow = await db.TicketAiWorkflows.SingleAsync();

        Assert.Equal("NotRequested", workflow.Status);
        Assert.Equal("NotRequested", workflow.SummaryStatus);
        Assert.Equal("NotRequested", workflow.SuggestedResponseStatus);
        Assert.Equal("NotRequested", workflow.NbaStatus);
        Assert.Null(workflow.InputSnapshotJson);

        var sentimentJob = await db.TicketSentimentJobs.SingleAsync();

        Assert.Equal("Pending", sentimentJob.Status);
        Assert.Equal("Initial", sentimentJob.AnalysisStage);
    }
}