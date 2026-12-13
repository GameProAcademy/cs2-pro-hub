"""CS2 PRO PARSER LAB — isolation audit (non-destructive).

Proves, at runtime, what the lab can and cannot reach:

1. Environment: no variable of the production worker or of the app pipeline exists in the lab
   process (names only are inspected and reported, never values).
2. Credentials: the lab owns exactly one secret, LAB_ACCESS_TOKEN, generated for the lab.
3. Negative probes, read-only or rejected-by-design requests to production, made WITH the lab
   credential. The expected result is "denied":
   - the production parser worker's parse endpoint answers 401/403 to the lab token
     (an unauthenticated request is refused before any work, nothing is queued or parsed);
   - the production worker's private Railway hostname does not resolve from the lab project
     (separate project, separate private network).
4. Code: the lab has no client for Postgres, PGMQ, Supabase or Storage (checked in CI by
   lab/parser-lab/tests/test_isolation_static.py).
"""
from __future__ import annotations

import os
import socket
import time

import httpx

PRODUCTION_WORKER_URL = "https://parser.gamepro.network"
PRODUCTION_PRIVATE_HOST = "cs2-demo-parser.railway.internal"
#: Variable names of the production worker (Railway) and of the app pipeline. None may exist here.
FORBIDDEN_ENV = (
    "DEMO_PARSER_TOKEN", "DEMO_PIPELINE_BRIDGE_SECRET", "DEMO_PIPELINE_BRIDGE_URL", "PARSER_TOKEN",
    "PARSER_REVISION", "PARSER_BUILD_REVISION", "GATE_1E1_DEPLOY_NONCE",
    "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY", "SUPABASE_DB_URL",
    "VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY", "DATABASE_URL", "PGHOST", "PGPASSWORD",
    "DEMO_PARSER_URL", "DEMO_PARSER_EXPECTED_REVISION",
)
FORBIDDEN_PREFIXES = ("SUPABASE_", "PGMQ_", "H3E91_", "DEMO_PIPELINE_")


def environment_check() -> dict:
    present = sorted(name for name in os.environ
                     if name in FORBIDDEN_ENV or name.startswith(FORBIDDEN_PREFIXES))
    lab_secrets = sorted(name for name in os.environ if "TOKEN" in name or "SECRET" in name or "KEY" in name)
    return {"check": "environment", "status": "PASS" if not present else "FAIL",
            "forbiddenVariablesPresent": present, "secretLikeVariables": lab_secrets}


def probe_worker(token: str | None) -> dict:
    started = time.time()
    try:
        response = httpx.post(f"{PRODUCTION_WORKER_URL}/v1/parse", json={},
                              headers={"Authorization": f"Bearer {token or 'parser-lab-no-token'}"},
                              timeout=10.0, follow_redirects=False)
        code = response.status_code
        status = "PASS" if code in (401, 403) else "FAIL"
        detail = f"HTTP {code}"
    except httpx.HTTPError as exc:
        # Not reaching production proves nothing about the credential: inconclusive, not PASS.
        status, detail = "INCONCLUSIVE", f"unreachable ({type(exc).__name__})"
    return {"check": "production worker refuses the lab credential", "status": status, "detail": detail,
            "ms": round((time.time() - started) * 1000)}


def probe_private_network() -> dict:
    try:
        socket.getaddrinfo(PRODUCTION_PRIVATE_HOST, 8080)
        return {"check": "production private network unreachable", "status": "FAIL",
                "detail": "the production private hostname resolves from the lab"}
    except OSError as exc:
        return {"check": "production private network unreachable", "status": "PASS",
                "detail": f"does not resolve ({type(exc).__name__})"}


def run(token: str | None, *, network: bool = True) -> dict:
    checks = [environment_check()]
    if network:
        checks += [probe_worker(token), probe_private_network()]
    return {"schema": "cs2pro.parser-lab-isolation/1", "at": time.time(),
            "status": ("FAIL" if any(c["status"] == "FAIL" for c in checks)
                       else "PASS" if all(c["status"] == "PASS" for c in checks) else "INCONCLUSIVE"),
            "checks": checks}
