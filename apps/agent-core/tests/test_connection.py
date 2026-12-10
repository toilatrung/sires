# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""The internal API boundary with real tokens and stub Identity/provider transports."""

from __future__ import annotations

import asyncio
import base64
import socket
from collections.abc import AsyncIterator, Callable
from datetime import datetime
from pathlib import Path
from uuid import UUID

import httpx
import pytest
import yaml
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from agent_core.gateway import provider, routes
from agent_core.main import app
from sires_common.schemas import ActorRef, ServiceName
from sires_common.service_auth import (
    LocalKeySigner,
    PublicKeySet,
    ServiceAuth,
    ServiceTokenIssuer,
    TokenVerifier,
    bearer_headers,
)
from sires_common.testing import make_service_keys

pytestmark = pytest.mark.anyio
_ACCOUNT = UUID("0193a000-0000-7000-8000-00000000000a")
_CONNECTION = UUID("0193a000-0000-7000-8000-00000000000b")
_KEY = "test-credential-never-logged"
_KEK = b"K" * 32
_AGENT_KEY = ec.generate_private_key(ec.SECP256R1())
_SIGNERS, _ = make_service_keys("identity", "gateway", "orchestration", "research")
_SIGNERS["agent-core"] = LocalKeySigner("agent-core", _AGENT_KEY)
_KEYS = PublicKeySet({name: signer.public_key() for name, signer in _SIGNERS.items()})
_CONTRACTS = Path(__file__).resolve().parents[3] / "docs" / "api-design"


def _b64(value: bytes) -> str:
    return base64.b64encode(value).decode("ascii")


def _envelope(name: str = "openai", base_url: str = "https://provider.example/v1") -> dict[str, str]:
    aad = f"{_ACCOUNT}|{_CONNECTION}"
    dek = b"D" * 32
    nonce = b"N" * 12
    wrap_nonce = b"W" * 12
    return {
        "connectionId": str(_CONNECTION),
        "provider": name,
        "baseUrl": base_url,
        "kekKeyId": "local-test",
        "aad": aad,
        "nonce": _b64(nonce),
        "ciphertext": _b64(AESGCM(dek).encrypt(nonce, _KEY.encode(), aad.encode())),
        "wrappedDek": _b64(wrap_nonce + AESGCM(_KEK).encrypt(wrap_nonce, dek, None)),
    }


async def _headers(service: ServiceName = "identity", *, scoped: bool = True) -> dict[str, str]:
    issuer = ServiceTokenIssuer(service, _SIGNERS[service])
    return bearer_headers(
        await issuer.issue(
            "agent-core",
            actor=ActorRef(type="system", component="tests"),
            account_id=_ACCOUNT if scoped else None,
        )
    )


