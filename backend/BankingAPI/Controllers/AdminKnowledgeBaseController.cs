using System.Net.Http.Headers;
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

    private async Task<IActionResult> ForwardAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (!Services.AI.AiServiceOptions.IsSafeBaseUrl(_options.BaseUrl) ||
            !Services.AI.AiServiceOptions.IsValidInternalServiceKey(_options.InternalServiceKey) ||
            _options.TimeoutSeconds is < 1 or > 180)
            return StatusCode(503, new { message = "Knowledge-base service is not configured." });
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
            return StatusCode(502, new { message = "Knowledge-base service is unavailable." });
        }
    }
}
