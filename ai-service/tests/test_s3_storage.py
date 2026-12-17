
import hashlib

import boto3
import pytest
from moto import mock_aws

from app.nba.rag.s3_storage import (
    S3DocumentRepository,
    S3FaissSnapshotStore,
)
from app.nba.rag.ingestion import DocumentVersionConflict
from app.nba.schemas.manifest import (
    ReviewStatus,
    SourceManifest,
)
from app.nba.schemas.rulebook import SourceType


BUCKET = "orion-test-bucket"
REGION = "ap-south-1"


@pytest.fixture
def s3_client():
    with mock_aws():
        client = boto3.client("s3", region_name=REGION)
        client.create_bucket(
            Bucket=BUCKET,
            CreateBucketConfiguration={
                "LocationConstraint": REGION
            },
        )
        yield client


@pytest.fixture
def manifest():
    content = b"test PDF content"

    return SourceManifest(
        document_id="test-document",
        title="Test document",
        issuing_organization="Test organization",
        canonical_url=None,
        applicability="Testing",
        jurisdiction="India",
        language="en",
        source_type=SourceType.ILLUSTRATIVE_INTERNAL,
        publication_date=None,
        effective_date=None,
        expiry_date=None,
        version="1.0",
        content_hash=hashlib.sha256(content).hexdigest(),
        review_status=ReviewStatus.DRAFT,
        reviewer=None,
        approval_date=None,
    )


def test_s3_document_repository_save_and_load(
    s3_client, manifest
):
    repository = S3DocumentRepository(s3_client, BUCKET)
    content = b"test PDF content"

    repository.save_source(
        content, "application/pdf", manifest
    )
    repository.save_manifest(manifest)

    loaded_manifest = repository.load_manifest(
        manifest.document_id, manifest.version
    )

    assert loaded_manifest.document_id == manifest.document_id
    assert repository.load_source(loaded_manifest) == content
    assert (
        manifest.content_hash
        in repository.existing_content_hashes()
    )


def test_s3_document_repository_rejects_changed_version(
    s3_client, manifest
):
    repository = S3DocumentRepository(s3_client, BUCKET)

    original_content = b"test PDF content"
    changed_content = b"different PDF content"

    repository.save_source(
        original_content, "application/pdf", manifest
    )

    changed_manifest = manifest.model_copy(
        update={
            "content_hash": hashlib.sha256(
                changed_content
            ).hexdigest()
        }
    )

    with pytest.raises(DocumentVersionConflict):
        repository.save_source(
            changed_content,
            "application/pdf",
            changed_manifest,
        )


def test_s3_document_repository_delete_and_restore(
    s3_client, manifest
):
    repository = S3DocumentRepository(s3_client, BUCKET)

    repository.save_source(
        b"test PDF content", "application/pdf", manifest
    )
    repository.save_manifest(manifest)

    staged = repository.stage_delete(manifest.document_id)

    with pytest.raises(Exception):
        repository.load_manifest(
            manifest.document_id, manifest.version
        )

    repository.restore_delete(staged)

    assert repository.load_manifest(
        manifest.document_id, manifest.version
    ).document_id == manifest.document_id


def test_s3_document_repository_commit_delete(
    s3_client, manifest
):
    repository = S3DocumentRepository(s3_client, BUCKET)

    repository.save_source(
        b"test PDF content", "application/pdf", manifest
    )
    repository.save_manifest(manifest)

    staged = repository.stage_delete(manifest.document_id)
    repository.commit_delete(staged)

    assert repository.list_documents() == []


def test_faiss_snapshot_publish_and_restore(
    s3_client, tmp_path
):
    generation = "a" * 32

    generation_dir = tmp_path / "generation"
    generation_dir.mkdir()

    (generation_dir / "index.faiss").write_bytes(
        b"fake faiss index"
    )
    (generation_dir / "metadata.json").write_text(
        '{"records":[]}', encoding="utf-8"
    )

    publisher = S3FaissSnapshotStore(
        s3_client,
        BUCKET,
        tmp_path / "source-index",
    )

    publisher.publish(generation_dir, generation)

    restore_path = tmp_path / "restored-index"

    restore_store = S3FaissSnapshotStore(
        s3_client,
        BUCKET,
        restore_path,
    )

    restore_store.restore()

    restored_generation = (
        restore_path / "CURRENT"
    ).read_text(encoding="ascii")

    assert restored_generation == generation

    assert (
        restore_path
        / "generations"
        / generation
        / "index.faiss"
    ).read_bytes() == b"fake faiss index"

    assert (
        restore_path
        / "generations"
        / generation
        / "metadata.json"
    ).read_text(encoding="utf-8") == '{"records":[]}'
