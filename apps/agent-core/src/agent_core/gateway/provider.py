# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""Read-only model enumeration for the PH-02 provider connection check."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import socket
from typing import Literal, NotRequired, TypedDict

import httpx

Provider = Literal["openai", "anthropic", "google"]
PROVIDER_TIMEOUT = 10.0
MAX_RESPONSE_BYTES = 2 * 1024 * 1024

_AUTH_HEADER: dict[Provider, str] = {
    "openai": "Authorization",
    "anthropic": "x-api-key",
    "google": "x-goog-api-key",
}
_STATUS_ERROR = {
    400: "invalid_request",
    401: "auth_failed",
    402: "quota_exceeded",
    403: "permission_denied",
    404: "invalid_response",
    408: "timeout",
    429: "rate_limited",
    504: "timeout",
}


class ModelInfo(TypedDict):
    id: str
    verified: bool
    capabilities: NotRequired[list[str]]
    contextWindow: NotRequired[int]


class ProviderError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


async def public_address(host: str, port: int) -> str:
    """Resolve once and reject results that include a non-public destination."""
    try:
        records = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
        addresses = [ipaddress.ip_address(record[4][0]) for record in records]
    except (OSError, ValueError):
        raise ProviderError("network_error") from None
    if not addresses:
        raise ProviderError("network_error")
    for address in addresses:
        if (
            not address.is_global
            or address.is_multicast
            or (
                isinstance(address, ipaddress.IPv6Address)
                and (address.is_site_local or address.ipv4_mapped is not None or address.scope_id is not None)
            )
        ):
            raise ProviderError("invalid_request")
    return str(addresses[0])


def model_endpoint(provider: Provider, base_url: str) -> httpx.URL:
    try:
        base = httpx.URL(base_url)
    except httpx.InvalidURL:
        raise ProviderError("invalid_request") from None
    if base.scheme != "https" or not base.host or base.userinfo or base.query or base.fragment:
        raise ProviderError("invalid_request")
    path = base.path.rstrip("/")
    if provider == "google" and not path.endswith(("/v1", "/v1beta", "/v1alpha")):
        path += "/v1beta"
    if provider == "anthropic" and not path.endswith("/v1"):
        path += "/v1"
    return base.copy_with(path=path + "/models")


async def _read_json(response: httpx.Response) -> object:
    body = bytearray()
    async for chunk in response.aiter_bytes(chunk_size=16_384):
        body.extend(chunk)
        if len(body) > MAX_RESPONSE_BYTES:
            raise ProviderError("invalid_response")
    try:
        return json.loads(body)
    except (ValueError, RecursionError):
        raise ProviderError("invalid_response") from None


async def _error_code(provider: Provider, response: httpx.Response) -> str:
    status = response.status_code
    default = "provider_unavailable" if status >= 500 else "invalid_response"
    fallback = _STATUS_ERROR.get(status, default)
    if not ((provider == "google" and status in {400, 403}) or (provider == "openai" and status == 429)):
        return fallback
    try:
        payload = await _read_json(response)
    except ProviderError:
        return fallback
    error = payload.get("error") if isinstance(payload, dict) else None
    if not isinstance(error, dict):
        return fallback
    if provider == "openai" and "insufficient_quota" in (error.get("code"), error.get("type")):
        return "quota_exceeded"
    if provider == "google":
        if error.get("status") == "UNAUTHENTICATED":
            return "auth_failed"
        details = error.get("details")
        if isinstance(details, list) and any(
            isinstance(detail, dict) and detail.get("reason") in ("API_KEY_INVALID", "API_KEY_EXPIRED")
            for detail in details
        ):
            return "auth_failed"
    return fallback


