"""W5 — the staging parser proves access to the gated staging app on bridge calls; production never
sends the header (no token configured)."""
import asyncio

import httpx

from settings import load_settings
from worker import _bridge

BASE = {
    "PARSER_TOKEN": "t" * 40,
    "PARSER_REVISION": "git:" + "a" * 40,
    "DEMO_PIPELINE_BRIDGE_URL": "https://cs2pro-web.site-f51.workers.dev/api/public/pipeline-worker",
    "DEMO_PIPELINE_BRIDGE_SECRET": "s" * 40,
}


def _run(env: dict[str, str]) -> dict[str, str]:
    seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.update({k.lower(): v for k, v in request.headers.items()})
        seen["path"] = request.url.path
        return httpx.Response(200, json={"ok": True})

    settings = load_settings(env)

    async def go() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            await _bridge(client, settings, "claim", {})

    asyncio.run(go())
    return seen


def test_no_staging_header_without_token():
    seen = _run(dict(BASE))
    assert "x-staging-access" not in seen
    assert seen["authorization"] == "Bearer " + "s" * 40
    assert seen["path"].endswith("/claim")


def test_staging_header_sent_when_configured():
    seen = _run({**BASE, "STAGING_ACCESS_TOKEN": "  " + "g" * 40 + " "})
    assert seen["x-staging-access"] == "g" * 40


def test_blank_token_is_ignored():
    assert "x-staging-access" not in _run({**BASE, "STAGING_ACCESS_TOKEN": "   "})


def _recorder_headers(env: dict[str, str]) -> list[dict[str, str]]:
    from h3e91_execution import ExecutionRecorder

    seen: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append({**{k.lower(): v for k, v in request.headers.items()}, "path": request.url.path})
        return httpx.Response(404, json={})

    settings = load_settings(env)

    async def go() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            recorder = ExecutionRecorder(client, settings, upload_id="u", surface="durable_worker")
            for call in (recorder.record("EXECUTION_INTENT"), recorder.read_lifecycle()):
                try:
                    await call
                except Exception:
                    pass

    asyncio.run(go())
    return seen


def test_h3e91_recorder_sends_staging_header_on_event_and_lifecycle():
    # 16/12 staging: without it the gate answered 404 and the parser suppressed every job
    # (H3E91_RECORDING_FAILED_404_HTTP_ERROR).
    seen = _recorder_headers({**BASE, "STAGING_ACCESS_TOKEN": "g" * 40})
    paths = [s["path"] for s in seen]
    assert "/api/public/h3e91-execution-lifecycle" in paths
    assert "/api/public/h3e91-execution-event" in paths
    for s in seen:
        assert s["x-staging-access"] == "g" * 40
        assert s["authorization"] == "Bearer " + "s" * 40


def test_h3e91_recorder_without_token_sends_no_staging_header():
    for s in _recorder_headers(dict(BASE)):
        assert "x-staging-access" not in s
