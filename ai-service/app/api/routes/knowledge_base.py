
from __future__ import annotations

import logging
import threading
from datetime import date

from pydantic import BaseModel, Field

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from app.nba.rag.ingestion import DocumentIngestionError
from app.nba.schemas.manifest import ReviewStatus, SourceManifest
from app.nba.rag.review import SourceReviewError, approve_manifest


router = APIRouter(
    prefix="/v1/knowledge-base",
    tags=["knowledge-base"],
)

logger = logging.getLogger(__name__)
_document_lock = threading.RLock()


@router.post("/documents")
async def upload_document(
    request: Request,
    file: UploadFile = File(...),
    manifest_json: str = Form(...),
):
    # Validate manifest without exposing submitted content in errors.
    try:
        manifest = SourceManifest.model_validate_json(manifest_json)
    except ValidationError:
        raise HTTPException(
            status_code=422,
            detail="Invalid document manifest.",
        ) from None

    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=400,
            detail="Only PDF files are accepted.",
        )

    rag_settings = request.app.state.rag_settings

    content = await file.read(rag_settings.maximum_document_bytes + 1)

    if not content or len(content) > rag_settings.maximum_document_bytes:
        raise HTTPException(
            status_code=400,
            detail="PDF is empty or exceeds the permitted file size.",
        )

    if not content.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=400,
            detail="The uploaded file is not a valid PDF.",
        )

    repository = request.app.state.document_repository
    pipeline = request.app.state.ingestion_pipeline
    embedding_provider = request.app.state.embedding_provider
    vector_store = request.app.state.vector_store

    def process_document():
        with _document_lock:
            if manifest.review_status not in {ReviewStatus.DRAFT, ReviewStatus.IN_REVIEW} or manifest.reviewer or manifest.approval_date:
                raise DocumentIngestionError("New uploads must be saved as draft or in review. Approve a saved version from the review queue.")
            prepared = pipeline.prepare(content, "application/pdf", manifest)
            # Check same ID/version before touching the index.
            for document in repository.list_documents():
                if document["document_id"] == prepared.manifest.document_id:
                    for version in document["versions"]:
                        if version["version"] == prepared.manifest.version:
                            if version.get("content_hash") != prepared.manifest.content_hash:
                                from app.nba.rag.ingestion import DocumentVersionConflict
                                raise DocumentVersionConflict("Document content changed without a version update.")
                            return pipeline.index_prepared(prepared, embedding_provider, vector_store)
            repository.save_source(content, "application/pdf", prepared.manifest)
            try:
                repository.save_manifest(prepared.manifest)
                return pipeline.index_prepared(prepared, embedding_provider, vector_store)
            except Exception:
                vector_store.remove_document(prepared.manifest.document_id, prepared.manifest.version)
                repository.discard_version(prepared.manifest)
                raise

    try:
        result = await run_in_threadpool(process_document)

        return {
            "message": "Document processed successfully.",
            "document_id": result.document_id,
            "document_version": result.document_version,
            "content_hash": result.content_hash,
            "chunk_count": result.chunk_count,
            "indexed_count": result.indexed_count,
            "duplicate": result.duplicate,
            "review_status": result.review_status.value,
        }

    except DocumentIngestionError as error:
        raise HTTPException(
            status_code=422,
            detail=str(error),
        ) from None

    except Exception as error:
        logger.error(
            "Knowledge-base upload failed; exception_type=%s",
            type(error).__name__,
        )
        raise HTTPException(
            status_code=500,
            detail="Document could not be processed.",
        ) from None



class DocumentApprovalRequest(BaseModel):
    reviewer: str = Field(min_length=1, max_length=200)
    reviewed_content_hash: str = Field(pattern=r"^[a-fA-F0-9]{64}$")


@router.post("/documents/{document_id}/{version}/approve")
async def approve_document(document_id: str, version: str, payload: DocumentApprovalRequest, request: Request):
    repository = request.app.state.document_repository
    pipeline = request.app.state.ingestion_pipeline
    embedding_provider = request.app.state.embedding_provider
    vector_store = request.app.state.vector_store

    def approve():
        with _document_lock:
            manifest = repository.load_manifest(document_id, version)
            if manifest.review_status == ReviewStatus.APPROVED:
                indexed = vector_store.document_chunk_counts().get((document_id, version), 0)
                if indexed:
                    return {"message": "This document version is already approved and indexed.", "document_id": document_id, "document_version": version, "reviewer": manifest.reviewer, "review_status": manifest.review_status.value, "chunk_count": indexed, "indexed_count": indexed}
            content = repository.load_source(manifest)
            reviewed_hash = payload.reviewed_content_hash.strip().lower()
            if reviewed_hash != (manifest.content_hash or "").lower():
                raise SourceReviewError("The document changed since it was reviewed. Refresh the document and review it again.")
            approved = approve_manifest(manifest, reviewer=payload.reviewer, approval_date=date.today(), reviewed_content_hash=reviewed_hash)
            prepared = pipeline.prepare(content, "application/pdf", approved)
            result = pipeline.index_prepared(prepared, embedding_provider, vector_store)
            try:
                repository.save_manifest(approved)
            except Exception:
                vector_store.remove_document(document_id, version)
                raise
            return {"message": "Document approved and added to the knowledge index.", "document_id": document_id, "document_version": version, "reviewer": approved.reviewer, "review_status": approved.review_status.value, "chunk_count": result.chunk_count, "indexed_count": result.indexed_count}

    try:
        return await run_in_threadpool(approve)
    except (DocumentIngestionError, SourceReviewError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    except Exception as error:
        logger.error("Knowledge-base approval failed; exception_type=%s", type(error).__name__)
        raise HTTPException(status_code=500, detail="Document could not be approved. No approval was recorded; please try again.") from None


@router.get("/documents")
async def list_documents(request: Request):
    repository = request.app.state.document_repository
    vector_store = request.app.state.vector_store
    def load():
        with _document_lock:
            documents = repository.list_documents()
            # Exact chunk totals are derived from the persisted index metadata when available.
            counts = vector_store.document_chunk_counts()
            for document in documents:
                for version in document["versions"]:
                    version["chunk_count"] = counts.get((document["document_id"], version["version"]), 0)
            return documents
    return await run_in_threadpool(load)


@router.delete("/documents/{document_id}")
async def delete_document(document_id: str, request: Request):
    repository = request.app.state.document_repository
    vector_store = request.app.state.vector_store
    def remove():
        with _document_lock:
            staged = repository.stage_delete(document_id)
            try:
                removed = vector_store.remove_document(document_id)
            except Exception:
                repository.restore_delete(staged)
                raise
            repository.commit_delete(staged)
            return {"message": "Document deleted.", "document_id": document_id, "removed_chunk_count": removed}
    try:
        return await run_in_threadpool(remove)
    except Exception:
        logger.exception("Knowledge-base deletion failed; exception details withheld from client")
        raise HTTPException(status_code=500, detail="Document could not be deleted safely.") from None
