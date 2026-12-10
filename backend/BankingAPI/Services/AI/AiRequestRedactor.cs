using System.Text.RegularExpressions;
using BankingAPI.DTOs.AI;

namespace BankingAPI.Services.AI;

public interface IAiRequestRedactor
{
    AiTicketContextRequestDto Redact(AiTicketContextRequestDto request);
    AiNextBestActionRequestDto Redact(AiNextBestActionRequestDto request);
    string RedactText(string value);
}

public sealed class PiiRedactionException() : Exception("AI request sanitization failed.") { }

/// <summary>Creates sanitized request copies; original ticket records and DTOs are never changed.</summary>
public sealed class AiRequestRedactor : IAiRequestRedactor
{
    private static readonly TimeSpan MatchTimeout = TimeSpan.FromMilliseconds(250);
    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled;

    private static readonly Regex Email = new(
        @"(?<![\w.+-])[\w.%+-]+@(?:[\w-]+\.)+[A-Z]{2,}(?![\w-])", Options, MatchTimeout);
    private static readonly Regex Address = new(
        @"\b(?:(?:full|home|residential|mailing|permanent|current)\s+)?address\s*(?:is\s+|:|=)\s*(?<value>.+?)(?=(?:(?<!\b(?:St|Rd|Dr|Ln|Ct))(?<!\bAve)(?<!\bApt)(?<!\bBlvd)[.!?]\s+[A-Za-z]|(?:(?<=\bSt\.)|(?<=\bRd\.)|(?<=\bDr\.)|(?<=\bLn\.)|(?<=\bCt\.)|(?<=\bAve\.)|(?<=\bApt\.)|(?<=\bBlvd\.))\s+(?=(?:I|My|We|Our|The|This|That|Your|A|An|It|After|Since|But|However|Card|Payment|Transfer|Transaction|UPI|ATM|Failed|Unable|Please)\b)|[;\r\n]|$))", Options, MatchTimeout);
    private static readonly Regex NamedPerson = new(
        @"\b(?:my\s+name\s+is|customer\s+name|client\s+name|name)\s*(?:is\s+|:|=)\s*(?<value>[\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*){0,3})(?=\s*(?:[,;.]|\band\b|\bmy\b|$))", Options, MatchTimeout);
    private static readonly Regex SecretDigits = new(
        @"\b(?<label>one[- ]time\s+(?:password|code)|otp|pin|cvv|cvc|security\s+code)\b\s*(?:(?:is|:|=|#)\s*)?(?<value>\d{3,8})\b", Options, MatchTimeout);
    private static readonly Regex SecretText = new(
        @"\b(?<label>password|passphrase|passcode|api\s+key|access\s+token|secret\s+key)\b\s*(?:is\s+|:|=|#)\s*(?<value>""[^""]*""|'[^']*'|[^\s,;]+)", Options, MatchTimeout);
    private static readonly Regex BearerToken = new(
        @"\b(?<label>authorization)\s*:\s*bearer\s+(?<value>[A-Z0-9._~+/-]+=*)", Options, MatchTimeout);
    private static readonly Regex Aadhaar = new(
        @"\b(?:aadhaar|aadhar|uidai|uid)\s*(?:number|no\.?|#)?\s*(?:is\s+|:|=|#)?\s*(?<value>\d(?:[ -]?\d){11})\b", Options, MatchTimeout);
    private static readonly Regex Pan = new(
        @"\b(?:(?:permanent\s+account\s+number|pan(?:\s+card)?)\s*(?:is\s+|:|=|#)?\s*)?(?<value>[A-Z]{5}\d{4}[A-Z])\b", Options, MatchTimeout);
    private static readonly Regex CustomerIdentifier = new(
        @"\b(?:customer|client|user|member)\s*(?:id|number|no\.?|#)\s*(?:is\s+|:|=|#)?\s*(?<value>(?=[A-Z0-9-]{3,24}\b)(?=[A-Z0-9-]*\d)[A-Z0-9-]+)", Options, MatchTimeout);
    private static readonly Regex OtherIdentity = new(
        @"\b(?<label>passport|voter\s+id|driver'?s?\s+license|driving\s+license|tax\s+id)\s*(?:number|no\.?|#)?\s*(?:is\s+|:|=|#)?\s*(?<value>[A-Z0-9-]{5,24})", Options, MatchTimeout);
    private static readonly Regex DateOfBirth = new(
        @"\b(?:date\s+of\s+birth|dob)\s*(?:is\s+|:|=|#)?\s*(?<value>\d{1,4}[/-]\d{1,2}[/-]\d{1,4})", Options, MatchTimeout);
    private static readonly Regex AccountNumber = new(
        @"\b(?:bank\s+)?(?:account\s*(?:number|no\.?|#)|acct\s*(?:number|no\.?|#)|a/c)\s*(?:is\s+|:|=|#)?\s*(?<value>\d(?:[ -]?\d){7,17})\b", Options, MatchTimeout);
    private static readonly Regex CardNumber = new(
        @"(?<!\w)(?<value>(?:\d[ -]?){12,18}\d)(?!\w)", RegexOptions.CultureInvariant | RegexOptions.Compiled, MatchTimeout);
    private static readonly Regex PhoneCandidate = new(
        @"(?<!\w)(?<value>\+?\d[\d ()-]{5,20}\d)(?!\w)", RegexOptions.CultureInvariant | RegexOptions.Compiled, MatchTimeout);
    private static readonly Regex PhoneCue = new(
        @"\b(?:phone|mobile|telephone|tel|contact|call|whatsapp)\b", Options, MatchTimeout);
    private static readonly Regex NonPhoneContext = new(
        @"\b(?:transaction|txn|reference|ref(?:erence)?|amount|balance|date|interest|rate|percent|percentage|ticket|case|receipt|invoice)\b", Options, MatchTimeout);
    private static readonly Regex CurrencyContext = new(
        @"(?:\u20B9|\bINR\b|\bRs\.?|\bUSD\b|\bEUR\b|\bGBP\b|\$|\u20AC|\u00A3)\s*$", Options, MatchTimeout);

