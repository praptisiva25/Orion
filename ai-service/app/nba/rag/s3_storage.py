from __future__ import annotations

import hashlib
import json
import os
import re
import uuid
from pathlib import Path
from typing import Any

import boto3
from botocore.exceptions import ClientError

from app.nba.rag.ingestion import DocumentIngestionError, DocumentVersionConflict
from app.nba.schemas.manifest import SourceManifest


_ID = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{1,119}$")
_VERSION = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
_GENERATION = re.compile(r"^[0-9a-f]{32}$")


def _validated(document_id: str, version: str | None = None) -> None:
    if not _ID.fullmatch(document_id) or (version is not None and not _VERSION.fullmatch(version)):
        raise DocumentIngestionError("Invalid document identifier or version.")


class S3DocumentRepository:
    """Private, versioned S3 source and manifest repository."""

    def __init__(self, client: Any, bucket: str, prefix: str = "knowledge-base") -> None:
        self._s3, self._bucket = client, bucket
        self._prefix = prefix.strip("/")

    @classmethod
    def from_environment(cls) -> "S3DocumentRepository":
        bucket = os.getenv("ORION_S3_BUCKET", "").strip()
        region = os.getenv("AWS_REGION", os.getenv("AWS_DEFAULT_REGION", "ap-south-1"))
        if not bucket:
            raise RuntimeError("ORION_S3_BUCKET is required when S3 storage is enabled.")
        return cls(boto3.client("s3", region_name=region), bucket)

    def _key(self, suffix: str) -> str:
        return f"{self._prefix}/{suffix}"

    def _source_key(self, manifest: SourceManifest) -> str:
        _validated(manifest.document_id, manifest.version)
        return self._key(f"documents/{manifest.document_id}/{manifest.version}.pdf")

    def _manifest_key(self, document_id: str, version: str) -> str:
        _validated(document_id, version)
        return self._key(f"manifests/{document_id}__{version}.json")

    def save_source(self, content: bytes, media_type: str, manifest: SourceManifest) -> str:
        if media_type.split(";", 1)[0].lower() != "application/pdf":
            raise DocumentIngestionError("Only PDF source files can be stored.")
        digest = hashlib.sha256(content).hexdigest()
        if manifest.content_hash and manifest.content_hash.lower() != digest:
            raise DocumentIngestionError("Document content hash does not match its manifest.")
        key = self._source_key(manifest)
        try:
            existing = self._s3.get_object(Bucket=self._bucket, Key=key)
        except ClientError as exc:
            if exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode") != 404 and exc.response.get("Error", {}).get("Code") not in {"NoSuchKey", "404"}:
                raise DocumentIngestionError("Source document could not be checked in S3.") from None
        else:
            try:
                old_hash = hashlib.sha256(existing["Body"].read()).hexdigest()
            finally:
                existing["Body"].close()
            if old_hash != digest:
                raise DocumentVersionConflict("Document changed without a version update.")
            return key
        self._s3.put_object(Bucket=self._bucket, Key=key, Body=content, ContentType="application/pdf", ServerSideEncryption="AES256")
        return key

    def save_manifest(self, manifest: SourceManifest) -> str:
        key = self._manifest_key(manifest.document_id, manifest.version)
        current = None
        try:
            response = self._s3.get_object(Bucket=self._bucket, Key=key)
            try:
                current = SourceManifest.model_validate_json(response["Body"].read())
            finally:
                response["Body"].close()
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") not in {"NoSuchKey", "404"}:
                raise DocumentIngestionError("Existing source metadata could not be checked in S3.") from None
        except Exception:
            raise DocumentIngestionError("Existing source metadata could not be checked in S3.") from None
        if current and current.content_hash and manifest.content_hash and current.content_hash != manifest.content_hash:
            raise DocumentVersionConflict("Document content changed without a version update.")
        body = json.dumps(manifest.model_dump(mode="json"), ensure_ascii=False, separators=(",", ":")).encode()
        self._s3.put_object(Bucket=self._bucket, Key=key, Body=body, ContentType="application/json", ServerSideEncryption="AES256")
        return key

    def load_manifest(self, document_id: str, version: str) -> SourceManifest:
        key = self._manifest_key(document_id, version)
        try:
            response = self._s3.get_object(Bucket=self._bucket, Key=key)
            raw = response["Body"].read()
            response["Body"].close()
            manifest = SourceManifest.model_validate_json(raw)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"NoSuchKey", "404"}:
                raise DocumentIngestionError("Document version was not found.") from None
            raise DocumentIngestionError("Saved document metadata could not be read.") from None
        except Exception:
            raise DocumentIngestionError("Saved document metadata could not be read.") from None
        if manifest.document_id != document_id or manifest.version != version:
            raise DocumentIngestionError("Saved document metadata does not match the requested version.")
        return manifest

    def load_source(self, manifest: SourceManifest) -> bytes:
        try:
            response = self._s3.get_object(Bucket=self._bucket, Key=self._source_key(manifest))
            content = response["Body"].read()
            response["Body"].close()
        except ClientError:
            raise DocumentIngestionError("The source PDF for this version was not found.") from None
        if not manifest.content_hash or hashlib.sha256(content).hexdigest().lower() != manifest.content_hash.lower():
            raise DocumentIngestionError("The saved PDF no longer matches its recorded content hash.")
        return content

    def existing_content_hashes(self) -> set[str]:
        hashes: set[str] = set()
        paginator = self._s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self._bucket, Prefix=self._key("manifests/")):
            for item in page.get("Contents", []):
                try:
                    response = self._s3.get_object(Bucket=self._bucket, Key=item["Key"])
                    manifest = SourceManifest.model_validate_json(response["Body"].read())
                    response["Body"].close()
                    if manifest.content_hash:
                        hashes.add(manifest.content_hash.lower())
                except Exception:
                    continue
        return hashes

    def list_documents(self) -> list[dict[str, object]]:
        documents: dict[str, list[dict[str, object]]] = {}
        paginator = self._s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self._bucket, Prefix=self._key("manifests/")):
            for item in page.get("Contents", []):
                try:
                    response = self._s3.get_object(Bucket=self._bucket, Key=item["Key"])
                    manifest = SourceManifest.model_validate_json(response["Body"].read())
                    response["Body"].close()
                    documents.setdefault(manifest.document_id, []).append(manifest.model_dump(mode="json"))
                except Exception:
                    continue
        return [{"document_id": key, "versions": sorted(versions, key=lambda item: str(item["version"]))}
                for key, versions in sorted(documents.items())]

    def discard_version(self, manifest: SourceManifest) -> None:
        self._s3.delete_object(Bucket=self._bucket, Key=self._manifest_key(manifest.document_id, manifest.version))
        self._s3.delete_object(Bucket=self._bucket, Key=self._source_key(manifest))

    def stage_delete(self, document_id: str) -> list[tuple[str, str]]:
        _validated(document_id)
        token = uuid.uuid4().hex
        prefixes = [self._key(f"documents/{document_id}/"), self._key("manifests/")]
        originals: list[str] = []
        for prefix in prefixes:
            paginator = self._s3.get_paginator("list_objects_v2")
            for page in paginator.paginate(Bucket=self._bucket, Prefix=prefix):
                for item in page.get("Contents", []):
                    key = item["Key"]
                    if prefix.endswith("manifests/") and not key.rsplit("/", 1)[-1].startswith(document_id + "__"):
                        continue
                    originals.append(key)
        staged: list[tuple[str, str]] = []
        try:
            for key in originals:
                relative = key[len(self._prefix) + 1:]
                target = self._key(f".deleting/{token}/{relative}")
                self._s3.copy_object(Bucket=self._bucket, Key=target, CopySource={"Bucket": self._bucket, "Key": key}, ServerSideEncryption="AES256")
                staged.append((target, key))
            for _, original in staged:
                self._s3.delete_object(Bucket=self._bucket, Key=original)
            return staged
        except Exception:
            self.restore_delete(staged)
            raise DocumentIngestionError("Document files could not be staged for deletion.") from None

    def restore_delete(self, staged: list[tuple[str, str]]) -> None:
        for temporary, original in reversed(staged):
            self._s3.copy_object(Bucket=self._bucket, Key=original, CopySource={"Bucket": self._bucket, "Key": temporary}, ServerSideEncryption="AES256")
            self._s3.delete_object(Bucket=self._bucket, Key=temporary)

    def commit_delete(self, staged: list[tuple[str, str]]) -> None:
        for temporary, _ in staged:
            self._s3.delete_object(Bucket=self._bucket, Key=temporary)