def _model_metadata(provider: Provider, model_id: str, item: dict[str, object]) -> ModelInfo:
    model = ModelInfo(id=model_id, verified=True)
    if provider == "google":
        limit = item.get("inputTokenLimit")
        methods = item.get("supportedGenerationMethods")
        if isinstance(methods, list) and "embedContent" in methods:
            model["capabilities"] = ["embedding"]
    elif provider == "anthropic":
        limit = item.get("max_input_tokens")
        metadata = item.get("capabilities")
        if isinstance(metadata, dict):
            capabilities = []
            for flag, name in (
                ("image_input", "image_input"),
                ("pdf_input", "pdf_input"),
                ("structured_outputs", "structured_output"),
            ):
                value = metadata.get(flag)
                if isinstance(value, dict) and value.get("supported") is True:
                    capabilities.append(name)
            if capabilities:
                model["capabilities"] = capabilities
    else:
        return model
    if type(limit) is int and limit > 0:
        model["contextWindow"] = limit
    return model


def _model_page(provider: Provider, payload: object, key: str) -> tuple[list[ModelInfo], str | None]:
    field = "models" if provider == "google" else "data"
    if not isinstance(payload, dict) or not isinstance(payload.get(field), list):
        if provider == "google" and payload == {}:
            return [], None
        raise ProviderError("invalid_response")
    models: list[ModelInfo] = []
    for item in payload[field]:
        if not isinstance(item, dict):
            raise ProviderError("invalid_response")
        value = item.get("name" if provider == "google" else "id")
        if not isinstance(value, str) or not value.strip() or key in value:
            raise ProviderError("invalid_response")
        model_id = value.removeprefix("models/") if provider == "google" else value
        if not model_id:
            raise ProviderError("invalid_response")
        models.append(_model_metadata(provider, model_id, item))
    token: object = None
    if provider == "google":
        token = payload.get("nextPageToken")
    if provider == "anthropic" and payload.get("has_more") is True:
        token = payload.get("last_id")
        if not token:
            raise ProviderError("invalid_response")
    if token is not None and (not isinstance(token, str) or not token or key in token):
        raise ProviderError("invalid_response")
    return models, token


async def list_models(
    provider: Provider,
    base_url: str,
    key: str,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[ModelInfo]:
    endpoint = model_endpoint(provider, base_url)
    auth_value = f"Bearer {key}" if provider == "openai" else key
    headers = {"Host": endpoint.netloc.decode("ascii"), _AUTH_HEADER[provider]: auth_value}
    if provider == "anthropic":
        headers["anthropic-version"] = "2023-06-01"

    result: dict[str, ModelInfo] = {}
    cursor: str | None = None
    seen_cursors: set[str] = set()
    try:
        async with asyncio.timeout(PROVIDER_TIMEOUT):
            address = await public_address(endpoint.host, endpoint.port or 443)
            # Pin the vetted address for the entire check, retaining the original TLS and HTTP host.
            pinned_url = endpoint.copy_with(host=address)
            async with httpx.AsyncClient(
                transport=transport, trust_env=False, follow_redirects=False, timeout=PROVIDER_TIMEOUT
            ) as client:
                while True:
                    params = {}
                    if cursor is not None:
                        params["pageToken" if provider == "google" else "after_id"] = cursor
                    async with client.stream(
                        "GET",
                        pinned_url,
                        params=params,
                        headers=headers,
                        extensions={"sni_hostname": endpoint.host},
                    ) as response:
                        if response.status_code != 200:
                            raise ProviderError(await _error_code(provider, response))
                        models, cursor = _model_page(provider, await _read_json(response), key)
                    result.update((model["id"], model) for model in models)
                    if cursor is None:
                        return list(result.values())
                    if cursor in seen_cursors:
                        raise ProviderError("invalid_response")
                    seen_cursors.add(cursor)
    except (httpx.TimeoutException, TimeoutError):
        raise ProviderError("timeout") from None
    except (httpx.RemoteProtocolError, httpx.DecodingError):
        raise ProviderError("invalid_response") from None
    except httpx.RequestError:
        raise ProviderError("network_error") from None
