# S3 storage for Orion AI knowledge base

The AI service can keep knowledge-base source PDFs, manifests, and FAISS snapshots in the existing private Orion bucket. It uses the ECS task role through the AWS SDK default credential chain; do not put AWS access keys in environment variables or source control.

## Runtime configuration

Set these on the AI ECS task:

- `ORION_STORAGE_PROVIDER=s3`
- `ORION_S3_BUCKET=orion-bank-k-534798`
- `AWS_REGION=ap-south-1`
- `NBA_FAISS_INDEX_PATH=/tmp/orion-faiss`

The service writes source objects under `knowledge-base/documents/`, manifests under `knowledge-base/manifests/`, and immutable FAISS generation files under `knowledge-base/faiss-index/generations/`. The FAISS `CURRENT` object is updated only after both files in a generation have been uploaded. On startup the service restores the published generation to its local temporary directory.

## ECS task-role permissions

Attach this least-privilege policy to the **AI task role** (not the task execution role). The backend task role separately needs its existing KYC and ticket-message permissions.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "OrionKnowledgeBaseObjects",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::orion-bank-k-534798/knowledge-base/*"
    },
    {
      "Sid": "OrionKnowledgeBaseList",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::orion-bank-k-534798",
      "Condition": {
        "StringLike": {
          "s3:prefix": ["knowledge-base/*"]
        }
      }
    }
  ]
}
```

Keep S3 Block Public Access enabled and bucket versioning enabled. No public ACLs or public URLs are used.

## One-time migration before switching the AI task to S3

Run the migration script from the repository root on a machine with access to the existing `ai-service/storage` directory and an authorized AWS identity:

```powershell
python ai-service/scripts/migrate_storage_to_s3.py
```

It uploads the existing `storage/documents`, `storage/manifests`, and complete FAISS index (including the `CURRENT` pointer) to the corresponding S3 prefixes. Existing objects with different contents are not overwritten. Verify the migration output and S3 object inventory before deploying the AI task with `ORION_STORAGE_PROVIDER=s3`.

The migration script is safe to rerun. It does not delete local files. Keep the original local directory as a rollback copy until the S3-backed service has been verified.
