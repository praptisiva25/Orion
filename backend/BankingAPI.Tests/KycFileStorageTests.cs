using Amazon.S3;
using Amazon.S3.Model;
using BankingAPI.Services;
using BankingAPI.Controllers;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Options;
using Moq;
using Xunit;

namespace BankingAPI.Tests;

public sealed class KycFileStorageTests
{
    [Fact]
    public async Task LocalStorage_UploadsAndRetrievesOpaqueKey()
    {
        var root = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        var env = new Mock<IWebHostEnvironment>();
        env.SetupGet(x => x.ContentRootPath).Returns(root);
        var storage = new LocalKycFileStorage(env.Object, Options.Create(new KycStorageOptions()));
        var bytes = "%PDF-test"u8.ToArray();
        var key = await storage.UploadAsync(new MemoryStream(bytes), ".pdf");
        Assert.DoesNotContain("/", key);
        await using (var read = await storage.OpenReadAsync(key))
        {
            using var result = new MemoryStream();
            await read!.CopyToAsync(result);
            Assert.Equal(bytes, result.ToArray());
        }
        await storage.DeleteAsync(key);
        Assert.Null(await storage.OpenReadAsync(key));
        Directory.Delete(root, true);
    }

    [Fact]
    public async Task S3Storage_UsesPrivatePrefixAndServerSideEncryption()
    {
        var client = new Mock<IAmazonS3>();
        client.Setup(x => x.PutObjectAsync(It.IsAny<PutObjectRequest>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new PutObjectResponse());
        client.Setup(x => x.GetObjectAsync("private-test-bucket", It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => new GetObjectResponse { ResponseStream = new MemoryStream("hello"u8.ToArray()) });
        var storage = new S3KycFileStorage(client.Object, Options.Create(new KycStorageOptions { BucketName = "private-test-bucket" }));
        var key = await storage.UploadAsync(new MemoryStream("hello"u8.ToArray()), ".pdf");
        Assert.StartsWith("kyc/", key);
        client.Verify(x => x.PutObjectAsync(It.Is<PutObjectRequest>(r => r.BucketName == "private-test-bucket" && r.Key == key && r.ServerSideEncryptionMethod == ServerSideEncryptionMethod.AES256), It.IsAny<CancellationToken>()), Times.Once);
        await using var content = await storage.OpenReadAsync(key);
        Assert.NotNull(content);
        await Assert.ThrowsAsync<ArgumentException>(() => storage.OpenReadAsync("elsewhere/key"));
    }

    [Fact]
    public async Task S3Storage_ReturnsNullForMissingObject()
    {
        var client = new Mock<IAmazonS3>();
        client.Setup(x => x.GetObjectAsync("private-test-bucket", "kyc/missing.pdf", It.IsAny<CancellationToken>()))
            .ThrowsAsync(new AmazonS3Exception("missing") { StatusCode = System.Net.HttpStatusCode.NotFound });
        var storage = new S3KycFileStorage(client.Object, Options.Create(new KycStorageOptions { BucketName = "private-test-bucket" }));
        Assert.Null(await storage.OpenReadAsync("kyc/missing.pdf"));
    }

    [Fact]
    public async Task S3Storage_CleansUpWhenPutFailsAfterRequest()
    {
        var client = new Mock<IAmazonS3>();
        client.Setup(x => x.PutObjectAsync(It.IsAny<PutObjectRequest>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new AmazonS3Exception("simulated partial failure"));
        client.Setup(x => x.DeleteObjectAsync("private-test-bucket", It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new DeleteObjectResponse());
        var storage = new S3KycFileStorage(client.Object, Options.Create(new KycStorageOptions { BucketName = "private-test-bucket" }));
        await Assert.ThrowsAsync<AmazonS3Exception>(() => storage.UploadAsync(new MemoryStream("x"u8.ToArray()), ".pdf"));
        client.Verify(x => x.DeleteObjectAsync("private-test-bucket", It.Is<string>(key => key.StartsWith("kyc/")), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public void FileEndpoint_RequiresAdminOrOfficerRole()
    {
        var method = typeof(KycController).GetMethod(nameof(KycController.GetDocumentFile))!;
        var roles = method.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), false)
            .Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Single().Roles;
        Assert.Equal("Admin,Officer", roles);
    }
}
