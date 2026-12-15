# Backend deployment guide (EC2)

This guide covers the ASP.NET Core API in `BankingAPI`. Keep secrets out of source control and inject them through the EC2 runtime environment or AWS Secrets Manager / Systems Manager Parameter Store.

## 1. Required production configuration

Set these configuration values for the API process/container. ASP.NET Core maps double underscores in environment variable names to configuration section separators.

| Environment variable | Purpose |
| --- | --- |
| `ASPNETCORE_ENVIRONMENT` | Set to `Production`. |
| `ASPNETCORE_HTTP_PORTS` | Set to `8080` for the included Dockerfile. |
| `ConnectionStrings__DefaultConnection` | PostgreSQL connection string. |
| `Jwt__Key` | A newly generated, high-entropy signing key (at least 32 random bytes). |
| `Jwt__Issuer` | Expected JWT issuer. |
| `Jwt__Audience` | Expected JWT audience. |
| `Cors__AllowedOrigins__0` | Exact HTTPS origin of the deployed frontend. Add further indexed entries if required. Do not use wildcards. |
| `KycStorage__Provider` | Set to `S3` in production. |
| `KycStorage__BucketName` | Private S3 bucket used for KYC documents and ticket attachments. |
| `KycStorage__Region` | AWS region containing the bucket, e.g. `ap-south-1`. |
| `AdminSeed__Email` | Email used by the startup admin seeder. |
| `AdminSeed__Password` | Strong initial admin password meeting the configured Identity password policy. |
| `AiService__BaseUrl` | HTTPS URL (or private network URL) of the AI service. |
| `INTERNAL_SERVICE_KEY` | Shared secret used for backend-to-AI-service authentication. |

Do not copy real values into this file, appsettings files, Docker build arguments, or GitHub commits.

## 2. Rotate previously committed credentials

A backend-to-AI-service key was previously committed in development/example configuration files. Removing it from the current branch does not remove it from Git history.

Before deployment:
1. Generate a new random service key.
2. Configure the new value on both the BankingAPI and the AI service.
3. Verify the AI service rejects the old key.
4. Store the new value in AWS Secrets Manager or Parameter Store and inject it at runtime.

Also review GitHub history and rotate any other credentials that may have been committed in the past. Never reuse a credential that appeared in repository history.

## 3. EC2 and S3 permissions

- Attach an IAM instance profile to EC2; do not store AWS access keys in appsettings or environment files.
- Grant only the required S3 object actions (`s3:PutObject`, `s3:GetObject`, and `s3:DeleteObject`) on the required bucket/object prefixes.
- Keep S3 Block Public Access enabled. The application stores private objects and streams them through authorized API endpoints.
- The application requests S3 server-side encryption with SSE-S3 (AES256).
- Restrict inbound security-group access. Expose HTTPS through the chosen reverse proxy/load balancer; do not expose PostgreSQL or the container's internal port publicly.

## 4. Database migrations

The API does not automatically apply EF Core migrations at startup. Apply reviewed migrations as a separate deployment step using a trusted deployment environment and the production connection string:

```powershell
dotnet ef database update
```

Run this from the `backend/BankingAPI` project directory after configuring `ConnectionStrings__DefaultConnection` securely. Confirm the migration completed before starting the new API version. Do not delete or recreate the production database.

## 5. Build and run the container

Build from the API project directory:

```bash
docker build -t orion-banking-api:latest .
```

Run the container with the production environment variables supplied securely by the deployment platform:

```bash
docker run -d --name orion-banking-api \
  --restart unless-stopped \
  -p 8080:8080 \
  --env-file /secure/path/orion-api.env \
  orion-banking-api:latest
```

If using an environment file for a small evaluation deployment, restrict its filesystem permissions to the deployment user (for example, `chmod 600`). Prefer Secrets Manager / Parameter Store for production secrets.

The Dockerfile runs the API as a non-root user and listens on port 8080. The host/reverse proxy must provide HTTPS. If TLS terminates at Nginx or an AWS load balancer, configure trusted forwarded headers in the ASP.NET Core application before relying on `UseHttpsRedirection`; do not blindly trust forwarded headers from arbitrary clients.

## 6. Deployment smoke checks

- `GET /health` returns the API liveness status.
- Verify the API can connect to PostgreSQL using a real authenticated application workflow.
- Verify customer KYC upload/download and ticket attachment upload/download using the S3-backed storage provider.
- Verify admin and officer authentication and role-protected endpoints.
- Verify AI-service calls work with the newly rotated shared key.
- Inspect container logs for startup seeder failures and configuration errors.

The `/db-test` diagnostic endpoint is available only in Development; it is intentionally not exposed in Production.

## 7. Operational notes

- Startup seeders run every time the API starts. The admin seeder requires `AdminSeed__Email` and `AdminSeed__Password`; the database seeder inserts default banking products only when the product table is empty and backfills missing customer profiles.
- The current `/health` endpoint is a liveness check, not a database-readiness check.
- ASP.NET Core Data Protection keys use the default key store unless explicitly configured. For multi-instance deployments or durable protected-token workflows across container replacement, configure a persistent, access-controlled key store.
- Keep backups and a tested restore procedure for PostgreSQL and private S3 objects.
