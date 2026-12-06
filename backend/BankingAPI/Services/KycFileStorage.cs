using Amazon.S3;
using Amazon.S3.Model;
using Amazon;
using Microsoft.Extensions.Options;

namespace BankingAPI.Services;

public sealed class KycStorageOptions
{
    public const string SectionName = "KycStorage";
    public string Provider { get; set; } = "Local";
    public string? BucketName { get; set; }
    public string? Region { get; set; } = "ap-south-1";
    public string LocalPath { get; set; } = "PrivateUploads/Kyc";
}

public interface IKycFileStorage
{
    string Provider { get; }
    Task<string> UploadAsync(Stream content, string extension, CancellationToken cancellationToken = default);
    Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken = default);
    Task DeleteAsync(string key, CancellationToken cancellationToken = default);
}

public sealed class LocalKycFileStorage(IWebHostEnvironment environment, IOptions<KycStorageOptions> options) : IKycFileStorage
{
    private readonly string _root = Path.GetFullPath(Path.Combine(environment.ContentRootPath, options.Value.LocalPath));
    public string Provider => "Local";

    public async Task<string> UploadAsync(Stream content, string extension, CancellationToken cancellationToken = default)
    {
        Directory.CreateDirectory(_root);
        var key = $"{Guid.NewGuid():N}{extension}";
        var path = Path.Combine(_root, key);
        try
        {
            await using var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true);
            await content.CopyToAsync(output, cancellationToken);
        }
        catch
        {
            if (File.Exists(path)) File.Delete(path);
            throw;
        }
        return key;
    }

    public Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken = default)
    {
        var path = Resolve(key);
        return Task.FromResult<Stream?>(File.Exists(path) ? new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 81920, true) : null);
    }

    public Task DeleteAsync(string key, CancellationToken cancellationToken = default)
    {
        var path = Resolve(key);
        if (File.Exists(path)) File.Delete(path);
        return Task.CompletedTask;
    }

    private string Resolve(string key)
    {
        if (Path.GetFileName(key) != key) throw new ArgumentException("Invalid KYC storage key.", nameof(key));
        return Path.Combine(_root, key);
    }
}

public sealed class S3KycFileStorage : IKycFileStorage
{
    private readonly IAmazonS3 _s3;
    private readonly string _bucket;
    public string Provider => "S3";

    public S3KycFileStorage(IAmazonS3 s3, IOptions<KycStorageOptions> options)
    {
        _s3 = s3;
        _bucket = options.Value.BucketName!;
    }

    public async Task<string> UploadAsync(Stream content, string extension, CancellationToken cancellationToken = default)
    {
        var key = $"kyc/{Guid.NewGuid():N}{extension}";
        try
        {
            await _s3.PutObjectAsync(new PutObjectRequest
            {
                BucketName = _bucket, Key = key, InputStream = content,
                ServerSideEncryptionMethod = ServerSideEncryptionMethod.AES256
            }, cancellationToken);
        }
        catch
        {
            // A request can fail after S3 accepted the complete object; remove that key if present.
            try { await _s3.DeleteObjectAsync(_bucket, key, CancellationToken.None); }
            catch { /* Preserve the original upload failure; operational cleanup can be retried. */ }
            throw;
        }
        return key;
    }

    public async Task<Stream?> OpenReadAsync(string key, CancellationToken cancellationToken = default)
    {
        try
        {
            var response = await _s3.GetObjectAsync(_bucket, ValidateKey(key), cancellationToken);
            return new S3ResponseStream(response);
        }
        catch (AmazonS3Exception ex) when (ex.StatusCode == System.Net.HttpStatusCode.NotFound || ex.ErrorCode == "NoSuchKey") { return null; }
    }

    public async Task DeleteAsync(string key, CancellationToken cancellationToken = default) =>
        await _s3.DeleteObjectAsync(_bucket, ValidateKey(key), cancellationToken);

    private static string ValidateKey(string key) => key.StartsWith("kyc/", StringComparison.Ordinal) && key.Length <= 120
        ? key : throw new ArgumentException("Invalid KYC storage key.", nameof(key));

    private sealed class S3ResponseStream(GetObjectResponse response) : Stream
    {
        private readonly Stream _inner = response.ResponseStream;
        protected override void Dispose(bool disposing) { if (disposing) { _inner.Dispose(); response.Dispose(); } base.Dispose(disposing); }
        public override async ValueTask DisposeAsync() { await _inner.DisposeAsync(); response.Dispose(); GC.SuppressFinalize(this); }
        public override bool CanRead => _inner.CanRead; public override bool CanSeek => false; public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException(); public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() => throw new NotSupportedException(); public override int Read(byte[] b, int o, int c) => _inner.Read(b,o,c);
        public override ValueTask<int> ReadAsync(Memory<byte> b, CancellationToken ct = default) => _inner.ReadAsync(b, ct);
        public override Task<int> ReadAsync(byte[] b, int o, int c, CancellationToken ct) => _inner.ReadAsync(b,o,c,ct);
        public override long Seek(long o, SeekOrigin so) => throw new NotSupportedException(); public override void SetLength(long v) => throw new NotSupportedException(); public override void Write(byte[] b,int o,int c) => throw new NotSupportedException();
    }
}
