# SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
# Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
# SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

"""The read-only PH-02 agent registry, sourced from PRD 8.2 and 8.7."""

from typing import Final

_REGISTRY_VERSION: Final = "1"
# Name, label, role, context scope, writes and required model capabilities.
_DEFINITIONS: Final = (
    (
        "orchestrator",
        "Orchestrator",
        "Plan and coordinate research",
        ("shared_context",),
        ("plan_version:Draft", "workflow_step", "prompt", "context_item:Proposed"),
        ("tool_use", "structured_output"),
    ),
    (
        "discovery",
        "Discovery Agent",
        "Find relevant scholarly publications",
        ("research_context", "trusted_reference", "scholar_profile"),
        ("discovered_result",),
        ("tool_use",),
    ),
    (
        "reference_processing",
        "Reference Processing Agent",
        "Normalize reference metadata",
        ("discovered_result:Selected", "trusted_reference"),
        ("reference:PendingApproval",),
        ("structured_output",),
    ),
    (
        "evidence_retrieval",
        "Evidence Retrieval Agent",
        "Retrieve and rank evidence",
        ("claim", "reference_index"),
        ("evidence",),
        ("tool_use",),
    ),
    (
        "synthesis",
        "Synthesis Agent",
        "Synthesize findings and link supporting evidence",
        ("evidence", "claim:Accepted", "artifact:Accepted"),
        ("claim:Draft", "claim_evidence_link", "artifact_version:Draft(synthesis)", "artifact_version:Draft(table)"),
        ("structured_output",),
    ),
    (
        "writing",
        "Writing Agent",
        "Draft proposed changes to manuscripts",
        ("manuscript_file", "claim:Accepted", "artifact:Accepted", "bibliography_entry"),
        ("change_proposal",),
        ("structured_output",),
    ),
    (
        "verification",
        "Verification Agent",
        "Verify claims and citations",
        ("claim", "evidence", "citation", "verification_threshold"),
        ("verification_result", "artifact_version:Draft(verification_report)"),
        ("structured_output",),
    ),
    (
        "diagram",
        "Diagram Agent",
        "Generate and revise Mermaid diagrams",
        ("task", "artifact:Accepted"),
        ("artifact_version:Draft(diagram)",),
        ("structured_output",),
    ),
    (
        "analysis",
        "Analysis Agent",
        "Propose and critique approaches in deliberation",
        ("problem_brief", "context_snapshot", "deliberation_entry"),
        ("deliberation_entry",),
        ("structured_output", "tool_use"),
    ),
)


def agent_registry() -> dict[str, object]:
    definitions: list[dict[str, object]] = []
    for agent, label, role, context, writes, capabilities in _DEFINITIONS:
        definition: dict[str, object] = {
            "agent": agent,
            "displayName": label,
            "role": role,
            "version": _REGISTRY_VERSION,
            "contextScope": context,
            "writes": writes,
            "requiredCapabilities": capabilities,
        }
        if agent == "analysis":
            definition["instances"] = ("A", "B")
            definition["tools"] = ("read_deliberation_board", "retrieve_context_read_only")
        definitions.append(definition)
    return {"registryVersion": _REGISTRY_VERSION, "agents": definitions}
