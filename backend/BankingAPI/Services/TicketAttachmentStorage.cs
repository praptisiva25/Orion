using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.Extensions.Options;

namespace BankingAPI.Services;

public interface ITicketAttachmentStorage
{
    string Provider { get; }
    Task<string> UploadAsync(int ticketId, Stream content, string extension, CancellationToken cancellationToken = default);
    Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken = default);
    Task DeleteAsync(string key, CancellationToken cancellationToken = default);
}

public sealed class LocalTicketAttachmentStorage : ITicketAttachmentStorage
{
    private readonly string _root;
    public string Provider => "Local";

    public LocalTicketAttachmentStorage(IWebHostEnvironment environment)
    {
        _root = Path.GetFullPath(Path.Combine(environment.ContentRootPath, "PrivateUploads", "TicketMessages"));
    }

    public async Task<string> UploadAsync(int ticketId, Stream content, string extension, CancellationToken cancellationToken = default)
    {
        var folder = Path.Combine(_root, ticketId.ToString());
        Directory.CreateDirectory(folder);
        var name = $"{Guid.NewGuid():N}{extension}";
        var key = $"{ticketId}/{name}";
        var path = Path.Combine(folder, name);
        try
        {
            await using var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true);
            await content.CopyToAsync(output, cancellationToken);
            return key;
        }
        catch
        {
            if (File.Exists(path)) File.Delete(path);
            throw;
        }
    }

    public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken = default)
    {
        var path = Resolve(key);
        Stream? stream = File.Exists(path) ? new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 81920, true) : null;
        return Task.FromResult(stream);
    }

    public Task DeleteAsync(string key, CancellationToken cancellationToken = default)
    {
        var path = Resolve(key);
        if (File.Exists(path)) File.Delete(path);
        return Task.CompletedTask;
    }

    private string Resolve(string key)
    {
        var parts = key.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 2 || parts.Any(part => part is "." or ".." || Path.GetFileName(part) != part) || !int.TryParse(parts[0], out _))
            throw new ArgumentException("Invalid ticket attachment storage key.", nameof(key));
        return Path.Combine(_root, parts[0], parts[1]);
    }
}

public sealed class S3TicketAttachmentStorage : ITicketAttachmentStorage
{
    private readonly IAmazonS3 _s3;
    private readonly string _bucket;
    public string Provider => "S3";

    public S3TicketAttachmentStorage(IAmazonS3 s3, IOptions<KycStorageOptions> options)
    {
        _s3 = s3;
        _bucket = options.Value.BucketName!;
    }

    public async Task<string> UploadAsync(int ticketId, Stream content, string extension, CancellationToken cancellationToken = default)
    {
        var key = $"ticket-messages/{ticketId}/{Guid.NewGuid():N}{extension}";
        try
        {
            await _s3.PutObjectAsync(new PutObjectRequest
            {
                BucketName = _bucket,
                Key = key,
                InputStream = content,
                ServerSideEncryptionMethod = ServerSideEncryptionMethod.AES256
            }, cancellationToken);
        }
        catch
        {
            try { await _s3.DeleteObjectAsync(_bucket, key, CancellationToken.None); }
            catch { /* Preserve the original upload failure. */ }
            throw;
        }
        return key;
    }

    public async Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken = default)
    {
        var safeKey = ValidateKey(key);
        try
        {
            var response = await _s3.GetObjectAsync(_bucket, safeKey, cancellationToken);
            return new OwnedS3ResponseStream(response);
        }
        catch (AmazonS3Exception exception) when (exception.StatusCode == System.Net.HttpStatusCode.NotFound || exception.ErrorCode == "NoSuchKey")
        {
            return null;
        }
    }

    public async Task DeleteAsync(string key, CancellationToken cancellationToken = default) =>
        await _s3.DeleteObjectAsync(_bucket, ValidateKey(key), cancellationToken);

    private static string ValidateKey(string key)
    {
        if (!key.StartsWith("ticket-messages/", StringComparison.Ordinal) || key.Length > 512 ||
            key.Split('/').Any(part => part is "." or ".."))
            throw new ArgumentException("Invalid ticket attachment storage key.", nameof(key));
        return key;
    }

    private sealed class OwnedS3ResponseStream(GetObjectResponse response) : Stream
    {
        private readonly Stream _inner = response.ResponseStream;
        protected override void Dispose(bool disposing)
        {
            if (disposing) { _inner.Dispose(); response.Dispose(); }
            base.Dispose(disposing);
        }
        public override async ValueTask DisposeAsync()
        {
            await _inner.DisposeAsync();
            response.Dispose();
            GC.SuppressFinalize(this);
        }
        public override bool CanRead => _inner.CanRead;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() => throw new NotSupportedException();
        public override int Read(byte[] buffer, int offset, int count) => _inner.Read(buffer, offset, count);
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) => _inner.ReadAsync(buffer, cancellationToken);
        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) => _inner.ReadAsync(buffer, offset, count, cancellationToken);
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}