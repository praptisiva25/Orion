using System.Net.Http.Headers;
using System.Security.Claims;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace BankingAPI.Controllers;

[ApiController]
[Route("api/admin/knowledge-base/documents")]
[Authorize(Roles = "Admin")]
public sealed class AdminKnowledgeBaseController(HttpClient client, IOptions<Services.AI.AiServiceOptions> options) : ControllerBase
{
    private readonly Services.AI.AiServiceOptions _options = options.Value;

    [HttpGet]
    public Task<IActionResult> List(CancellationToken cancellationToken) => ForwardAsync(
        new HttpRequestMessage(HttpMethod.Get, "v1/knowledge-base/documents"), cancellationToken);

    [HttpPost]
    [RequestSizeLimit(26_000_000)]
    public async Task<IActionResult> Upload(IFormFile file, [FromForm] string manifest_json, CancellationToken cancellationToken)
    {
        if (file is null || file.Length is <= 0 or > 25_000_000 || !file.FileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { message = "Upload a PDF smaller than 25 MB." });
        await using var stream = file.OpenReadStream();
        using var form = new MultipartFormDataContent();
        var fileContent = new StreamContent(stream);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
        form.Add(fileContent, "file", Path.GetFileName(file.FileName));
        form.Add(new StringContent(manifest_json ?? string.Empty), "manifest_json");
        return await ForwardAsync(new HttpRequestMessage(HttpMethod.Post, "v1/knowledge-base/documents") { Content = form }, cancellationToken);
    }

    [HttpDelete("{documentId}")]
    public Task<IActionResult> Delete(string documentId, CancellationToken cancellationToken) => ForwardAsync(
        new HttpRequestMessage(HttpMethod.Delete, $"v1/knowledge-base/documents/{Uri.EscapeDataString(documentId)}"), cancellationToken);


    [HttpPost("{documentId}/{version}/approve")]
    public Task<IActionResult> Approve(string documentId, string version, [FromBody] KnowledgeBaseApprovalRequest request, CancellationToken cancellationToken)
    {
        var reviewer = User.FindFirstValue(ClaimTypes.Name);
        if (string.IsNullOrWhiteSpace(reviewer))
            return Task.FromResult<IActionResult>(Unauthorized(new { message = "Your account name could not be verified. Please sign in again." }));
        if (string.IsNullOrWhiteSpace(request.ReviewedContentHash) || !System.Text.RegularExpressions.Regex.IsMatch(request.ReviewedContentHash, "^[a-fA-F0-9]{64}$"))
            return Task.FromResult<IActionResult>(BadRequest(new { message = "The document content hash is invalid. Refresh the page and try again." }));
        var body = JsonContent.Create(new { reviewer, reviewed_content_hash = request.ReviewedContentHash });
        return ForwardAsync(new HttpRequestMessage(HttpMethod.Post, $"v1/knowledge-base/documents/{Uri.EscapeDataString(documentId)}/{Uri.EscapeDataString(version)}/approve") { Content = body }, cancellationToken);
    }

    private async Task<IActionResult> ForwardAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(_options.InternalServiceKey) ||
            _options.InternalServiceKey.Length < 32 ||
            client.BaseAddress is null ||
            (client.BaseAddress.Scheme != Uri.UriSchemeHttp && client.BaseAddress.Scheme != Uri.UriSchemeHttps))
        {
            request.Dispose();
            return StatusCode(503, new
            {
                message = "Knowledge Base is not configured correctly. Please check the AI service URL and try again."
            });
        }

        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.InternalServiceKey);
        try
        {
            using (request)
            using (var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken))
            {
                var body = await response.Content.ReadAsStringAsync(cancellationToken);
                return new ContentResult { StatusCode = (int)response.StatusCode, Content = body, ContentType = "application/json" };
            }
        }
        catch (HttpRequestException)
        {
            return StatusCode(502, new { message = "Knowledge Base is temporarily unavailable. Please try again shortly." });
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return StatusCode(504, new { message = "Knowledge Base took too long to respond. Please try again." });
        }
        catch (InvalidOperationException)
        {
            return StatusCode(503, new
            {
                message = "Knowledge Base is not configured correctly. Please check the AI service URL and try again."
            });
        }
    }
}

public sealed record KnowledgeBaseApprovalRequest(string ReviewedContentHash);
