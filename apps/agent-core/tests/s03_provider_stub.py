# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""Agent-core ASGI process for the PID-00048 cross-service smoke test."""

import socket

import httpx
import uvicorn

from agent_core.gateway import provider, routes
from agent_core.main import app

_resolve_provider_address = provider.public_address


async def fixture_address(host: str, port: int) -> str:
    if host == "provider.example":
        return "93.184.215.14"
    return await _resolve_provider_address(host, port)


def provider_reply(request: httpx.Request) -> httpx.Response:
    token = request.headers["authorization"]
    if token == "Bearer s03-smoke-timeout-key":
        raise httpx.ReadTimeout("Smoke fixture", request=request)
    if token != "Bearer s03-smoke-valid-key":
        return httpx.Response(401)
    return httpx.Response(200, json={"data": [{"id": "s03-test-model"}]})


class SmokeTransport(httpx.AsyncHTTPTransport):
    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        if request.extensions.get("sni_hostname") == "provider.example":
            return provider_reply(request)
        return await super().handle_async_request(request)


if __name__ == "__main__":
    provider.public_address = fixture_address
    app.dependency_overrides[routes.provider_transport] = lambda: SmokeTransport(trust_env=False)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen()
        print(f"AGENT_CORE_SMOKE_PORT={sock.getsockname()[1]}", flush=True)
        uvicorn.Server(uvicorn.Config(app, access_log=False)).run(sockets=[sock])
