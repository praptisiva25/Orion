using System.Security.Claims;
using BankingAPI.Controllers;
using BankingAPI.Data;
using BankingAPI.DTOs.SupportTickets;
using BankingAPI.Models;
using BankingAPI.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace BankingAPI.Tests;

public sealed class OfficerTriggeredTicketAiTests
{
    [Fact]
    public async Task CreateTicket_EnqueuesSentimentButLeavesAllAiContentNotRequested()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning))
            .Options;
        await using var db = new ApplicationDbContext(options);
        var controller = new SupportTicketsController(db, new AuditLogService(db), new NotificationService(db));
        controller.ControllerContext = new Microsoft.AspNetCore.Mvc.ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.NameIdentifier, "41")], "test"))
            }
        };

        var response = await controller.CreateTicket(new CreateSupportTicketRequestDto
        {
            Subject = "Card payment issue",
            Description = "The card payment is pending.",
            Priority = "Normal"
        }, CancellationToken.None);

        Assert.IsType<Microsoft.AspNetCore.Mvc.OkObjectResult>(response);
        var savedTicket = await db.SupportTickets.SingleAsync();
        Assert.Equal("Open", savedTicket.Status);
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
