"""Simulated end-user sessions for the disposable-database probes.

A real Supabase access token always carries ``session_id`` and its session lives in ``auth.sessions``.
Security Hardening 1.0 (migration 20261210120000) requires that live session for every
``authenticated`` request, so a probe that only sets ``sub`` is a token the platform never issues
and is now — correctly — refused. These helpers give each probe user a deterministic session,
created inside the probe's own transaction (as the database owner, before the role switch).
"""

from __future__ import annotations

import json
import uuid

_NAMESPACE = uuid.UUID("6f1d3c3e-2b7a-4c55-9a51-5e1f3d0c9b21")


def session_id(user: str) -> str:
    return str(uuid.uuid5(_NAMESPACE, user))


def claims(user: str) -> str:
    return json.dumps({"sub": user, "role": "authenticated", "session_id": session_id(user)})


def ensure_session_sql(user: str) -> str:
    """SQL (run as the owner) that guarantees the user's live session row exists."""
    return (f"insert into auth.sessions(id, user_id) values ('{session_id(user)}', '{user}') "
            "on conflict (id) do nothing;")
