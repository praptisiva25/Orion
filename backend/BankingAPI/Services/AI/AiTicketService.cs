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

    public AiTicketService(
        HttpClient httpClient,
        IOptions<AiServiceOptions> options,
        ILogger<AiTicketService>? logger = null)
    {
        _httpClient = httpClient;
        _options = options.Value;
        _logger = logger;
    }

    public Task<string> GenerateSummaryAsync(
        AiTicketContextRequestDto ticket,
        CancellationToken cancellationToken) =>
        GenerateAsync("v1/tickets/summary", ticket, cancellationToken);

    public Task<string> GenerateSuggestedResponseAsync(
        AiTicketContextRequestDto ticket,
        CancellationToken cancellationToken) =>
        GenerateAsync("v1/tickets/suggested-response", ticket, cancellationToken);

    public async Task<AiNextBestActionResponseDto> GenerateNextBestActionAsync(
        AiNextBestActionRequestDto ticket,
        CancellationToken cancellationToken)
    {
        const string endpoint = "v1/nba/recommendations";
        ValidateConfiguration();
        using var request = new HttpRequestMessage(HttpMethod.Post, endpoint)
        {
            Content = JsonContent.Create(ticket)
        };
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
                    "AI service returned a non-success response; endpoint={Endpoint} status_code={StatusCode} reason={ReasonPhrase}",
                    endpoint,
                    (int)response.StatusCode,
                    response.ReasonPhrase);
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
                _logger?.LogWarning(
                    "AI service response validation failed; endpoint={Endpoint} status_code={StatusCode}",
                    endpoint,
                    (int)response.StatusCode);
                throw new AiTicketServiceException(502, "AI service returned an invalid recommendation response.");
            }
            return result!;
        }
        catch (AiTicketServiceException)
        {
            throw;
        }
        catch (OperationCanceledException exception) when (!cancellationToken.IsCancellationRequested)
        {
            _logger?.LogWarning(
                exception,
                "AI service request timed out; endpoint={Endpoint} base_address={BaseAddress} timeout_seconds={TimeoutSeconds}",
                endpoint,
                GetSafeBaseAddress(),
                _options.TimeoutSeconds);
            throw new AiTicketServiceException(504, "AI service request timed out.");
        }
        catch (HttpRequestException exception)
        {
            _logger?.LogError(
                exception,
                "AI service transport failure; endpoint={Endpoint} base_address={BaseAddress} http_status={HttpStatusCode} socket_error={SocketErrorCode}",
                endpoint,
                GetSafeBaseAddress(),
                exception.StatusCode is null ? null : (int)exception.StatusCode.Value,
                exception.HttpRequestError);
            throw new AiTicketServiceException(503, "AI service is unavailable.");
        }
        catch (JsonException exception)
        {
            _logger?.LogError(
                exception,
                "AI service returned invalid JSON; endpoint={Endpoint} base_address={BaseAddress}",
                endpoint,
                GetSafeBaseAddress());
            throw new AiTicketServiceException(502, "AI service returned an invalid recommendation response.");
        }
    }

    private async Task<string> GenerateAsync(
        string endpoint,
        AiTicketContextRequestDto ticket,
        CancellationToken cancellationToken)
    {
        ValidateConfiguration();

        using var request = new HttpRequestMessage(HttpMethod.Post, endpoint)
        {
            Content = JsonContent.Create(ticket)
        };
        request.Headers.Authorization = new AuthenticationHeaderValue(
            "Bearer", _options.InternalServiceKey);

        try
        {
            using var response = await _httpClient.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                _logger?.LogWarning(
                    "AI service returned a non-success response; endpoint={Endpoint} status_code={StatusCode} reason={ReasonPhrase}",
                    endpoint,
                    (int)response.StatusCode,
                    response.ReasonPhrase);
            }
            if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
                throw new AiTicketServiceException(502, "AI service authentication failed.");

            if (response.StatusCode == HttpStatusCode.TooManyRequests)
                throw new AiTicketServiceException(503, "AI service is busy. Please try again shortly.");

            if (response.StatusCode == HttpStatusCode.ServiceUnavailable)
                throw new AiTicketServiceException(503, "AI service is temporarily unavailable.");

            if (response.StatusCode == HttpStatusCode.UnprocessableEntity)
                throw new AiTicketServiceException(422, "Invalid ticket content. Your message was flagged by our security checks. Please review it and submit a valid support request.");

            if (!response.IsSuccessStatusCode)
                throw new AiTicketServiceException(502, "AI generation failed.");

            var result = await response.Content.ReadFromJsonAsync<AiGeneratedTextResponseDto>(
                cancellationToken: cancellationToken);

            if (string.IsNullOrWhiteSpace(result?.Result))
                throw new AiTicketServiceException(502, "AI service returned an empty result.");

            return result.Result;
        }
        catch (AiTicketServiceException)
        {
            throw;
        }
        catch (OperationCanceledException exception) when (!cancellationToken.IsCancellationRequested)
        {
            _logger?.LogWarning(
                exception,
                "AI service request timed out; endpoint={Endpoint} base_address={BaseAddress} timeout_seconds={TimeoutSeconds}",
                endpoint,
                GetSafeBaseAddress(),
                _options.TimeoutSeconds);
            throw new AiTicketServiceException(504, "AI service request timed out.");
        }
        catch (HttpRequestException exception)
        {
            _logger?.LogError(
                exception,
                "AI service transport failure; endpoint={Endpoint} base_address={BaseAddress} http_status={HttpStatusCode} socket_error={SocketErrorCode}",
                endpoint,
                GetSafeBaseAddress(),
                exception.StatusCode is null ? null : (int)exception.StatusCode.Value,
                exception.HttpRequestError);
            throw new AiTicketServiceException(503, "AI service is unavailable.");
        }
        catch (JsonException exception)
        {
            _logger?.LogError(
                exception,
                "AI service returned invalid JSON; endpoint={Endpoint} base_address={BaseAddress}",
                endpoint,
                GetSafeBaseAddress());
            throw new AiTicketServiceException(502, "AI service returned an invalid response.");
        }
    }

    private void ValidateConfiguration()
    {
        var baseUrlValid =
            Uri.TryCreate(_options.BaseUrl, UriKind.Absolute, out var baseUri) &&
            (baseUri.Scheme == Uri.UriSchemeHttp || baseUri.Scheme == Uri.UriSchemeHttps) &&
            string.IsNullOrEmpty(baseUri.UserInfo) &&
            string.IsNullOrEmpty(baseUri.Query) &&
            string.IsNullOrEmpty(baseUri.Fragment);
        var timeoutValid = _options.TimeoutSeconds is >= 1 and <= 180;
        var key = _options.InternalServiceKey ?? string.Empty;
        var keyValid = key.Length >= 32 && key.All(character =>
            char.IsAsciiLetterOrDigit(character) || character is '-' or '_');

        if (!baseUrlValid || !timeoutValid || !keyValid)
        {
            _logger?.LogError(
                "AI service configuration validation failed; base_url_valid={BaseUrlValid} timeout_valid={TimeoutValid} internal_key_valid={InternalKeyValid} timeout_seconds={TimeoutSeconds} base_address={BaseAddress}",
                baseUrlValid,
                timeoutValid,
                keyValid,
                _options.TimeoutSeconds,
                GetSafeBaseAddress());
            throw new AiTicketServiceException(503, "AI service is not configured correctly.");
        }
    }

    private string GetSafeBaseAddress()
    {
        var address = _httpClient.BaseAddress;
        if (address is null)
            return "(not set)";

        return $"{address.Scheme}://{address.Host}:{address.Port}/";
    }

    private static bool IsValidRecommendationResponse(AiNextBestActionResponseDto? response)
    {
        const string generalDisclaimer = "General AI guidance — These suggestions are generated using general AI knowledge. They have not been verified against Orion's internal policies or approved banking procedures.";
        if (response is null || !response.AdvisoryOnly || response.Recommendations is null || response.Recommendations.Count is < 1 or > 5 ||
            response.RecommendationMode is not ("knowledge_backed" or "general_guidance") ||
            (response.RecommendationMode == "knowledge_backed" && (!response.EvidenceAvailable || response.Disclaimer is not null)) ||
            (response.RecommendationMode == "general_guidance" && (response.EvidenceAvailable || response.Disclaimer != generalDisclaimer)))
        {
            return false;
        }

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
}
