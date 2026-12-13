"""CS2 PRO PARSER LAB — time-boxed public acceptance mode.

Purpose: run the end-to-end acceptance (both engines, comparison) on the deployed lab WITHOUT
typing the lab token into a browser. Active only while LAB_ACCEPTANCE_UNTIL (epoch seconds) is
in the future; otherwise every acceptance route answers 404.

Bounded by construction:
- one fixed, public demo: the test fixture of the upstream demoparser repository, pinned by
  commit, URL, size and SHA-256 (server and browser both verify it);
- variants: "full" or "truncated50" (the first half of the same bytes: a corrupted demo);
- source "browser": the browser uploads the bytes through the normal upload route, and the
  server keeps them ONLY if their SHA-256 is the pinned one (any other file is deleted and
  refused, so no private demo can enter); source "server": the server downloads them;
- one acceptance run in flight at a time, at most LAB_ACCEPTANCE_MAX_RUNS per window;
- each run has its own random key: the browser may write ONLY the engine-B result of that run.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import time

import httpx

DEMO = {
    "name": "LaihoE/demoparser test_demo.dem",
    "url": "https://raw.githubusercontent.com/LaihoE/demoparser/d3767705dc5846d73ed29db50eaeda58778dc934/src/parser/test_demo.dem",
    "sha256": "84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2",
    "bytes": 60601900,
    # first half of the same bytes (the "truncated50" variant)
    "truncated50_sha256": "1bc96541a0a5c9513b2687fb50f14e9fe0123f99a68a89178ce69b8c908d574a",
    "truncated50_bytes": 30300950,
}


def expected(variant: str) -> tuple[str, int]:
    if variant == "truncated50":
        return DEMO["truncated50_sha256"], DEMO["truncated50_bytes"]
    return DEMO["sha256"], DEMO["bytes"]
VARIANTS = ("full", "truncated50")


def window_open() -> bool:
    raw = os.environ.get("LAB_ACCEPTANCE_UNTIL", "").strip()
    return raw.isdigit() and time.time() < int(raw)


def max_runs() -> int:
    raw = os.environ.get("LAB_ACCEPTANCE_MAX_RUNS", "").strip()
    return int(raw) if raw.isdigit() else 6


def new_key() -> str:
    return secrets.token_urlsafe(24)


def key_matches(stored: str | None, supplied: str | None) -> bool:
    return bool(stored and supplied) and hmac.compare_digest(stored.encode(), supplied.encode())


def download_demo(target, variant: str) -> tuple[str, int]:
    """Downloads the pinned demo, verifies it, writes the variant. Returns (sha256, size) of
    the bytes written."""
    digest = hashlib.sha256()
    data = bytearray()
    with httpx.stream("GET", DEMO["url"], timeout=120.0, follow_redirects=False) as response:
        response.raise_for_status()
        for chunk in response.iter_bytes():
            data += chunk
            digest.update(chunk)
            if len(data) > DEMO["bytes"]:
                raise ValueError("acceptance demo larger than pinned")
    if len(data) != DEMO["bytes"] or digest.hexdigest() != DEMO["sha256"]:
        raise ValueError("acceptance demo does not match its pin")
    if variant == "truncated50":
        data = data[: len(data) // 2]
    with open(target, "wb") as handle:
        handle.write(data)
    return hashlib.sha256(data).hexdigest(), len(data)
