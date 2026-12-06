# ORION BANK: first AWS deployment

This is a deployment plan only. No AWS resources have been created and nothing has been deployed.

## Target layout

- **Region:** `ap-south-1` (Mumbai).
- **Frontend:** deploy the existing Next.js app independently on Vercel for the simplest initial path, or another managed Next.js host. Set `NEXT_PUBLIC_API_URL` to the public HTTPS API origin. The frontend already reads this variable and has no production localhost fallback.
- **API:** build `backend/BankingAPI/Dockerfile`, push the image to Amazon ECR, and run it as an ECS Fargate service behind an Application Load Balancer (ALB) with HTTPS. The container listens on `8080`; configure ALB target health checks to `GET /health`.
- **KYC:** private S3 bucket in Mumbai, all Block Public Access controls enabled, bucket-owner-enforced ownership, and default encryption enabled. The API streams files; it does not return S3 URLs.
- **Secrets:** AWS Secrets Manager values injected into the ECS task as environment variables.
- **Logs:** send container stdout/stderr to CloudWatch Logs with a retention period.
- **Database:** keep Neon PostgreSQL initially. Permit connectivity from the service's outbound path and require TLS in the Neon connection string.
- **AI service:** keep disabled/unconfigured for the first launch unless the ticket AI features are explicitly needed. If enabled, deploy its existing container separately as a private service, set its required secrets, and use its private service URL. Its current FastAPI app has no health route; add/agree on an authenticated or otherwise safe readiness check before configuring automated ECS health checks for it. Do not expose it publicly.

The API needs a reachable Neon database and seed administrator configuration at startup. It runs role/admin/data seeders, but does not run EF migrations automatically. Plan the first launch around an already migrated database.

When separately deploying the AI service, its existing container listens on `8001`. Configure `INTERNAL_SERVICE_KEY` and `GROQ_API_KEY` as distinct Secrets Manager values; set `GROQ_MODEL` to a model enabled for the account. The internal key must be at least 32 characters and must match the .NET task's key. `GROQ_TIMEOUT_SECONDS` and `MAX_CONCURRENT_GENERATIONS` are optional (defaults `30` and `8`). `SENTIMENT_TOKENIZER_ID` and `SENTIMENT_MODEL_ID` have documented defaults in `ai-service/.env.example`; the model/tokenizer are loaded lazily and require model download access/cache. The current image does not package a preloaded model or the local NBA FAISS index. Validate model access, disk/cache sizing, network egress, and inference latency before enabling this service in production.

## Backend image and required configuration

