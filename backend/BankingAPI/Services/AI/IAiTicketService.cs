using BankingAPI.DTOs.AI;

namespace BankingAPI.Services.AI;

public interface IAiTicketService
{
    Task<AiGeneratedTextResponseDto> GenerateSummaryAsync(
        AiTicketContextRequestDto ticket,
        CancellationToken cancellationToken);

    Task<AiGeneratedTextResponseDto> GenerateSuggestedResponseAsync(
        AiTicketContextRequestDto ticket,
        CancellationToken cancellationToken);

    Task<AiNextBestActionResponseDto> GenerateNextBestActionAsync(
        AiNextBestActionRequestDto ticket,
        CancellationToken cancellationToken);
}

public sealed class AiTicketServiceException(int statusCode, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}