    public AiTicketContextRequestDto Redact(AiTicketContextRequestDto request)
    {
        if (request is null || request.Messages is null)
            throw new PiiRedactionException();

        var run = new RedactionRun();
        return new AiTicketContextRequestDto
        {
            TicketId = request.TicketId,
            OperationId = request.OperationId,
            Subject = run.Apply(request.Subject),
            Description = run.Apply(request.Description),
            Messages = request.Messages.Select(message => message is null
                ? throw new PiiRedactionException()
                : new AiConversationMessageDto
                {
                    SenderRole = message.SenderRole,
                    Message = run.Apply(message.Message),
                    SentAt = message.SentAt
                }).ToList()
        };
    }

    public AiNextBestActionRequestDto Redact(AiNextBestActionRequestDto request)
    {
        if (request is null || request.Messages is null || request.SafetyMessages is null)
            throw new PiiRedactionException();

        var run = new RedactionRun();
        return new AiNextBestActionRequestDto
        {
            TicketId = request.TicketId,
            OperationId = request.OperationId,
            Subject = run.Apply(request.Subject),
            Description = run.Apply(request.Description),
            Status = request.Status,
            Priority = request.Priority,
            Messages = request.Messages.Select(message => message is null
                ? throw new PiiRedactionException()
                : new AiCustomerMessageDto
                {
                    SenderRole = message.SenderRole,
                    Message = run.Apply(message.Message),
                    SentAt = message.SentAt
                }).ToList(),
            SafetyMessages = request.SafetyMessages.Select(message => message is null
                ? throw new PiiRedactionException()
                : new AiConversationMessageDto { SenderRole = message.SenderRole, Message = run.Apply(message.Message), SentAt = message.SentAt }).ToList(),
            LatestSentiment = request.LatestSentiment,
            CustomerContext = request.CustomerContext is null ? null : new AiCustomerContextDto
            {
                City = request.CustomerContext.City is null ? null : run.Apply(request.CustomerContext.City),
                State = request.CustomerContext.State is null ? null : run.Apply(request.CustomerContext.State)
            }
        };
    }

    public string RedactText(string value)
    {
        var run = new RedactionRun();
        return run.Apply(value);
    }

