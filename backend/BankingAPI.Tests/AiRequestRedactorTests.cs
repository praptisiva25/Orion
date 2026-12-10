using BankingAPI.DTOs.AI;
using BankingAPI.Services.AI;
using System.Text.Json;
using Xunit;

namespace BankingAPI.Tests;

public sealed class AiRequestRedactorTests
{
    private readonly AiRequestRedactor _redactor = new();

    [Fact]
    public void Redact_PreservesConversationOrderAndTimestampsForBothConversationLists()
    {
        var sentAt = new DateTime(2026, 12, 9, 10, 30, 0, DateTimeKind.Utc);
        var original = new AiTicketContextRequestDto
        {
            Subject = "Transfer issue",
            Description = "The transfer is pending.",
            Messages = [new AiConversationMessageDto { SenderRole = "officer", Message = "I will check.", SentAt = sentAt }]
        };
        var nba = new AiNextBestActionRequestDto
        {
            TicketId = 7,
            Subject = "Transfer issue",
            Description = "The transfer is pending.",
            Status = "Open",
            Priority = "Normal",
            Messages = [new AiCustomerMessageDto { Message = "Still pending.", SentAt = sentAt }],
            SafetyMessages = [new AiConversationMessageDto { SenderRole = "officer", Message = "I will check.", SentAt = sentAt }]
        };

        var safeTicket = _redactor.Redact(original);
        var safeNba = _redactor.Redact(nba);

        Assert.Equal(sentAt, safeTicket.Messages[0].SentAt);
        Assert.Equal(sentAt, safeNba.Messages[0].SentAt);
        Assert.Equal(sentAt, safeNba.SafetyMessages[0].SentAt);
        Assert.Contains("sent_at", JsonSerializer.Serialize(safeTicket.Messages[0]));
    }

    [Theory]
    [InlineData("Call me at +91 98765 43210", "[PHONE_REDACTED]")]
    [InlineData("My mobile is 09876543210", "[PHONE_REDACTED]")]
    [InlineData("International +1 (415) 555-2671", "[PHONE_REDACTED]")]
    [InlineData("Email customer@example.com", "[EMAIL_REDACTED]")]
    [InlineData("Account number: 123456789012", "[ACCOUNT_NUMBER_REDACTED]")]
    [InlineData("Card 4111 1111 1111 1111", "[CARD_NUMBER_REDACTED]")]
    [InlineData("Aadhaar: 2345 6789 0123", "[AADHAAR_REDACTED]")]
    [InlineData("PAN: ABCDE1234F", "[PAN_REDACTED]")]
    [InlineData("OTP: 123456, PIN is 1234 and CVV: 123", "[AUTH_SECRET_REDACTED]")]
    [InlineData("Password: mysecret", "[AUTH_SECRET_REDACTED]")]
    public void RedactText_RemovesSensitiveValues(string value, string placeholder) =>
        Assert.Contains(placeholder, _redactor.RedactText(value));

    [Fact]
    public void RedactText_KeepsAmountsDatesAndAmbiguousReferences()
    {
        var result = _redactor.RedactText("Transfer of INR 12,500.00 on 2026-12-10 failed, reference 12345678.");
        Assert.Contains("INR 12,500.00", result);
        Assert.Contains("2026-12-10", result);
        Assert.Contains("12345678", result);
    }

    [Fact]
    public void RedactText_RedactsAddressWithoutConsumingFollowingBankingIssue()
    {
        var result = _redactor.RedactText(
            "Address: 10 Main St. My card payment failed.");

        Assert.Equal("Address: [ADDRESS_REDACTED] My card payment failed.", result);
    }

    [Fact]
    public void RedactText_RedactsFullStreetAddressAndPreservesFollowingContext()
    {
        var result = _redactor.RedactText(
            "Address: 12 Main Street, Mumbai, Maharashtra 400001. My UPI transfer failed.");

        Assert.Equal("Address: [ADDRESS_REDACTED]. My UPI transfer failed.", result);
    }

    [Theory]
    [InlineData("INR 9876543210")]
    [InlineData("\u20B9 9876543210")]
    [InlineData("\u20AC 9876543210")]
    [InlineData("\u00A3 9876543210")]
    public void RedactText_PreservesCurrencyPrefixedTenDigitAmounts(string amount) =>
        Assert.Equal(amount, _redactor.RedactText(amount));

    [Fact]
    public void RedactText_RedactsEmailBeforeSentencePunctuation()
    {
        Assert.Equal("Email [EMAIL_REDACTED].", _redactor.RedactText("Email customer@example.com."));
    }

    [Fact]
    public void Redact_RequestUsesConsistentPlaceholdersAcrossFieldsAndPreservesOriginal()
    {
        const string email = "customer@example.com";
        var original = new AiTicketContextRequestDto
        {
            Subject = $"Contact {email}",
            Description = $"Reply to {email}; transfer INR 2500 on 2026-12-10",
            Messages = [new AiConversationMessageDto { SenderRole = "customer", Message = $"Email {email}" }]
        };

        var result = _redactor.Redact(original);

        Assert.Equal("Contact [EMAIL_REDACTED]", result.Subject);
        Assert.Contains("[EMAIL_REDACTED]", result.Description);
        Assert.Contains("[EMAIL_REDACTED]", result.Messages[0].Message);
        Assert.Contains(email, original.Description);
        Assert.Contains("INR 2500", result.Description);
        Assert.Contains("2026-12-10", result.Description);
    }
}