class S3FaissSnapshotStore:
    """Publishes complete FAISS generations to S3 before the local CURRENT pointer."""

    def __init__(self, client: Any, bucket: str, index_path: Path, prefix: str = "knowledge-base/faiss-index") -> None:
        self._s3, self._bucket, self._root, self._prefix = client, bucket, index_path, prefix.strip("/")

    @classmethod
    def from_environment(cls, index_path: Path) -> "S3FaissSnapshotStore":
        bucket = os.getenv("ORION_S3_BUCKET", "").strip()
        region = os.getenv("AWS_REGION", os.getenv("AWS_DEFAULT_REGION", "ap-south-1"))
        if not bucket:
            raise RuntimeError("ORION_S3_BUCKET is required when S3 storage is enabled.")
        return cls(boto3.client("s3", region_name=region), bucket, index_path)

    def restore(self) -> None:
        try:
            response = self._s3.get_object(Bucket=self._bucket, Key=f"{self._prefix}/CURRENT")
            generation = response["Body"].read().decode("ascii").strip()
            response["Body"].close()
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"NoSuchKey", "404"}:
                return
            raise RuntimeError("FAISS snapshot pointer could not be read from S3.") from None
        if not _GENERATION.fullmatch(generation):
            raise RuntimeError("FAISS snapshot pointer in S3 is invalid.")
        directory = self._root / "generations" / generation
        directory.mkdir(parents=True, exist_ok=True)
        for filename in ("index.faiss", "metadata.json"):
            key = f"{self._prefix}/generations/{generation}/{filename}"
            response = self._s3.get_object(Bucket=self._bucket, Key=key)
            target = directory / filename
            temporary = target.with_suffix(target.suffix + ".tmp")
            with temporary.open("wb") as handle:
                handle.write(response["Body"].read())
            response["Body"].close()
            os.replace(temporary, target)
        pointer_tmp = self._root / "CURRENT.restore.tmp"
        self._root.mkdir(parents=True, exist_ok=True)
        pointer_tmp.write_text(generation, encoding="ascii")
        os.replace(pointer_tmp, self._root / "CURRENT")

    def publish(self, generation_dir: Path, generation: str) -> None:
        if not _GENERATION.fullmatch(generation):
            raise RuntimeError("FAISS generation identifier is invalid.")
        for filename in ("index.faiss", "metadata.json"):
            self._s3.upload_file(
                str(generation_dir / filename), self._bucket,
                f"{self._prefix}/generations/{generation}/{filename}",
                ExtraArgs={"ServerSideEncryption": "AES256"},
            )
        self._s3.put_object(
            Bucket=self._bucket, Key=f"{self._prefix}/CURRENT",
            Body=generation.encode("ascii"), ServerSideEncryption="AES256",
        )
