using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using BankingAPI.DTOs.AI;
using Microsoft.Extensions.Options;

namespace BankingAPI.Services.AI;

public sealed class AiTicketService : IAiTicketService
{
    private readonly HttpClient _httpClient;
    private readonly AiServiceOptions _options;
    private readonly ILogger<AiTicketService>? _logger;
    private readonly IAiRequestRedactor _redactor;

    public AiTicketService(
        HttpClient httpClient,
        IOptions<AiServiceOptions> options,
        IAiRequestRedactor redactor,
        ILogger<AiTicketService>? logger = null)
    {
        _httpClient = httpClient;
        _options = options.Value;
        _logger = logger;
        _redactor = redactor;
    }

    public Task<AiGeneratedTextResponseDto> GenerateSummaryAsync(
        AiTicketContextRequestDto ticket,
        CancellationToken cancellationToken) =>
        GenerateAsync("v1/tickets/summary", ticket, cancellationToken, requireSafety: false);

    public Task<AiGeneratedTextResponseDto> GenerateSuggestedResponseAsync(
        AiTicketContextRequestDto ticket,
        CancellationToken cancellationToken) =>
        GenerateAsync("v1/tickets/suggested-response", ticket, cancellationToken, requireSafety: true);

    public async Task<AiNextBestActionResponseDto> GenerateNextBestActionAsync(
        AiNextBestActionRequestDto ticket,
        CancellationToken cancellationToken)
    {
        ValidateConfiguration();
        AiNextBestActionRequestDto sanitized;
        try { sanitized = _redactor.Redact(ticket); }
        catch (Exception) { throw new AiTicketServiceException(503, "AI request sanitization failed."); }
        using var request = new HttpRequestMessage(HttpMethod.Post, "v1/nba/recommendations")
        {
            Content = JsonContent.Create(sanitized)
        };
        request.Headers.Add("X-Orion-Operation-ID", NormalizeOperationId(sanitized.OperationId));
        request.Headers.Add("X-Orion-Ticket-ID", sanitized.TicketId.ToString(System.Globalization.CultureInfo.InvariantCulture));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.InternalServiceKey);

        try
        {
            using var response = await _httpClient.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                _logger?.LogWarning(
                    "NBA FastAPI call failed; stage=fastapi_http status_code={StatusCode}",
                    (int)response.StatusCode);
            }
            if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
                throw new AiTicketServiceException(502, "AI service authentication failed.");
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
                throw new AiTicketServiceException(503, "AI service is busy. Please try again shortly.");
            if (response.StatusCode == HttpStatusCode.ServiceUnavailable)
                throw new AiTicketServiceException(503, "Next Best Action service is temporarily unavailable. Please retry.");
            if (!response.IsSuccessStatusCode)
                throw new AiTicketServiceException(502, "Next Best Action generation failed.");