@pytest.fixture
async def client(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[httpx.AsyncClient]:
    pem = _AGENT_KEY.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    monkeypatch.setenv("SERVICE_TOKEN_SIGNING_KEY_PEM", pem.decode())
    monkeypatch.delenv("SERVICE_TOKEN_SIGNING_KMS_KEY_ID", raising=False)
    monkeypatch.setenv("IDENTITY_LOCAL_KEK_ID", "local-test")
    monkeypatch.setenv("IDENTITY_LOCAL_KEK", _b64(_KEK))

    async def _address(host: str, port: int) -> str:
        assert host == "provider.example"
        assert port == 443
        return "93.184.215.14"

    monkeypatch.setattr(provider, "public_address", _address)
    monkeypatch.setitem(
        app.dependency_overrides, routes.internal_auth, lambda: ServiceAuth(TokenVerifier("agent-core", _KEYS))
    )
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as http:
        yield http


def _stub_identity(
    monkeypatch: pytest.MonkeyPatch,
    envelope: dict[str, str] | None,
) -> None:
    identity_verifier = TokenVerifier("identity", _KEYS)

    def reply(request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/internal/provider-connections/{_CONNECTION}/secret"
        caller = identity_verifier.verify(request.headers["Authorization"].removeprefix("Bearer "))
        assert caller.account_id == _ACCOUNT
        assert caller.service == "agent-core"
        return httpx.Response(404) if envelope is None else httpx.Response(200, json=envelope)

    monkeypatch.setitem(app.dependency_overrides, routes.identity_transport, lambda: httpx.MockTransport(reply))


def _stub_provider(
    monkeypatch: pytest.MonkeyPatch,
    reply: Callable[[httpx.Request], httpx.Response],
) -> None:
    monkeypatch.setitem(app.dependency_overrides, routes.provider_transport, lambda: httpx.MockTransport(reply))


async def _check(client: httpx.AsyncClient) -> httpx.Response:
    return await client.post(
        "/internal/provider-connections/test",
        json={"connectionId": str(_CONNECTION)},
        headers=await _headers(),
    )


async def test_invalid_key_returns_auth_failed_without_secret(client, monkeypatch, caplog):
    _stub_identity(monkeypatch, _envelope())

    def reply(request):
        assert request.headers["Authorization"] == f"Bearer {_KEY}"
        return httpx.Response(401, json={"message": _KEY})

    _stub_provider(monkeypatch, reply)
    with caplog.at_level("DEBUG"):
        response = await _check(client)
    assert response.status_code == 200
    result = response.json()
    assert result["status"] == "Invalid"
    assert result["error"] == {"code": "auth_failed"}
    assert _KEY not in response.text
    assert _KEY not in caplog.text


@pytest.mark.parametrize(
    ("name", "base_url", "path", "header", "value", "body"),
    [
        (
            "openai",
            "https://provider.example/v1",
            "/v1/models",
            "Authorization",
            f"Bearer {_KEY}",
            {"data": [{"id": "model-1"}]},
        ),
        (
            "anthropic",
            "https://provider.example",
            "/v1/models",
            "x-api-key",
            _KEY,
            {"data": [{"id": "model-1"}], "has_more": False},
        ),
        (
            "google",
            "https://provider.example",
            "/v1beta/models",
            "x-goog-api-key",
            _KEY,
            {"models": [{"name": "models/model-1"}]},
        ),
    ],
)
async def test_provider_model_catalog_matches_contract(client, monkeypatch, name, base_url, path, header, value, body):
    _stub_identity(monkeypatch, _envelope(name, base_url))

    def reply(request):
        assert request.url.host == "93.184.215.14"
        assert request.extensions["sni_hostname"] == "provider.example"
        assert request.headers["Host"] == "provider.example"
        assert request.url.path == path
        assert request.headers[header] == value
        assert _KEY not in str(request.url)
        return httpx.Response(200, json=body)

    _stub_provider(monkeypatch, reply)
    response = await _check(client)
    assert response.status_code == 200
    assert response.json()["status"] == "Valid"
    assert response.json()["models"] == [{"id": "model-1", "verified": True}]
    assert datetime.fromisoformat(response.json()["testedAt"]).tzinfo is not None


@pytest.mark.parametrize(("name", "param"), [("anthropic", "after_id"), ("google", "pageToken")])
async def test_provider_uses_pagination_on_same_host(client, monkeypatch, name, param):
    _stub_identity(monkeypatch, _envelope(name, "https://provider.example"))
    pages = (
        [
            {"data": [{"id": "a"}], "has_more": True, "last_id": "a"},
            {"data": [{"id": "b"}], "has_more": False},
        ]
        if name == "anthropic"
        else [
            {"models": [{"name": "models/a"}], "nextPageToken": "a"},
            {"models": [{"name": "models/b"}]},
        ]
    )

    def reply(request):
        assert request.url.host == "93.184.215.14"
        assert request.url.params.get(param) == (None if len(pages) == 2 else "a")
        return httpx.Response(200, json=pages.pop(0))

    _stub_provider(monkeypatch, reply)
    response = await _check(client)
    assert [model["id"] for model in response.json()["models"]] == ["a", "b"]


@pytest.mark.parametrize(
    ("name", "body", "capabilities"),
    [
        (
            "anthropic",
            {
                "data": [
                    {
                        "id": "model-1",
                        "max_input_tokens": 32768,
                        "capabilities": {
                            "pdf_input": {"supported": True},
                            "image_input": {"supported": False},
                            "structured_outputs": {"supported": True},
                        },
                    }
                ]
            },
            ["pdf_input", "structured_output"],
        ),
        (
            "google",
            {
                "models": [
                    {"name": "models/model-1", "inputTokenLimit": 32768, "supportedGenerationMethods": ["embedContent"]}
                ]
            },
            ["embedding"],
        ),
    ],
)
async def test_model_catalog_normalizes_reported_metadata(client, monkeypatch, name, body, capabilities):
    _stub_identity(monkeypatch, _envelope(name, "https://provider.example"))
    _stub_provider(monkeypatch, lambda _: httpx.Response(200, json=body))
    response = await _check(client)
    assert response.json()["models"] == [
        {"id": "model-1", "verified": True, "contextWindow": 32768, "capabilities": capabilities}
    ]


async def test_provider_does_not_follow_redirect(client, monkeypatch):
    _stub_identity(monkeypatch, _envelope())
    calls = []

    def reply(request):
        calls.append(request.url.host)
        return httpx.Response(302, headers={"Location": "https://other.example/models"})

    _stub_provider(monkeypatch, reply)
    response = await _check(client)
    assert calls == ["93.184.215.14"]
    assert response.json()["error"]["code"] == "invalid_response"


async def test_incompatible_openai_endpoint_returns_invalid(client, monkeypatch):
    _stub_identity(monkeypatch, _envelope())
    _stub_provider(monkeypatch, lambda _: httpx.Response(200, text="<html>Not an API</html>"))
    response = await _check(client)
    assert response.status_code == 200
    assert response.json()["status"] == "Invalid"
    assert response.json()["error"]["code"] == "invalid_response"


async def test_gemini_invalid_api_key_in_error_details_returns_auth_failed(client, monkeypatch):
    _stub_identity(monkeypatch, _envelope("google", "https://provider.example"))
    _stub_provider(
        monkeypatch,
        lambda _: httpx.Response(
            400,
            json={"error": {"details": [{"reason": "API_KEY_INVALID"}], "message": _KEY}},
        ),
    )
    response = await _check(client)
    assert response.json()["status"] == "Invalid"
    assert response.json()["error"]["code"] == "auth_failed"
    assert _KEY not in response.text


async def test_provider_timeout_reports_temporary_error(client, monkeypatch):
    _stub_identity(monkeypatch, _envelope())

    def timeout(request):
        raise httpx.ReadTimeout("test", request=request)

    _stub_provider(monkeypatch, timeout)
    response = await _check(client)
    assert response.status_code == 200
    assert response.json()["status"] == "Untested"
    assert response.json()["error"]["code"] == "timeout"


@pytest.mark.parametrize(
    "base_url",
    [
        "http://provider.example",
        "https://provider.example",
        "https://user@provider.example",
    ],
)
async def test_provider_check_rejects_disallowed_base_url(client, monkeypatch, base_url):
    _stub_identity(monkeypatch, _envelope(base_url=base_url))
    monkeypatch.setattr(provider, "public_address", _real_public_address)

    async def resolve(host, port, **kwargs):
        return [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.215.14", port)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", port)),
        ]

    monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", resolve)

    def no_provider(request):
        pytest.fail("provider received a request for a disallowed base URL")

    _stub_provider(monkeypatch, no_provider)
    response = await _check(client)
    assert response.json()["error"]["code"] == "invalid_request"


