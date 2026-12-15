# KYC object storage configuration

Development defaults to `Local` and stores files under `PrivateUploads/Kyc`. To use S3 locally, set `KycStorage:Provider=S3`, `KycStorage:BucketName`, and `KycStorage:Region=ap-south-1` using .NET user secrets or environment variables. The AWS SDK uses its default credential chain, including AWS IAM Identity Center and AWS CLI profiles; no credentials belong in this repository.

Production should set `KycStorage__Provider=S3`, `KycStorage__BucketName`, and `KycStorage__Region=ap-south-1`. The ECS task role needs only `s3:PutObject`, `s3:GetObject`, and `s3:DeleteObject` on both `arn:aws:s3:::<bucket>/kyc/*` and `arn:aws:s3:::<bucket>/ticket-messages/*`. Configure the bucket with all Block Public Access settings enabled, Object Ownership set to bucket-owner-enforced, and default server-side encryption enabled. The application also requests SSE-S3 on every upload. Do not grant public access or configure public ACLs.

Existing `FilePath` values remain in the database and are read from the private local directory. The new nullable `StorageProvider` and `StorageKey` fields do not cause existing files to be copied or deleted. A migration to S3 for those legacy documents requires an explicit operational plan.
