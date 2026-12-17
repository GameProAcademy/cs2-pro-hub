"""Fail-closed H3E91 execution-event transport. It never handles demo bytes or URLs."""

from __future__ import annotations

import uuid
from typing import Any
from urllib.parse import urlsplit

import httpx

from settings import PARSER_NAME, PARSER_VERSION, Settings, image_build_identity, app_bridge_headers


class ExecutionRecorder:
    def __init__(self, client: httpx.AsyncClient, settings: Settings, *, upload_id: str,
                 surface: str, job_id: str | None = None, attempt_number: int | None = None,
                 demo_sha256: str | None = None, file_size: int | None = None,
                 execution_id: str | None = None, correlation_id: str | None = None) -> None:
        if not settings.bridge_url or not settings.bridge_secret:
            raise RuntimeError("H3E91_EXECUTION_BRIDGE_NOT_CONFIGURED")
        split = urlsplit(settings.bridge_url)
        self.url = f"{split.scheme}://{split.netloc}/api/public/h3e91-execution-event"
        self.client = client
        self.secret = settings.bridge_secret
        self.headers = app_bridge_headers(settings, settings.bridge_secret)
        self.settings_revision = settings.revision
        # Image identity comes from BUILD_INFO.json written at image build time;
        # unlike runtime environment variables, it cannot be silently retagged.
        build_identity = image_build_identity()
        self.worker_build_commit = build_identity.get("commit") if build_identity.get("embedded") is True else None
        self.execution_id = execution_id or str(uuid.uuid4())
        self.correlation_id = correlation_id or str(uuid.uuid4())
        # Stable per execution and transition, including retries after a lost response.
        self.event_ids = {event: str(uuid.uuid5(uuid.UUID(self.execution_id), event)) for event in (
            "EXECUTION_INTENT", "EXECUTION_STARTED", "EXECUTION_FINISHED",
            "EXECUTION_FAILED", "EXECUTION_ABORTED",
        )}
        self.base = {
            "protocol": "H3E91_EXECUTION_BRIDGE_V1", "executionId": self.execution_id,
            "uploadId": upload_id, "correlationId": self.correlation_id, "jobId": job_id,
            "attemptNumber": attempt_number, "demoSha256": demo_sha256, "fileSize": file_size,
            "executionSurface": surface, "source": "RAILWAY", "eventVersion": 1,
            "metadataDigest": None,
            "workerBuildCommit": self.worker_build_commit,
        }

    async def record(self, event_type: str, outcome_code: str | None = None) -> dict[str, Any]:
        intent = event_type == "EXECUTION_INTENT"
        body = {**self.base, "eventId": self.event_ids[event_type], "eventType": event_type,
                "parserName": None if intent else PARSER_NAME,
                "parserVersion": None if intent else PARSER_VERSION,
                "parserRevision": None if intent else self._revision,
                "outcomeCode": outcome_code}
        response = await self.client.post(self.url, headers=self.headers, json=body)
        if response.status_code not in (200, 201):
            # The bridge deliberately returns stable, non-sensitive diagnostic codes
            # (for example build-identity mismatch or a database rejection). Preserve
            # only that code; never include response text, URLs, or credentials in logs.
            try:
                error_payload = response.json()
            except ValueError:
                error_payload = {}
            error_code = error_payload.get("code") if isinstance(error_payload, dict) else None
            if not isinstance(error_code, str) or not error_code.isupper() or not error_code.replace("_", "").isalnum():
                error_code = "HTTP_ERROR"
            raise RuntimeError(f"H3E91_RECORDING_FAILED_{response.status_code}_{error_code}")
        try:
            result = response.json()
        except ValueError as error:
            raise RuntimeError("H3E91_RECORDING_INVALID_JSON") from error
        if not isinstance(result, dict):
            raise RuntimeError("H3E91_RECORDING_INVALID_RESPONSE")
        if result.get("status") == "REJECTED":
            code = result.get("code")
            if not isinstance(code, str) or not code.isupper() or not code.replace("_", "").isalnum():
                code = "UNKNOWN_REJECTION"
            raise RuntimeError(f"H3E91_RECORDING_REJECTED_{code}")
        if result.get("status") not in ("INSERTED", "IDEMPOTENT_REPLAY"):
            raise RuntimeError("H3E91_RECORDING_INVALID_RESPONSE")
        return result

    async def read_lifecycle(self) -> dict[str, Any]:
        response = await self.client.post(
            self.url.replace("h3e91-execution-event", "h3e91-execution-lifecycle"),
            headers=self.headers,
            json={"executionId": self.execution_id},
        )
        if response.status_code != 200:
            raise RuntimeError(f"H3E91_LIFECYCLE_READ_FAILED_{response.status_code}")
        result = response.json()
        allowed = {
            "executionId", "lifecycle", "terminalEventId", "terminalOutcome",
            "terminalEventAt", "hasStarted", "hasTerminal",
        }
        valid_states = {"NONE", "INTENT_ONLY", "STARTED", "FINISHED", "FAILED", "ABORTED", "INVALID"}
        if (
            not isinstance(result, dict)
            or set(result) != allowed
            or result.get("executionId") != self.execution_id
            or result.get("lifecycle") not in valid_states
            or not isinstance(result.get("hasStarted"), bool)
            or not isinstance(result.get("hasTerminal"), bool)
        ):
            raise RuntimeError("H3E91_LIFECYCLE_READ_INVALID_RESPONSE")
        return result

    @property
    def _revision(self) -> str:
        return self.settings_revision

    def bind_revision(self, revision: str) -> "ExecutionRecorder":
        self.settings_revision = revision
        return self