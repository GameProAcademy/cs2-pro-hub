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
