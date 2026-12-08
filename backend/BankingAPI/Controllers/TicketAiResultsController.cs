using System.Security.Claims;
using BankingAPI.Data;
using BankingAPI.DTOs.AI;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankingAPI.Controllers;

[ApiController]
[Route("api/tickets/{ticketId:int}/ai-results")]
[Authorize(Roles = "Officer,Admin")]
public sealed class TicketAiResultsController(ApplicationDbContext db, BankingAPI.Services.AI.ITicketSentimentQueryService sentimentQuery) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<TicketAiWorkflowResponseDto>> Get(int ticketId, CancellationToken cancellationToken)
    {
        if (!User.IsInRole("Admin"))
        {
            var officerId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
            var assigned = await db.SupportTickets.AsNoTracking()
                .AnyAsync(ticket => ticket.Id == ticketId && ticket.AssignedOfficerId == officerId, cancellationToken);
            if (!assigned) return NotFound();
        }

        var result = await db.TicketAiWorkflows.AsNoTracking()
            .Where(workflow => workflow.SupportTicketId == ticketId)
            .Select(workflow => new TicketAiWorkflowResponseDto
            {
                SupportTicketId = workflow.SupportTicketId,
                Status = workflow.Status,
                Attempts = workflow.Attempts,
                UpdatedAt = workflow.UpdatedAt,
                CompletedAt = workflow.CompletedAt,
                LastFailureCategory = workflow.LastFailureCategory,
                InputEventSequence = workflow.InputEventSequence,
                SummaryStatus = workflow.SummaryStatus,
                SummaryVersion = workflow.SummaryVersion,
                Summary = workflow.Summary,
                SummaryGeneratedAt = workflow.SummaryGeneratedAt,
                SummaryErrorCategory = workflow.SummaryErrorCategory,
                SuggestedResponseStatus = workflow.SuggestedResponseStatus,
                SuggestedResponseVersion = workflow.SuggestedResponseVersion,
                SuggestedResponseDraft = workflow.SuggestedResponseDraft,
                SuggestedResponseGeneratedAt = workflow.SuggestedResponseGeneratedAt,
                SuggestedResponseErrorCategory = workflow.SuggestedResponseErrorCategory,
                NbaStatus = workflow.NbaStatus,
                NbaVersion = workflow.NbaVersion,
                NbaRecommendationsJson = workflow.NbaRecommendationsJson,
                NbaGeneratedAt = workflow.NbaGeneratedAt,
                NbaErrorCategory = workflow.NbaErrorCategory,
                NbaSentimentState = workflow.NbaSentimentState
            }).FirstOrDefaultAsync(cancellationToken);

        if (result is null) return NotFound();
        var sentiment = await sentimentQuery.GetLatestSuccessfulAsync(ticketId, cancellationToken);
        if (sentiment is not null)
        {
            result = result with
            {
                SentimentLabel = sentiment.SentimentLabel,
                SentimentConfidence = sentiment.Confidence,
                SentimentModelName = sentiment.ModelName,
                SentimentAnalyzedAt = sentiment.AnalyzedAt
            };
        }
        var sentimentJob = await db.TicketSentimentJobs.AsNoTracking()
            .Where(job => job.SupportTicketId == ticketId)
            .OrderByDescending(job => job.EventSequence)
            .FirstOrDefaultAsync(cancellationToken);
        if (sentimentJob is not null)
        {
            result = result with
            {
                SentimentStatus = sentimentJob.Status,
                SentimentAttempts = sentimentJob.Attempts,
                SentimentErrorCategory = sentimentJob.LastFailureCategory
            };
        }
        return Ok(result);
    }
}
