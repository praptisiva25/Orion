from __future__ import annotations

import hashlib
import os
from pathlib import Path

import boto3
from botocore.exceptions import ClientError


ROOT = Path(__file__).resolve().parents[1] / "storage"
BUCKET = os.getenv("ORION_S3_BUCKET", "orion-bank-k-534798")
REGION = os.getenv("AWS_REGION", os.getenv("AWS_DEFAULT_REGION", "ap-south-1"))


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> None:
    if not ROOT.is_dir():
        raise SystemExit(f"Storage directory not found: {ROOT}")
    s3 = boto3.client("s3", region_name=REGION)
    mappings = [
        (ROOT / "documents", "knowledge-base/documents/"),
        (ROOT / "manifests", "knowledge-base/manifests/"),
        (ROOT / "faiss_index" / "generations", "knowledge-base/faiss-index/generations/"),
    ]
    uploaded = 0
    for local_root, prefix in mappings:
        if not local_root.is_dir():
            continue
        for path in sorted(p for p in local_root.rglob("*") if p.is_file()):
            relative = path.relative_to(local_root).as_posix()
            key = prefix + relative
            content = path.read_bytes()
            try:
                current = s3.get_object(Bucket=BUCKET, Key=key)
                try:
                    existing = current["Body"].read()
                finally:
                    current["Body"].close()
                if digest(existing) != digest(content):
                    raise SystemExit(f"Refusing to overwrite different S3 content: s3://{BUCKET}/{key}")
                print(f"Already present: {key}")
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") not in {"NoSuchKey", "404"}:
                    raise
                s3.put_object(
                    Bucket=BUCKET,
                    Key=key,
                    Body=content,
                    ServerSideEncryption="AES256",
                )
                uploaded += 1
                print(f"Uploaded: {key}")
    pointer = ROOT / "faiss_index" / "CURRENT"
    if pointer.is_file():
        key = "knowledge-base/faiss-index/CURRENT"
        content = pointer.read_bytes()
        try:
            current = s3.get_object(Bucket=BUCKET, Key=key)
            try:
                existing = current["Body"].read()
            finally:
                current["Body"].close()
            if existing != content:
                raise SystemExit(f"Refusing to overwrite different S3 index pointer: {key}")
            print(f"Already present: {key}")
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") not in {"NoSuchKey", "404"}:
                raise
            s3.put_object(Bucket=BUCKET, Key=key, Body=content, ServerSideEncryption="AES256")
            uploaded += 1
            print(f"Uploaded: {key}")
    print(f"Migration complete. New objects uploaded: {uploaded}. Local files were not changed.")


if __name__ == "__main__":
    main()
