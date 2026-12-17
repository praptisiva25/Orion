from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api.routes.tickets import router as tickets_router
from app.api.routes.sentiment import router as sentiment_router
from app.api.routes.nba import router as nba_router
from app.api.routes.knowledge_base import router as knowledge_base_router

from app.core.config import get_settings
from app.core.security import require_internal_service_key
from app.services.sentiment_analysis import SentimentAnalysisService

from app.nba.rag.config import NbaRagSettings
from app.nba.rag.embedding import BgeSmallEmbeddingProvider
from app.nba.rag.faiss_store import FaissVectorStore
from app.nba.rag.ingestion import (
    DocumentIngestionPipeline,
    LocalDocumentRepository,
)
from app.nba.rag.s3_storage import (
    S3DocumentRepository,
    S3FaissSnapshotStore,
)

for logger_name in ("uvicorn.access", "httpx", "httpcore"):
    logging.getLogger(logger_name).disabled = True


@asynccontextmanager
async def lifespan(application: FastAPI):
    settings = get_settings()

    application.state.generation_limiter = asyncio.Semaphore(
        settings.max_concurrent_generations
    )

    application.state.sentiment_service = SentimentAnalysisService(
        tokenizer_model_id=settings.sentiment_tokenizer_id,
        classifier_model_id=settings.sentiment_model_id,
    )

    # Initialise shared RAG components.
    rag_settings = NbaRagSettings.from_environment()
    application.state.rag_settings = rag_settings

    application.state.embedding_provider = BgeSmallEmbeddingProvider(
        settings=rag_settings
    )

    storage_provider = os.getenv(
        "ORION_STORAGE_PROVIDER", "local"
    ).strip().lower()

    if storage_provider not in {"local", "s3"}:
        raise RuntimeError(
            "ORION_STORAGE_PROVIDER must be either 'local' or 's3'."
        )

    snapshot_store = None

    if storage_provider == "s3":
        snapshot_store = S3FaissSnapshotStore.from_environment(
            rag_settings.faiss_index_path
        )

        # Restore the latest published FAISS generation before serving requests.
        snapshot_store.restore()

        application.state.document_repository = (
            S3DocumentRepository.from_environment()
        )
    else:
        application.state.document_repository = LocalDocumentRepository(
            documents_path=Path("storage/documents"),
            manifests_path=Path("storage/manifests"),
        )

    application.state.vector_store = FaissVectorStore(
        settings=rag_settings,
        model_id=rag_settings.embedding_model,
        model_version=rag_settings.embedding_revision,
        generation_publisher=(
            snapshot_store.publish if snapshot_store is not None else None
        ),
    )

    application.state.storage_provider = storage_provider

    application.state.ingestion_pipeline = DocumentIngestionPipeline(
        settings=rag_settings
    )

    yield


app = FastAPI(
    title="ORION BANK Ticket AI Service",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)

app.middleware("http")(require_internal_service_key)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    _: Request,
    __: RequestValidationError,
) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"detail": "Invalid ticket AI request."},
    )


app.include_router(tickets_router)
app.include_router(sentiment_router)
app.include_router(nba_router)
app.include_router(knowledge_base_router)