Build from the repository root (the Dockerfile's context is the API project):

```powershell
docker build -t orion-bank-api:local -f backend/BankingAPI/Dockerfile backend/BankingAPI
```

Set the following ECS task environment variables. The `__` separators map to .NET configuration sections. Put secret values in Secrets Manager and reference them from the task definition; do not put secret values in the image, source, or frontend variables.

| Variable | Requirement |
| --- | --- |
| `ASPNETCORE_ENVIRONMENT` | `Production` |
| `ASPNETCORE_HTTP_PORTS` | `8080` (the image default) |
| `ConnectionStrings__DefaultConnection` | Required Neon PostgreSQL connection string, with TLS enabled |
| `Jwt__Key` | Required high-entropy signing secret; store in Secrets Manager |
| `Jwt__Issuer` | Required issuer identifier |
| `Jwt__Audience` | Required audience identifier |
| `Cors__AllowedOrigins__0` | Required exact HTTPS frontend origin, e.g. the deployed frontend origin; add `__1`, etc. for additional origins |
| `KycStorage__Provider` | `S3` |
| `KycStorage__BucketName` | Required name of the private KYC bucket |
| `KycStorage__Region` | `ap-south-1` |
| `AiService__BaseUrl` | Required private service URL only when enabling AI calls; do not leave the loopback development default in a deployed task |
| `AiService__TimeoutSeconds` | Optional, defaults to 75 |
| `INTERNAL_SERVICE_KEY` | Required by the AI service and .NET callers when AI is enabled; same strong secret in both tasks, Secrets Manager only |
| `AdminSeed__Email` | Required startup seed administrator email; Secrets Manager or controlled task configuration |
| `AdminSeed__Password` | Required startup seed administrator password; Secrets Manager only |
| `AllowedHosts` | Set to the API's expected public host name rather than `*` |

`/health` returns only `{ "status": "healthy" }` and does not report database or dependency state. It is suitable for process/HTTP health checks, not a dependency-readiness signal. The API's current startup seeders do require the database and admin seed values before the host begins serving requests.

For the frontend host, set only `NEXT_PUBLIC_API_URL=https://<api-host>` as a public build/runtime variable. It is intentionally public. Never put JWT keys, database strings, AWS credentials, or the internal AI key in `NEXT_PUBLIC_*` variables.

### Controlled database migration

Back up and review the target database before migration. Run migrations from a controlled deployment job or administrator workstation with the production connection string supplied securely as `ConnectionStrings__DefaultConnection`:

```powershell
dotnet ef database update --project backend/BankingAPI/BankingAPI.csproj --startup-project backend/BankingAPI/BankingAPI.csproj
```

The app does not call `Migrate()` at startup. Confirm the migration list and target connection before running this command; do not run it as part of ordinary ECS task replacement.

## IAM and S3 controls

Use the **ECS task role** for permissions the running API needs. Attach only these object actions, scoped to the one bucket and prefix:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::<kyc-bucket>/kyc/*"
    }
  ]
}
```

The **task execution role** is used by ECS/Fargate to pull ECR images, write configured logs, and retrieve task-definition secrets from Secrets Manager. It is not the identity used by application code for S3. The API's AWS SDK client uses the default credential chain, which obtains task-role credentials in ECS; there are no static AWS access keys in this configuration.

Create the bucket with Block Public Access fully enabled, no public ACLs, bucket-owner-enforced object ownership, encryption at rest, and a lifecycle/retention policy approved for KYC data. Consider bucket versioning and deletion protection according to the bank's retention policy. Ensure the task role cannot list the whole bucket unless a separately justified operation needs it.

## Initial resource and cost checklist

- ECR repository and image lifecycle/scan policy.
- ECS cluster, Fargate service, task definition, task role, and execution role.
- ALB, HTTPS listener/certificate, target group, and security groups.
- CloudWatch log group and retention policy.
- Private S3 bucket and its security/retention settings.
- Secrets Manager secrets and rotation/ownership process.
- Neon connection allowlisting/network egress and database backup plan.
- Frontend hosting project/domain and HTTPS.

Budget for Fargate vCPU/memory and running time, ALB hourly and capacity charges, optional NAT gateway hourly/data charges, CloudWatch ingestion/retention, Secrets Manager secret charges, S3 storage and request volume, and internet/data transfer. NAT gateways and always-on load balancers can dominate a small service's baseline bill. Validate current Mumbai-region pricing and expected traffic before selecting task size or network topology; this document is not a price quote.

## Security history finding and cleanup

The current index tracked three files under `backend/BankingAPI/PrivateUploads/Kyc`; they have been removed from the Git index in this work while their local files are preserved. The history also contains those private KYC document binaries and an earlier `ai-service/bankenv` virtual environment. Git ignore rules cannot remove past commits.

A non-disclosing scan of historical blobs (excluding KYC binary contents) found no AWS access-key, private-key, or JWT-like token patterns. One database-URL pattern matched a historical vendored Pydantic source file under `bankenv`; this appears to be a source-code URL syntax/example, not a connection credential. Treat the historical KYC files as potentially exposed personal data until the data owner verifies their contents: restrict repository access, preserve an incident record, have security/privacy/legal assess scope and notification duties, and coordinate a history-removal plan if required. Do not rewrite shared history or rotate credentials without the owners' coordinated incident-response decision. Check clones, forks, caches, and any package/artifact mirrors as appropriate.
