from app.nba.rag.ingestion import LocalDocumentRepository


def test_commit_delete_removes_staged_directory(tmp_path):
    documents_path = tmp_path / "documents"
    manifests_path = tmp_path / "manifests"
    nested_file = documents_path / "doc-1" / "archive" / "source.bin"
    nested_file.parent.mkdir(parents=True)
    nested_file.write_bytes(b"synthetic document data")
    manifest = manifests_path / "doc-1__v1.json"
    manifest.parent.mkdir(parents=True)
    manifest.write_text("{}", encoding="utf-8")

    repository = LocalDocumentRepository(documents_path, manifests_path)
    staged = repository.stage_delete("doc-1")

    repository.commit_delete(staged)

    assert all(not temporary.exists() for temporary, _ in staged)
