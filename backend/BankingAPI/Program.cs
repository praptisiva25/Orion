
using System.Text;
using System.Diagnostics;
using BankingAPI.Data;
using BankingAPI.Models;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using BankingAPI.Services.AI;
using Microsoft.Extensions.Options;
using Amazon;
using Amazon.S3;
using BankingAPI.Services;

var builder = WebApplication.CreateBuilder(args);

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
if (allowedOrigins.Length == 0 && builder.Environment.IsDevelopment())
    allowedOrigins = ["http://localhost:3000"];
if (allowedOrigins.Length == 0 || allowedOrigins.Any(origin =>
        !Uri.TryCreate(origin, UriKind.Absolute, out var uri) ||
        uri.Scheme is not ("http" or "https") ||
        uri.GetLeftPart(UriPartial.Authority).TrimEnd('/') != origin.TrimEnd('/') ||
        origin.Contains('*')))
    throw new InvalidOperationException("Configure Cors:AllowedOrigins with one or more exact HTTP(S) frontend origins.");

builder.Services.Configure<KycStorageOptions>(builder.Configuration.GetSection(KycStorageOptions.SectionName));
var kycStorage = builder.Configuration.GetSection(KycStorageOptions.SectionName).Get<KycStorageOptions>() ?? new KycStorageOptions();
if (string.Equals(kycStorage.Provider, "S3", StringComparison.OrdinalIgnoreCase))
{
    if (string.IsNullOrWhiteSpace(kycStorage.BucketName) || string.IsNullOrWhiteSpace(kycStorage.Region))
        throw new InvalidOperationException("KycStorage:BucketName and KycStorage:Region are required when KycStorage:Provider is S3.");
    var region = RegionEndpoint.GetBySystemName(kycStorage.Region);
    builder.Services.AddSingleton<IAmazonS3>(_ => new AmazonS3Client(new AmazonS3Config { RegionEndpoint = region }));
    builder.Services.AddSingleton<IKycFileStorage, S3KycFileStorage>();
    builder.Services.AddSingleton<ITicketAttachmentStorage, S3TicketAttachmentStorage>();
}
else if (string.Equals(kycStorage.Provider, "Local", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddSingleton<IKycFileStorage, LocalKycFileStorage>();
    builder.Services.AddSingleton<ITicketAttachmentStorage, LocalTicketAttachmentStorage>();
}
else throw new InvalidOperationException("KycStorage:Provider must be Local or S3.");

builder.Services.AddCors(options =>
{
    options.AddPolicy("FrontendPolicy", policy =>
    {
        policy
            .WithOrigins(allowedOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod();
    });
});

var connectionString = builder.Configuration
    .GetConnectionString("DefaultConnection");
if (string.IsNullOrWhiteSpace(connectionString))
    throw new InvalidOperationException("ConnectionStrings:DefaultConnection is required.");

builder.Services.AddDbContext<ApplicationDbContext>(options =>
    options.UseNpgsql(connectionString));

builder.Services
    .AddIdentityCore<ApplicationUser>(options =>
    {
        options.Password.RequiredLength = 12;
        options.Password.RequireDigit = true;
        options.Password.RequireUppercase = true;
        options.Password.RequireLowercase = true;
        options.Password.RequireNonAlphanumeric = true;

        options.User.RequireUniqueEmail = true;

        options.Lockout.DefaultLockoutTimeSpan =
            TimeSpan.FromMinutes(15);
        options.Lockout.MaxFailedAccessAttempts = 5;
        options.Lockout.AllowedForNewUsers = true;
    })
    .AddRoles<IdentityRole<int>>()
    .AddEntityFrameworkStores<ApplicationDbContext>()
    .AddSignInManager()
    .AddDefaultTokenProviders();

var jwtKey = builder.Configuration["Jwt:Key"]
    ?? throw new InvalidOperationException("JWT key is missing.");

var jwtIssuer = builder.Configuration["Jwt:Issuer"]!;
var jwtAudience = builder.Configuration["Jwt:Audience"]!;
if (string.IsNullOrWhiteSpace(jwtIssuer) || string.IsNullOrWhiteSpace(jwtAudience))
    throw new InvalidOperationException("Jwt:Issuer and Jwt:Audience are required.");

builder.Services
    .AddAuthentication(options =>
    {
        options.DefaultAuthenticateScheme =
            JwtBearerDefaults.AuthenticationScheme;
        options.DefaultChallengeScheme =
            JwtBearerDefaults.AuthenticationScheme;
    })
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(
                Encoding.UTF8.GetBytes(jwtKey)),
            
            ValidateIssuer = true,
            ValidIssuer = jwtIssuer,
            
            ValidateAudience = true,
            ValidAudience = jwtAudience,
            
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromMinutes(1)
        };
        
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                var userManager = context.HttpContext.RequestServices
                .GetRequiredService<UserManager<ApplicationUser>>();
                
                var userId = context.Principal?
                .FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?
                .Value;
                
                if (!int.TryParse(userId, out var id))
                {
                    context.Fail("Invalid user identity.");
                    return;
                }

                var user = await userManager.FindByIdAsync(id.ToString());

                if (user == null || !user.IsActive)
                {
                    context.Fail("User account is inactive or unavailable.");
                }
            }
        };
    });


builder.Services.AddAuthorization();
builder.Services.AddDataProtection();
builder.Services.AddOpenApi();
builder.Services.AddScoped<AuditLogService>();
builder.Services.AddScoped<NotificationService>();
builder.Services.AddScoped<AdminSentimentAnalyticsService>();
builder.Services.AddScoped<ITicketSentimentQueryService, TicketSentimentQueryService>();
builder.Services.Configure<AiServiceOptions>(
    builder.Configuration.GetSection(AiServiceOptions.SectionName));
