using System.Security.Claims;
using BankingAPI.Controllers;
using BankingAPI.Data;
using BankingAPI.DTOs.Kyc;
using BankingAPI.Models;
using BankingAPI.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Moq;
using Xunit;

namespace BankingAPI.Tests;

public sealed class KycControllerRegressionTests
{
    [Theory]
    [InlineData("doc.txt", "text/plain", "%PDF-test", "PAN", "Only PDF, JPG and PNG files are allowed.")]
    [InlineData("doc.pdf", "text/plain", "%PDF-test", "PAN", "The file content type does not match its extension.")]
    [InlineData("doc.pdf", "application/pdf", "%PDF-test", "Passport", "Invalid document type.")]
    [InlineData("doc.pdf", "application/pdf", "not-a-pdf", "PAN", "The file content does not match its extension.")]
    public async Task Upload_RejectsInvalidExtensionMimeTypeDocumentTypeAndSignature(
        string name, string contentType, string content, string documentType, string message)
    {
        using var db = CreateDb();
        var storage = new Mock<IKycFileStorage>();
        var controller = CreateController(db, storage.Object);
        var result = await controller.Upload(CreateFile(name, contentType, content), new KycUploadRequestDto { DocumentType = documentType }, CancellationToken.None);
        var badRequest = Assert.IsType<BadRequestObjectResult>(result);
        Assert.Contains(message, System.Text.Json.JsonSerializer.Serialize(badRequest.Value));
        storage.Verify(x => x.UploadAsync(It.IsAny<Stream>(), It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Upload_RejectsFilesOverFiveMegabytes()
    {
        using var db = CreateDb();
        var storage = new Mock<IKycFileStorage>();
        var controller = CreateController(db, storage.Object);
        var file = new FormFile(new MemoryStream("%PDF-test"u8.ToArray()), 0, 5_000_001, "file", "large.pdf") { Headers = new HeaderDictionary(), ContentType = "application/pdf" };
        var result = await controller.Upload(file, new KycUploadRequestDto { DocumentType = "PAN" }, CancellationToken.None);
        var badRequest = Assert.IsType<BadRequestObjectResult>(result);
        Assert.Contains("between 1 byte and 5 MB", System.Text.Json.JsonSerializer.Serialize(badRequest.Value));
        storage.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task ReviewerEndpoint_ReadsLegacyLocalPathAndKeepsFilePrivate()
    {
        var root = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        var legacyDirectory = Path.Combine(root, "PrivateUploads", "Kyc");
        Directory.CreateDirectory(legacyDirectory);
        var path = Path.Combine(legacyDirectory, "legacy.pdf");
        await File.WriteAllBytesAsync(path, "%PDF-legacy"u8.ToArray());
        try
        {
            using var db = CreateDb();
            db.KycDocuments.Add(Document(filePath: path));
            await db.SaveChangesAsync();
            var storage = new Mock<IKycFileStorage>();
            storage.SetupGet(x => x.Provider).Returns("Local");
            var controller = CreateController(db, storage.Object, root);
            var result = Assert.IsType<FileStreamResult>(await controller.GetDocumentFile(1));
            await using var responseStream = result.FileStream;
            using var output = new MemoryStream();
            await responseStream.CopyToAsync(output);
            Assert.Equal("%PDF-legacy", System.Text.Encoding.UTF8.GetString(output.ToArray()));
            Assert.Equal("nosniff", controller.Response.Headers["X-Content-Type-Options"]);
            storage.Verify(x => x.OpenReadAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
        }
        finally { Directory.Delete(root, true); }
    }

    [Fact]
    public async Task ReviewerEndpoint_UsesConfiguredStorageKeyAndReturnsSafeNotFoundForMissingObject()
    {
        using var db = CreateDb();
        db.KycDocuments.Add(Document(storageProvider: "S3", storageKey: "kyc/private-random.pdf"));
        await db.SaveChangesAsync();
        var storage = new Mock<IKycFileStorage>();
        storage.SetupGet(x => x.Provider).Returns("S3");
        storage.Setup(x => x.OpenReadAsync("kyc/private-random.pdf", It.IsAny<CancellationToken>())).ReturnsAsync((Stream?)null);
        var controller = CreateController(db, storage.Object);
        var result = Assert.IsType<NotFoundObjectResult>(await controller.GetDocumentFile(1));
        Assert.Contains("Document file is unavailable", result.Value!.ToString());
        Assert.DoesNotContain("kyc/private-random.pdf", result.Value.ToString());
        storage.Verify(x => x.OpenReadAsync("kyc/private-random.pdf", It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task ReviewerEndpoint_StreamsNewStorageMetadataWithoutReturningStorageLocation()
    {
        using var db = CreateDb();
        db.KycDocuments.Add(Document(storageProvider: "S3", storageKey: "kyc/private-random.pdf"));
        await db.SaveChangesAsync();
        var storage = new Mock<IKycFileStorage>();
        storage.SetupGet(x => x.Provider).Returns("S3");
        storage.Setup(x => x.OpenReadAsync("kyc/private-random.pdf", It.IsAny<CancellationToken>()))
            .ReturnsAsync(new MemoryStream("%PDF-valid"u8.ToArray()));
        var controller = CreateController(db, storage.Object);
        var result = Assert.IsType<FileStreamResult>(await controller.GetDocumentFile(1, download: true));
        await using var stream = result.FileStream;
        using var output = new MemoryStream();
        await stream.CopyToAsync(output);
        Assert.Equal("%PDF-valid", System.Text.Encoding.UTF8.GetString(output.ToArray()));
        Assert.Equal("application/pdf", result.ContentType);
        Assert.DoesNotContain("kyc/private-random.pdf", controller.Response.Headers["Content-Disposition"].ToString());
        Assert.DoesNotContain("private-test-bucket", controller.Response.Headers.ToString());
    }

    [Fact]
    public async Task ReviewerEndpoint_ReturnsGenericErrorWhenStorageThrows()
    {
        using var db = CreateDb();
        db.KycDocuments.Add(Document(storageProvider: "S3", storageKey: "kyc/secret-object.pdf"));
        await db.SaveChangesAsync();
        var storage = new Mock<IKycFileStorage>();
        storage.SetupGet(x => x.Provider).Returns("S3");
        storage.Setup(x => x.OpenReadAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new InvalidOperationException("private-test-bucket secret-object credential-details"));
        var controller = CreateController(db, storage.Object);
        var result = Assert.IsType<ObjectResult>(await controller.GetDocumentFile(1));
        Assert.Equal(StatusCodes.Status503ServiceUnavailable, result.StatusCode);
        var body = result.Value!.ToString();
        Assert.Contains("temporarily unavailable", body);
        Assert.DoesNotContain("private-test-bucket", body);
        Assert.DoesNotContain("credential-details", body);
        Assert.DoesNotContain("secret-object", body);
    }

    [Fact]
    public async Task ReviewerEndpoint_ReturnsNotFoundForMissingLegacyFile()
    {
        using var db = CreateDb();
        db.KycDocuments.Add(Document(filePath: Path.Combine(Path.GetTempPath(), "missing-kyc-document.pdf")));
        await db.SaveChangesAsync();
        var controller = CreateController(db, Mock.Of<IKycFileStorage>(), Path.GetTempPath());
        var result = Assert.IsType<NotFoundObjectResult>(await controller.GetDocumentFile(1));
        Assert.Contains("Document file is unavailable", result.Value!.ToString());
    }

    [Fact]
    public async Task Upload_CleansStorageWhenDatabasePersistenceFails()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        using var db = new FailingSaveDbContext(options);
        var storage = new Mock<IKycFileStorage>();
        storage.SetupGet(x => x.Provider).Returns("S3");
        storage.Setup(x => x.UploadAsync(It.IsAny<Stream>(), ".pdf", It.IsAny<CancellationToken>())).ReturnsAsync("kyc/failed-write.pdf");
        storage.Setup(x => x.DeleteAsync("kyc/failed-write.pdf", It.IsAny<CancellationToken>())).Returns(Task.CompletedTask);
        var controller = CreateController(db, storage.Object);
        await Assert.ThrowsAsync<InvalidOperationException>(() => controller.Upload(CreateFile("identity.pdf", "application/pdf", "%PDF-content"), new KycUploadRequestDto { DocumentType = "PAN" }, CancellationToken.None));
        storage.Verify(x => x.DeleteAsync("kyc/failed-write.pdf", It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public void CustomerRoleCannotUseReviewerFileRoute()
    {
        var method = typeof(KycController).GetMethod(nameof(KycController.GetDocumentFile))!;
        var routePolicy = method.GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), false)
            .Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Single();
        Assert.Equal("Admin,Officer", routePolicy.Roles);
        Assert.NotEqual("Customer", routePolicy.Roles);
    }

    private static ApplicationDbContext CreateDb() => new(new DbContextOptionsBuilder<ApplicationDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private static KycDocument Document(string? filePath = null, string? storageProvider = null, string? storageKey = null) => new()
    {
        UserId = 55, DocumentType = "PAN", FileName = "identity.pdf", FilePath = filePath,
        StorageProvider = storageProvider, StorageKey = storageKey, Status = "Pending"
    };

    private static FormFile CreateFile(string name, string contentType, string content)
    {
        var bytes = System.Text.Encoding.UTF8.GetBytes(content);
        return new FormFile(new MemoryStream(bytes), 0, bytes.Length, "file", name) { Headers = new HeaderDictionary(), ContentType = contentType };
    }

    private static KycController CreateController(ApplicationDbContext db, IKycFileStorage storage, string? contentRoot = null)
    {
        var environment = new Mock<IWebHostEnvironment>();
        environment.SetupGet(x => x.ContentRootPath).Returns(contentRoot ?? Path.GetTempPath());
        var controller = new KycController(db, environment.Object, storage, new AuditLogService(db), new NotificationService(db));
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(new[]
                {
                    new Claim(ClaimTypes.NameIdentifier, "55"), new Claim(ClaimTypes.Role, "Officer")
                }, "test"))
            }
        };
        return controller;
    }

    private sealed class FailingSaveDbContext(DbContextOptions<ApplicationDbContext> options) : ApplicationDbContext(options)
    {
        public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default) =>
            Task.FromException<int>(new InvalidOperationException("simulated database failure"));
    }
}