            var result = await response.Content.ReadFromJsonAsync<AiNextBestActionResponseDto>(
                cancellationToken: cancellationToken);
            if (!IsValidRecommendationResponse(result))
            {
                _logger?.LogWarning("NBA FastAPI call failed; stage=fastapi_response_validation status_code={StatusCode}", (int)response.StatusCode);
                throw new AiTicketServiceException(502, "AI service returned an invalid recommendation response.");
            }
            return result!;
        }
        catch (AiTicketServiceException)
        {
            throw;
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            _logger?.LogWarning("NBA FastAPI call failed; stage=fastapi_timeout");
            throw new AiTicketServiceException(504, "AI service request timed out.");
        }
        catch (HttpRequestException exception)
        {
            _logger?.LogWarning(
                "NBA FastAPI call failed; stage=fastapi_transport status_code={StatusCode}",
                exception.StatusCode is null ? null : (int)exception.StatusCode.Value);
            throw new AiTicketServiceException(503, "AI service is unavailable.");
        }
        catch (JsonException)
        {
            throw new AiTicketServiceException(502, "AI service returned an invalid recommendation response.");
        }
    }

    private async Task<AiGeneratedTextResponseDto> GenerateAsync(
        string endpoint,
        AiTicketContextRequestDto ticket,
        CancellationToken cancellationToken,
        bool requireSafety)
    {
        ValidateConfiguration();
        AiTicketContextRequestDto sanitized;
        try { sanitized = _redactor.Redact(ticket); }
        catch (Exception) { throw new AiTicketServiceException(503, "AI request sanitization failed."); }

        using var request = new HttpRequestMessage(HttpMethod.Post, endpoint)
        {
            Content = JsonContent.Create(sanitized)
        };
        request.Headers.Add("X-Orion-Operation-ID", NormalizeOperationId(sanitized.OperationId));
        if (sanitized.TicketId is int ticketId)
            request.Headers.Add("X-Orion-Ticket-ID", ticketId.ToString(System.Globalization.CultureInfo.InvariantCulture));
        request.Headers.Authorization = new AuthenticationHeaderValue(
            "Bearer", _options.InternalServiceKey);

        try
        {
            using var response = await _httpClient.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);
            if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
                throw new AiTicketServiceException(502, "AI service authentication failed.");

            if (response.StatusCode == HttpStatusCode.TooManyRequests)
                throw new AiTicketServiceException(503, "AI service is busy. Please try again shortly.");

            if (response.StatusCode == HttpStatusCode.ServiceUnavailable)
                throw new AiTicketServiceException(503, "AI safety review is temporarily unavailable. Please retry.");

            if (!response.IsSuccessStatusCode)
                throw new AiTicketServiceException(502, "AI generation failed.");

            var result = await response.Content.ReadFromJsonAsync<AiGeneratedTextResponseDto>(
                cancellationToken: cancellationToken);

            if (string.IsNullOrWhiteSpace(result?.Result) ||
                (requireSafety && !IsValidSafety(result.Safety)) ||
                (result?.Safety is not null && !IsValidSafety(result.Safety)))
                throw new AiTicketServiceException(502, "AI service returned an invalid response.");

            return result!;
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new AiTicketServiceException(504, "AI service request timed out.");
        }
        catch (HttpRequestException)
        {
            throw new AiTicketServiceException(503, "AI service is unavailable.");
        }
        catch (JsonException)
        {
            throw new AiTicketServiceException(502, "AI service returned an invalid response.");
        }
    }

    private void ValidateConfiguration()
    {
        if (!AiServiceOptions.IsSafeBaseUrl(_options.BaseUrl) ||
            _options.TimeoutSeconds is < 1 or > 180)
        {
            throw new AiTicketServiceException(503, "AI service is not configured correctly.");
        }

        var key = _options.InternalServiceKey;
        if (!AiServiceOptions.IsValidInternalServiceKey(key))
        {
            throw new AiTicketServiceException(503, "AI service is not configured correctly.");
        }
    }

    private static string NormalizeOperationId(string? value) =>
        value is { Length: 32 } && value.All(Uri.IsHexDigit) ? value : Guid.NewGuid().ToString("N");

    private static bool IsValidRecommendationResponse(AiNextBestActionResponseDto? response)
    {
        const string generalDisclaimer = "General AI guidance \u2014 These suggestions are generated using general AI knowledge. They have not been verified against Orion's internal policies or approved banking procedures.";
        if (response is null || !response.AdvisoryOnly || response.Recommendations is null || response.Recommendations.Count > 5 ||
            response.RecommendationMode is not ("knowledge_backed" or "general_guidance") ||
            !IsValidSafety(response.Safety) ||
            (response.RecommendationMode == "knowledge_backed" && (!response.EvidenceAvailable || response.Disclaimer is not null)) ||
            (response.RecommendationMode == "general_guidance" && (response.EvidenceAvailable ||
                (response.Safety?.Outcome == "IN_SCOPE" ? response.Disclaimer != generalDisclaimer : response.Disclaimer is not null))))
        {
            return false;
        }

        if (response.Safety!.Outcome != "IN_SCOPE")
            return response.Recommendations.Count == 0 && response.RecommendationMode == "general_guidance" &&
                   !response.EvidenceAvailable && response.Disclaimer is null;
        if (response.Recommendations.Count is < 1 or > 5)
            return false;

        return response.Recommendations.All(recommendation => recommendation is not null &&
            !string.IsNullOrWhiteSpace(recommendation.Title) &&
            !string.IsNullOrWhiteSpace(recommendation.Rationale) &&
            recommendation.RequiresOfficerReview &&
            (recommendation.Priority is null or "low" or "normal" or "high" or "urgent") &&
            recommendation.EvidenceSupportedGuidance is not null &&
            recommendation.AdditionalSuggestions is not null &&
            (response.RecommendationMode != "knowledge_backed" || recommendation.EvidenceSupportedGuidance.Count > 0) &&
            (response.RecommendationMode != "general_guidance" || recommendation.EvidenceSupportedGuidance.Count == 0) &&
            recommendation.SuggestedActions is not null &&
            recommendation.SuggestedActions.All(action => !string.IsNullOrWhiteSpace(action)) &&
            recommendation.MissingInformation is not null &&
            recommendation.EscalationConditions is not null &&
            recommendation.EvidenceReferences is not null &&
            (response.RecommendationMode == "knowledge_backed"
                ? recommendation.EvidenceReferences.Count > 0
                : recommendation.EvidenceReferences.Count == 0) &&
            recommendation.EvidenceReferences.All(evidence => evidence is not null &&
                !string.IsNullOrWhiteSpace(evidence.EvidenceId) &&
                !string.IsNullOrWhiteSpace(evidence.DocumentId) &&
                !string.IsNullOrWhiteSpace(evidence.Title) &&
                evidence.SourceType is "official_public" or "illustrative_internal" &&
                !string.IsNullOrWhiteSpace(evidence.SourceLabel) &&
                (evidence.SourceType != "illustrative_internal" || evidence.SourceLabel == "Illustrative Orion Demo Guidance") &&
                !string.IsNullOrWhiteSpace(evidence.Excerpt)));
    }

    private static bool IsValidSafety(AiSafetyClassificationDto? safety)
    {
        if (safety is null || string.IsNullOrWhiteSpace(safety.Explanation) || safety.Explanation.Length > 180 ||
            string.IsNullOrWhiteSpace(safety.ReasonCode) || safety.ReasonCode.Length > 48)
            return false;

        var reason = safety.ReasonCode;
        return safety.Outcome switch
        {
            "IN_SCOPE" => reason == "banking_support" && safety.OfficerGuidance is null,
            "OUT_OF_SCOPE" => reason == "unrelated_request" && safety.OfficerGuidance is null,
            "NEEDS_CLARIFICATION" => (reason is "insufficient_context" or "unintelligible_input") && safety.OfficerGuidance is null,
            "RESTRICTED" => (reason is "credential_request" or "prompt_extraction" or "safeguard_bypass" or "fraud_assistance" or "unsafe_request") && safety.OfficerGuidance is null,
            "ESCALATION_REQUIRED" => (reason is "suspected_fraud" or "security_incident" or "threat_or_harm" or "serious_dispute") &&
                                     !string.IsNullOrWhiteSpace(safety.OfficerGuidance) && safety.OfficerGuidance.Length <= 300,
            _ => false
        };
    }
}