builder.Services.PostConfigure<AiServiceOptions>(options =>
{
    options.InternalServiceKey = builder.Configuration["INTERNAL_SERVICE_KEY"]
        ?? options.InternalServiceKey;
});
builder.Services.AddHttpClient<IAiTicketService, AiTicketService>((services, client) =>
{
    var options = services.GetRequiredService<IOptions<AiServiceOptions>>().Value;
    if (Uri.TryCreate(options.BaseUrl, UriKind.Absolute, out var baseUri) &&
        (baseUri.Scheme == Uri.UriSchemeHttp || baseUri.Scheme == Uri.UriSchemeHttps))
    {
        client.BaseAddress = new Uri(options.BaseUrl.EndsWith('/')
            ? options.BaseUrl
            : options.BaseUrl + "/");
    }

    client.Timeout = TimeSpan.FromSeconds(options.TimeoutSeconds is >= 1 and <= 180
        ? options.TimeoutSeconds
        : 75);
}).RedactLoggedHeaders(["Authorization"]);
builder.Services.AddHttpClient<ISentimentAnalysisClient, SentimentAnalysisClient>((services, client) =>
{
    var options = services.GetRequiredService<IOptions<AiServiceOptions>>().Value;
    if (Uri.TryCreate(options.BaseUrl, UriKind.Absolute, out var baseUri) &&
        (baseUri.Scheme == Uri.UriSchemeHttp || baseUri.Scheme == Uri.UriSchemeHttps))
    {
        client.BaseAddress = new Uri(options.BaseUrl.EndsWith('/') ? options.BaseUrl : options.BaseUrl + "/");
    }
    client.Timeout = TimeSpan.FromSeconds(options.TimeoutSeconds is >= 1 and <= 180
        ? options.TimeoutSeconds : 75);
}).RedactLoggedHeaders(["Authorization"]);
builder.Services.AddHttpClient<BankingAPI.Controllers.AdminKnowledgeBaseController>((services, client) =>
{
    var options = services.GetRequiredService<IOptions<AiServiceOptions>>().Value;
    var configuredBaseUrl = string.IsNullOrWhiteSpace(options.BaseUrl)
        ? "http://127.0.0.1:8001/"
        : options.BaseUrl.Trim();
    if (Uri.TryCreate(configuredBaseUrl, UriKind.Absolute, out var baseUri) &&
        (baseUri.Scheme == Uri.UriSchemeHttp || baseUri.Scheme == Uri.UriSchemeHttps))
        client.BaseAddress = new Uri(configuredBaseUrl.EndsWith('/') ? configuredBaseUrl : configuredBaseUrl + "/");
    client.Timeout = TimeSpan.FromSeconds(options.TimeoutSeconds is >= 1 and <= 180 ? options.TimeoutSeconds : 75);
}).RedactLoggedHeaders(["Authorization"]);
builder.Services.AddHostedService<TicketSentimentWorker>();

builder.Services.AddControllers().AddControllersAsServices();

var app = builder.Build();

app.UseExceptionHandler(errorApp => errorApp.Run(async context =>
{
    var exception = context.Features.Get<Microsoft.AspNetCore.Diagnostics.IExceptionHandlerPathFeature>()?.Error;
    var logger = context.RequestServices.GetRequiredService<ILogger<Program>>();
    logger.LogError(exception, "Unhandled request error.");

    context.Response.StatusCode = StatusCodes.Status500InternalServerError;
    context.Response.ContentType = "application/json";
    await context.Response.WriteAsJsonAsync(new
    {
        message = "Something went wrong while processing your request. Please try again. If the problem continues, contact support."
    });
}));

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();

    // Keep the database diagnostic endpoint out of production.
    app.MapGet("/db-test", async (ApplicationDbContext db) =>
    {
        var connected = await db.Database.CanConnectAsync();

        return connected
            ? Results.Ok("Connected to Neon PostgreSQL!")
            : Results.Problem("Could not connect to Neon.");
    });
}

if (!app.Environment.IsDevelopment())
{
    app.UseHttpsRedirection();
}

app.UseCors("FrontendPolicy");

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "healthy" }))
    .AllowAnonymous();


using (var scope = app.Services.CreateScope())
{
    var services = scope.ServiceProvider;

    var roleManager = services
        .GetRequiredService<RoleManager<IdentityRole<int>>>();

    var userManager = services
        .GetRequiredService<UserManager<ApplicationUser>>();

    var db = services
        .GetRequiredService<ApplicationDbContext>();
        

    await RunStartupSeederAsync(
        app.Logger,
        nameof(RoleSeeder),
        () => RoleSeeder.SeedAsync(roleManager, userManager));
    await RunStartupSeederAsync(
        app.Logger,
        nameof(AdminSeeder),
        () => AdminSeeder.SeedAsync(userManager, app.Configuration));
    await RunStartupSeederAsync(
        app.Logger,
        nameof(DbSeeder),
        () => DbSeeder.SeedAsync(db));
}

app.Run();

static async Task RunStartupSeederAsync(ILogger logger, string seederName, Func<Task> seedAsync)
{
    var stopwatch = Stopwatch.StartNew();
    logger.LogInformation("Startup seeder {Seeder} started.", seederName);

    try
    {
        await seedAsync();
        stopwatch.Stop();
        logger.LogInformation(
            "Startup seeder {Seeder} completed in {ElapsedMilliseconds} ms.",
            seederName,
            stopwatch.ElapsedMilliseconds);
    }
    catch (Exception exception)
    {
        stopwatch.Stop();
        logger.LogError(
            exception,
            "Startup seeder {Seeder} failed after {ElapsedMilliseconds} ms.",
            seederName,
            stopwatch.ElapsedMilliseconds);
        throw;
    }
}