    private sealed class RedactionRun
    {
        public string Apply(string value)
        {
            if (value is null)
                throw new PiiRedactionException();

            try
            {
                var sanitized = Address.Replace(value, match => ReplaceGroup(match, "ADDRESS", "value"));
                sanitized = NamedPerson.Replace(sanitized, match => ReplaceGroup(match, "PERSON_NAME", "value"));
                sanitized = SecretDigits.Replace(sanitized, match => ReplaceGroup(match, "AUTH_SECRET", "value"));
                sanitized = SecretText.Replace(sanitized, match => ReplaceGroup(match, "AUTH_SECRET", "value"));
                sanitized = BearerToken.Replace(sanitized, match => ReplaceGroup(match, "AUTH_SECRET", "value"));
                sanitized = Email.Replace(sanitized, _ => "[EMAIL_REDACTED]");
                sanitized = Aadhaar.Replace(sanitized, match => ReplaceGroup(match, "AADHAAR", "value"));
                sanitized = Pan.Replace(sanitized, match => ReplaceGroup(match, "PAN", "value"));
                sanitized = CustomerIdentifier.Replace(sanitized, match => ReplaceGroup(match, "CUSTOMER_ID", "value"));
                sanitized = OtherIdentity.Replace(sanitized, match => ReplaceGroup(match, "IDENTITY_NUMBER", "value"));
                sanitized = DateOfBirth.Replace(sanitized, match => ReplaceGroup(match, "DATE_OF_BIRTH", "value"));
                sanitized = AccountNumber.Replace(sanitized, match => ReplaceGroup(match, "ACCOUNT_NUMBER", "value"));
                sanitized = CardNumber.Replace(sanitized, match => IsLuhnCard(match.Groups["value"].Value)
                    ? ReplaceGroup(match, "CARD_NUMBER", "value") : match.Value);
                sanitized = PhoneCandidate.Replace(sanitized, match => IsPhone(sanitized, match)
                    ? ReplaceGroup(match, "PHONE", "value") : match.Value);
                return sanitized;
            }
            catch (RegexMatchTimeoutException)
            {
                throw new PiiRedactionException();
            }
        }

        private static string ReplaceGroup(Match match, string category, string groupName)
        {
            var group = match.Groups[groupName];
            var relativeIndex = group.Index - match.Index;
            return match.Value[..relativeIndex] + $"[{category}_REDACTED]" + match.Value[(relativeIndex + group.Length)..];
        }

        private static bool IsLuhnCard(string value)
        {
            var digits = value.Where(char.IsAsciiDigit).Select(character => character - '0').ToArray();
            if (digits.Length is < 13 or > 19 || digits.All(digit => digit == digits[0]))
                return false;

            var sum = 0;
            var doubleDigit = false;
            for (var index = digits.Length - 1; index >= 0; index--)
            {
                var digit = digits[index];
                if (doubleDigit && (digit *= 2) > 9)
                    digit -= 9;
                sum += digit;
                doubleDigit = !doubleDigit;
            }
            return sum % 10 == 0;
        }

        private static bool IsPhone(string text, Match match)
        {
            var digits = string.Concat(match.Groups["value"].Value.Where(char.IsAsciiDigit));
            if (digits.Length is < 7 or > 15)
                return false;

            var beforeStart = Math.Max(0, match.Index - 40);
            var before = text[beforeStart..match.Index];
            var afterLength = Math.Min(20, text.Length - match.Index - match.Length);
            var after = text.Substring(match.Index + match.Length, afterLength);
            var hasCue = PhoneCue.IsMatch(before) || PhoneCue.IsMatch(after);
            if (!hasCue && (NonPhoneContext.IsMatch(before) || CurrencyContext.IsMatch(before)))
                return false;

            var value = match.Groups["value"].Value;
            if (hasCue || value.StartsWith('+') || digits.StartsWith("00", StringComparison.Ordinal))
                return true;
            return (digits.Length == 10 && digits[0] is >= '6' and <= '9') ||
                   (digits.Length == 11 && digits[0] == '0' && digits[1] is >= '6' and <= '9') ||
                   (digits.Length == 12 && digits.StartsWith("91", StringComparison.Ordinal) && digits[2] is >= '6' and <= '9');
        }
    }
}
