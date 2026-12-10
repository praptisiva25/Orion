from __future__ import annotations

import asyncio
from types import SimpleNamespace

from starlette.requests import Request
from starlette.responses import PlainTextResponse

from app.core import security


def _request(headers: list[tuple[bytes, bytes]]) -> Request:
    return Request({"type": "http", "method": "POST", "path": "/v1/tickets/summary", "headers": headers,
                   "query_string": b"", "server": ("test", 80), "client": ("127.0.0.1", 1), "scheme": "http"})


def test_internal_key_is_checked_without_echoing_credentials(monkeypatch):
    monkeypatch.setattr(security, "get_settings", lambda: SimpleNamespace(internal_service_key="a" * 40))
    called = False

    async def endpoint(request):
        nonlocal called
        called = True
        return PlainTextResponse("ok")

    denied = asyncio.run(security.require_internal_service_key(_request([(b"authorization", b"Bearer wrong")]), endpoint))
    assert denied.status_code == 401
    assert "wrong" not in denied.body.decode()
    assert not called

    allowed = asyncio.run(security.require_internal_service_key(_request([(b"authorization", ("Bearer " + "a" * 40).encode())]), endpoint))
    assert allowed.status_code == 200
    assert called


def test_declared_oversize_body_is_rejected(monkeypatch):
    monkeypatch.setattr(security, "get_settings", lambda: SimpleNamespace(internal_service_key="a" * 40))
    request = _request([(b"authorization", ("Bearer " + "a" * 40).encode()), (b"content-length", b"1048577")])
    called = False

    async def endpoint(_request):
        nonlocal called
        called = True
        return PlainTextResponse("ok")

    response = asyncio.run(security.require_internal_service_key(request, endpoint))
    assert response.status_code == 413
    assert not called
