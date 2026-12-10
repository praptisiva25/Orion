from __future__ import annotations

import asyncio

from app.core.request_size_limit import RequestBodyLimitMiddleware


def test_streaming_request_size_limit_rejects_chunked_oversize_body():
    messages = [
        {"type": "http.request", "body": b"123456", "more_body": True},
        {"type": "http.request", "body": b"789012", "more_body": False},
    ]
    sent: list[dict[str, object]] = []

    async def receive():
        return messages.pop(0)

    async def send(message):
        sent.append(message)

    async def app(scope, receive, send):
        while (await receive()).get("more_body"):
            pass
        await send({"type": "http.response.start", "status": 200, "headers": []})

    scope = {"type": "http", "method": "POST", "path": "/v1/tickets/summary", "headers": []}
    asyncio.run(RequestBodyLimitMiddleware(app, max_bytes=10)(scope, receive, send))
    assert sent[0]["status"] == 413


def test_streaming_request_size_limit_allows_body_at_limit():
    messages = [{"type": "http.request", "body": b"12345", "more_body": False}]
    sent: list[dict[str, object]] = []

    async def receive():
        return messages.pop(0)

    async def send(message):
        sent.append(message)

    async def app(scope, receive, send):
        await receive()
        await send({"type": "http.response.start", "status": 200, "headers": []})

    scope = {"type": "http", "method": "POST", "path": "/v1/sentiment/analyze", "headers": []}
    asyncio.run(RequestBodyLimitMiddleware(app, max_bytes=5)(scope, receive, send))
    assert sent[0]["status"] == 200