_real_public_address = provider.public_address


async def test_provider_check_requires_authorized_caller(client):
    path = "/internal/provider-connections/test"
    payload = {"connectionId": str(_CONNECTION)}
    assert (await client.post(path, json=payload)).status_code == 401
    assert (await client.post(path, json=payload, headers=await _headers("gateway"))).status_code == 403
    assert (await client.post(path, json=payload, headers=await _headers(scoped=False))).status_code == 403


@pytest.mark.parametrize("wrong_account", [False, True])
async def test_missing_connection_returns_not_found(client, monkeypatch, wrong_account):
    envelope = _envelope() if wrong_account else None
    if envelope is not None:
        envelope["aad"] = f"{_CONNECTION}|{_CONNECTION}"
    _stub_identity(monkeypatch, envelope)
    response = await _check(client)
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


@pytest.mark.parametrize("caller", ["identity", "gateway", "orchestration"])
async def test_registry_matches_contract(client, caller):
    response = await client.get("/internal/agents", headers=await _headers(caller))
    assert response.status_code == 200
    data = response.json()
    common = yaml.safe_load((_CONTRACTS / "components/schemas/common.yaml").read_text(encoding="utf-8"))
    account = yaml.safe_load((_CONTRACTS / "components/schemas/account.yaml").read_text(encoding="utf-8"))
    internal = yaml.safe_load((_CONTRACTS / "internal/agent-core.yaml").read_text(encoding="utf-8"))
    schema = internal["paths"]["/internal/agents"]["get"]["responses"]["200"]["content"]["application/json"]["schema"]
    required = set(account["AgentDefinition"]["required"])
    required.update(schema["properties"]["agents"]["items"]["allOf"][1]["required"])
    agents = data["agents"]
    assert set(schema["required"]) <= data.keys()
    assert len(agents) == len(common["AgentName"]["enum"])
    assert {agent["agent"] for agent in agents} == set(common["AgentName"]["enum"])
    for agent in agents:
        assert required <= agent.keys()
        assert set(agent.get("requiredCapabilities", [])) <= set(account["ModelCapability"]["enum"])
        assert agent.get("recommendedContextWindow", 1) > 0


async def test_analysis_definition_has_two_instances(client):
    response = await client.get("/internal/agents", headers=await _headers())
    agents = response.json()["agents"]
    analysis = [agent for agent in agents if "instances" in agent]
    assert len(analysis) == 1
    assert analysis[0]["agent"] == "analysis"
    assert analysis[0]["instances"] == ["A", "B"]
    assert analysis[0]["writes"] == ["deliberation_entry"]
    assert set(analysis[0]["tools"]) == {"read_deliberation_board", "retrieve_context_read_only"}


async def test_registry_requires_authorized_caller(client):
    assert (await client.get("/internal/agents", headers={"Authorization": "Bearer bad"})).status_code == 401
    assert (await client.get("/internal/agents", headers=await _headers("research"))).status_code == 403
