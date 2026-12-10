namespace BankingAPI.Services.AI;

public sealed class AiServiceOptions
{
    public const string SectionName = "AiService";

    public string BaseUrl { get; set; } = "http://127.0.0.1:8001/";

    public string InternalServiceKey { get; set; } = string.Empty;

    public int TimeoutSeconds { get; set; } = 75;

    public static bool IsSafeBaseUrl(string? value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
        uri.Scheme is "http" or "https" &&
        string.IsNullOrEmpty(uri.UserInfo) &&
        string.IsNullOrEmpty(uri.Query) &&
        string.IsNullOrEmpty(uri.Fragment) &&
        (uri.Scheme == Uri.UriSchemeHttps || uri.IsLoopback);

    public static bool IsValidInternalServiceKey(string? value) =>
        value is { Length: >= 32 } && value.All(character =>
            char.IsAsciiLetterOrDigit(character) || character is '-' or '_');
}
