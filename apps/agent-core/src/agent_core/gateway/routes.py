# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""Internal provider checks and the read-only agent registry."""

from __future__ import annotations

import base64
import os
from datetime import UTC, datetime
from functools import lru_cache
from typing import Annotated
from uuid import UUID

import httpx
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from agent_core.config import ConfigError, Settings, service_auth, token_issuer
from agent_core.gateway.provider import Provider, ProviderError, list_models
from agent_core.gateway.registry import agent_registry
from sires_common.errors import ProblemError
from sires_common.service_auth import ServiceAuth, ServiceCaller, bearer_headers

router = APIRouter()
_IDENTITY_URL = "http://identity.sires.svc.cluster.local:8080"
_TEMPORARY_ERRORS = frozenset({"network_error", "provider_unavailable", "rate_limited", "timeout"})
_NONCE_BYTES = 12


class ConnectionCheck(BaseModel):
    connection_id: UUID = Field(alias="connectionId")


class SecretEnvelope(BaseModel):
    connection_id: UUID = Field(alias="connectionId")
    provider: Provider
    base_url: str = Field(alias="baseUrl", repr=False)
    ciphertext: str = Field(repr=False)
    nonce: str = Field(repr=False)
    wrapped_dek: str = Field(alias="wrappedDek", repr=False)
    kek_key_id: str = Field(alias="kekKeyId")
    aad: str = Field(repr=False)


@lru_cache(maxsize=1)
def internal_auth() -> ServiceAuth:
    return service_auth(Settings.from_env())


async def _identity_caller(request: Request, auth: Annotated[ServiceAuth, Depends(internal_auth)]) -> ServiceCaller:
    caller = await auth.require(("identity",))(request)
    if caller.account_id is None:
        raise ProblemError(403, "caller_not_allowed", "Provider check requires an account")
    return caller


async def _registry_caller(request: Request, auth: Annotated[ServiceAuth, Depends(internal_auth)]) -> ServiceCaller:
    return await auth.require(("identity", "gateway", "orchestration"))(request)


def identity_transport() -> httpx.AsyncBaseTransport | None:
    return None


def provider_transport() -> httpx.AsyncBaseTransport | None:
    return None


async def _identity_envelope(
    connection_id: UUID,
    caller: ServiceCaller,
    transport: httpx.AsyncBaseTransport | None,
) -> SecretEnvelope:
    try:
        issuer = token_issuer(Settings.from_env())
        token = await issuer.issue("identity", actor=caller.actor, account_id=caller.account_id)
        async with httpx.AsyncClient(
            base_url=os.environ.get("IDENTITY_INTERNAL_URL", _IDENTITY_URL),
            transport=transport,
            follow_redirects=False,
            timeout=5.0,
            trust_env=False,
        ) as client:
            response = await client.get(
                f"/internal/provider-connections/{connection_id}/secret", headers=bearer_headers(token)
            )
        if response.status_code == 404:
            raise ProblemError(404, "not_found", "Provider connection was not found")
        if response.status_code != 200:
            raise ProblemError(500, "internal_error", "Provider envelope is unavailable")
        envelope = SecretEnvelope.model_validate_json(response.content)
    except (httpx.RequestError, httpx.InvalidURL, ConfigError, ValueError):
        raise ProblemError(500, "internal_error", "Provider envelope is unavailable") from None
    if envelope.connection_id != connection_id or envelope.aad != f"{caller.account_id}|{connection_id}":
        raise ProblemError(404, "not_found", "Provider connection was not found")
    return envelope


def _decrypt_key(envelope: SecretEnvelope) -> str:
    """Unwrap the local KEK format used by Identity in PH-02."""
    kek_id = os.environ.get("IDENTITY_LOCAL_KEK_ID", "").strip()
    if not kek_id or envelope.kek_key_id != kek_id:
        raise ProblemError(500, "internal_error", "Provider key could not be opened")
    try:
        kek = base64.b64decode(os.environ.get("IDENTITY_LOCAL_KEK", "").strip(), validate=True)
        wrapped = base64.b64decode(envelope.wrapped_dek, validate=True)
        nonce = base64.b64decode(envelope.nonce, validate=True)
        if len(kek) != 32 or len(nonce) != _NONCE_BYTES:
            raise ValueError
        dek = AESGCM(kek).decrypt(wrapped[:_NONCE_BYTES], wrapped[_NONCE_BYTES:], None)
        if len(dek) != 32:
            raise ValueError
        plaintext = AESGCM(dek).decrypt(
            nonce, base64.b64decode(envelope.ciphertext, validate=True), envelope.aad.encode()
        )
        key = plaintext.decode("utf-8")
        if not key or not key.isascii() or not key.isprintable():
            raise ValueError
        return key
    except (ValueError, InvalidTag):
        raise ProblemError(500, "internal_error", "Provider key could not be opened") from None


@router.post("/internal/provider-connections/test", operation_id="testProviderConnection")
async def test_provider_connection(
    payload: ConnectionCheck,
    caller: Annotated[ServiceCaller, Depends(_identity_caller)],
    identity_http: Annotated[httpx.AsyncBaseTransport | None, Depends(identity_transport)],
    provider_http: Annotated[httpx.AsyncBaseTransport | None, Depends(provider_transport)],
) -> dict[str, object]:
    envelope = await _identity_envelope(payload.connection_id, caller, identity_http)
    key = _decrypt_key(envelope)
    try:
        models = await list_models(envelope.provider, envelope.base_url, key, transport=provider_http)
    except ProviderError as error:
        return {
            "status": "Untested" if error.code in _TEMPORARY_ERRORS else "Invalid",
            "testedAt": datetime.now(UTC),
            "error": {"code": error.code},
        }
    return {
        "status": "Valid",
        "testedAt": datetime.now(UTC),
        "models": models,
    }


@router.get("/internal/agents", operation_id="listAgentDefinitions", dependencies=[Depends(_registry_caller)])
async def list_agent_definitions() -> dict[str, object]:
    return agent_registry()
