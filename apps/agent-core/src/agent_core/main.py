# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""ASGI entry point: `uvicorn agent_core.main:app`."""

from fastapi import FastAPI

from agent_core.gateway.routes import router as gateway_router
from sires_common.errors import install_problem_handlers
from sires_common.health import health_router

SERVICE = "agent-core"

app = FastAPI(title=f"SIRes {SERVICE}")
install_problem_handlers(app)
app.include_router(health_router(SERVICE))
app.include_router(gateway_router)
