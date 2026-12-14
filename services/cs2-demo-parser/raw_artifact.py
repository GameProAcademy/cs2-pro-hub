"""Incremental JSONL-gzip RAW artifact writer for the private managed Storage bucket."""
from __future__ import annotations

import gzip
import hashlib
import io
import json
import logging
import math
import resource
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from itertools import chain
from typing import Any, Iterable
from urllib.parse import quote

import httpx

logger = logging.getLogger("cs2-demo-parser")
RAW_BUCKET = "cs2-raw-evidence"
RAW_SCHEMA_VERSION = 1
CHUNK_TARGET_BYTES = 4 * 1024 * 1024
CHUNK_HARD_MAX_BYTES = 8 * 1024 * 1024
RAW_ARTIFACT_MAX_BYTES = 2 * 1024 * 1024 * 1024
MAX_CHUNKS_PER_SECTION = 100_000
MAX_CHUNKS_TOTAL = 200_000


def _gzip_worst_case(size: int) -> int:
    """Upper bound of ``len(gzip.compress(data, mtime=0))`` for ``size`` bytes of any content.

    Server Parser Lab 1.1 (P1). zlib's historical conservative deflate bound (zlib <= 1.2.11
    deflateBound for parameters it cannot predict; newer zlib bounds are tighter, so this one
    still holds): size + ceil(size/8) + ceil(size/64) + 5, plus the gzip wrapper CPython 3.12's
    gzip.compress(mtime=0) writes (10-byte header, no name/extra field, 8-byte trailer).
    tools/test_raw_p1.py checks it on random data."""
    return size + ((size + 7) >> 3) + ((size + 63) >> 6) + 5 + 18


def _largest_safe_line(limit: int) -> int:
    """The largest line length whose worst-case gzip size still fits ``limit``."""
    low, high = 0, limit
    while low < high:
        middle = (low + high + 1) // 2
        if _gzip_worst_case(middle) <= limit:
            low = middle
        else:
            high = middle - 1
    return low


#: Lines up to this many bytes cannot exceed CHUNK_HARD_MAX_BYTES once gzip-compressed.
_P1_SAFE_LINE_BYTES = _largest_safe_line(CHUNK_HARD_MAX_BYTES)
SECTION_ORDER = (
    "header", "players", "rounds", "events", "ticks", "grenades", "player-info",
    "game-state", "economy", "forensic",
)


@dataclass(frozen=True)
class ArtifactContext:
    job_id: str
    upload_id: str
    user_id: str
    attempt_number: int
    demo_sha256: str
    parser: dict[str, Any]
    contract_version: int


def _json_safe(value: Any) -> Any:
    """Normalize only values JSON cannot represent, without mutating parser data."""
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    return value


#: What _json_safe recurses into (it tests isinstance against these).
_CONTAINER_TYPES = (dict, list, tuple)


def _stable(value: Any) -> bytes:
    # Server Parser Lab 1.1 (P4): encode the value as it is first. ``_json_safe`` only replaces
    # non-finite floats (NaN, +/-inf) by None and copies everything else unchanged; with
    # allow_nan=False exactly those floats make json.dumps raise ValueError, so a value without
    # them encodes to the same bytes without the recursive copy. Any ValueError (a non-finite
    # float, or a circular reference, which _json_safe would also fail on) takes the original
    # path, so its result or its exception is the original one.
    # Only a flat dict (no dict/list/tuple value) takes the fast path: _json_safe recurses in
    # Python and raises RecursionError on very deep nesting where the C encoder would succeed,
    # so anything nested keeps the original path (independent review, Lab 1.1, MAJOR-1).
    if type(value) is dict and not any(isinstance(item, _CONTAINER_TYPES) for item in value.values()):
        try:
            return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                              allow_nan=False).encode("utf-8")
        except ValueError:
            pass
    return json.dumps(
        _json_safe(value),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")


def _es_number(number: float) -> str:
    """ECMAScript Number::toString for a finite double (RFC 8785 3.2.2.3)."""
    if number == 0:
        return "0"
    negative = number < 0
    raw = repr(abs(number)).lower()
    mantissa, exponent = raw.split("e", 1) if "e" in raw else (raw, "0")
    whole, _, fraction = mantissa.partition(".")
    digits = whole + fraction
    position = len(whole) + int(exponent)
    while len(digits) > 1 and digits.startswith("0"):
        digits = digits[1:]
        position -= 1
    while len(digits) > 1 and digits.endswith("0"):
        digits = digits[:-1]
    if 0 < position <= 21:
        text = digits + "0" * (position - len(digits)) if position >= len(digits) else digits[:position] + "." + digits[position:]
    elif -6 < position <= 0:
        text = "0." + "0" * (-position) + digits
    else:
        exp = position - 1
        text = digits[0] + ("." + digits[1:] if len(digits) > 1 else "") + "e" + ("+" if exp >= 0 else "-") + str(abs(exp))
    return ("-" if negative else "") + text


def _portable(value: Any) -> str:
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, float):
        return _es_number(value) if math.isfinite(value) else "null"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, dict):
        items = sorted(value.items(), key=lambda item: str(item[0]).encode("utf-16-be", "surrogatepass"))
        return "{" + ",".join(json.dumps(str(key), ensure_ascii=False) + ":" + _portable(item) for key, item in items) + "}"
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(_portable(item) for item in value) + "]"
    raise TypeError(f"not portable: {type(value).__name__}")


def _stable_portable(value: Any) -> bytes:
    """Canonical JSON for a digest the APP recomputes after a JSON round trip.

    The APP only sees what JSON carried: it cannot tell 0.0 from 0, and it
    sorts keys by UTF-16 code unit. So numbers are written the way ECMAScript
    prints them and keys in that order. `_stable` (repr floats) stays for the
    RAW chunk lines, whose bytes are hashed as they are and never re-derived.
    For values without floats this is byte-identical to `_stable`.
    """
    return _portable(value).encode("utf-8")


def _records(value: Any) -> Iterable[Any]:
    if value is None:
        return
    if isinstance(value, dict) or isinstance(value, (str, bytes)):
        yield value
        return
    try:
        yield from value
    except TypeError:
        yield value


def _player_records_for_raw(rows: Any) -> Iterable[Any]:
    """Keep Steam identifiers lossless across JavaScript JSON consumers.

    SteamIDs are 64-bit identifiers, not quantities. JSON.parse converts numeric
    tokens to IEEE-754 doubles and can silently change their decimal value above
    2**53-1, which breaks independent producer/physical reconciliation. Emit
    identifiers as strings in the RAW artifact while leaving source evidence
    and every non-identifier field unchanged.
    """
    for row in _records(rows):
        if not isinstance(row, dict):
            yield row
            continue
        normalized = dict(row)
        for key in ("steamid", "player_steamid"):
            value = normalized.get(key)
            if value is not None and not isinstance(value, str):
                normalized[key] = str(value)
        yield normalized


def _section_payloads(evidence: dict[str, Any]) -> dict[str, Iterable[Any]]:
    manifest = evidence.get("manifest") or {}
    return {
        "header": [manifest.get("raw_header") or {}],
        "players": _player_records_for_raw(evidence.get("raw_player_info") or []),
        "rounds": evidence.get("round_evidence") or [],
        "events": evidence.get("raw_events") or [],
        "ticks": evidence.get("tick_samples") or [],
        "grenades": evidence.get("grenade_samples") or [],
        "player-info": evidence.get("player_coverage") or [],
        "game-state": chain(evidence.get("tick_coverage") or [], evidence.get("grenade_coverage") or []),
        "economy": evidence.get("economy_coverage") or [],
        "forensic": [
            {
                "forensic_contract_v2": evidence.get("forensic_contract_v2"),
                "event_coverage": evidence.get("event_coverage") or [],
                "field_mappings": evidence.get("field_mappings") or [],
                "gates": evidence.get("gates") or [],
                "forensic_inventory": evidence.get("forensic_inventory") or {},
                "raw_status": evidence.get("raw_status"),
                "raw_audit_status": evidence.get("raw_audit_status"),
                "raw_block_reasons": evidence.get("raw_block_reasons") or [],
                "producer_reconciliation_projection": _producer_reconciliation_projection(evidence),
            }
        ],
    }


def _producer_reconciliation_projection(evidence: dict[str, Any]) -> dict[str, Any]:
    events = [row for row in evidence.get("raw_events") or [] if isinstance(row, dict)]
    players = [row for row in evidence.get("raw_player_info") or [] if isinstance(row, dict)]
    rounds = [row for row in evidence.get("round_evidence") or [] if isinstance(row, dict)]
    ticks = [row for row in evidence.get("tick_samples") or [] if isinstance(row, dict)]
    event_names = sorted({str(row.get("event_name")) for row in events})
    event_counts = {name: sum(row.get("event_name") == name for row in events) for name in event_names}
    event_fields = {
        name: sorted({str(field) for row in events if row.get("event_name") == name for field in (row.get("raw_fields") or {})})
        for name in event_names
    }
    player_ids = sorted({
        str(row.get("steamid") if row.get("steamid") is not None else row.get("player_steamid"))
        for row in players
        if row.get("steamid") is not None or row.get("player_steamid") is not None
    })
    round_ids = sorted({_safe_int(row.get("number")) for row in rounds if _safe_int(row.get("number")) is not None})
    tick_values = sorted({_safe_int(row.get("tick")) for row in ticks if _safe_int(row.get("tick")) is not None})
    mappings = sorted(
        ({key: row.get(key) for key in ("raw_field", "app_field", "canonical_field", "status", "reason")} for row in evidence.get("field_mappings") or [] if isinstance(row, dict)),
        key=lambda row: str(row.get("raw_field")),
    )
    contract = evidence.get("forensic_contract_v2") if isinstance(evidence.get("forensic_contract_v2"), dict) else {}
    catalog = contract.get("capability_catalog") if isinstance(contract.get("capability_catalog"), dict) else {}
    classifications: dict[str, int] = {}
    for row in mappings:
        status = str(row.get("status"))
        classifications[status] = classifications.get(status, 0) + 1
    projection = {
        "event_inventory": event_names,
        "event_counts": event_counts,
        "event_fields": event_fields,
        "player_inventory": player_ids,
        "player_fields": sorted({str(field) for row in players for field in row}),
        "round_inventory": round_ids,
        "round_fields": sorted({str(field) for row in rounds for field in row}),
        "tick_sample_domain": {"min_tick": min(tick_values) if tick_values else None, "max_tick": max(tick_values) if tick_values else None, "count": len(tick_values)},
        "tick_fields": sorted({str(field) for row in ticks for field in row}),
        "mappings": mappings,
        "classifications": dict(sorted(classifications.items())),
        "derivations": sorted(str(row.get("raw_field")) for row in mappings if row.get("status") == "DERIVED"),
        "raw_only_reasons": sorted({str(row.get("reason")) for row in mappings if row.get("status") == "RAW_ONLY" and row.get("reason")}),
        "parser_identity": contract.get("parser"),
        "catalog_digest": contract.get("catalog_digest"),
        "capability_count": len(catalog.get("capabilities") or []),
        "capability_digest": hashlib.sha256(_stable_portable(catalog.get("capabilities") or [])).hexdigest(),
        "tick_domain": (contract.get("full_tick_audit") or {}).get("tick_domain_source"),
        "tick_coverage": contract.get("full_tick_audit"),
        "property_inventory": contract.get("property_inventory"),
        "semantic_inventories": contract.get("semantic_inventories"),
        "forensic_contract_digest": contract.get("deterministic_digest"),
    }
    projection["digest"] = hashlib.sha256(_stable_portable(projection)).hexdigest()
    return projection


def _safe_int(value: Any) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _audit_evidence(evidence: dict[str, Any]) -> dict[str, Any]:
    """Small, deterministic evidence summary; the APP owns the final decision."""
    return {
        "forensic_contract_v2": evidence.get("forensic_contract_v2"),
        "raw_status": evidence.get("raw_status"),
        "raw_audit_status": evidence.get("raw_audit_status"),
        "raw_block_reasons": sorted(str(item) for item in (evidence.get("raw_block_reasons") or [])),
        "gates": sorted(
            ({"gate": str(item.get("gate")), "status": str(item.get("status"))}
             for item in (evidence.get("gates") or []) if isinstance(item, dict)),
            key=lambda item: item["gate"],
        ),
        "field_mappings": sorted(
            ({"raw_field": str(item.get("raw_field")), "status": str(item.get("status")),
              "reason_present": bool(str(item.get("reason") or "").strip())}
             for item in (evidence.get("field_mappings") or []) if isinstance(item, dict)),
            key=lambda item: item["raw_field"],
        ),
    }


def _audit_evidence_digest(evidence: dict[str, Any]) -> str:
    return hashlib.sha256(_stable_portable(_audit_evidence(evidence))).hexdigest()


def _grenade_measurements(rows: Any) -> dict[str, Any]:
    records = [row for row in (rows or []) if isinstance(row, dict)]
    identity_field = next((field for field in ("entity_id", "grenade_id", "projectile_id")
                           if any(row.get(field) is not None for row in records)), None)
    result: dict[str, Any] = {"rows": len(records), "identity_field": identity_field}
    if identity_field is not None:
        counts: dict[str, int] = {}
        for row in records:
            value = row.get(identity_field)
            if value is not None:
                key = str(value)
                counts[key] = counts.get(key, 0) + 1
        result.update({
            "distinct_projectiles": len(counts),
            "average_rows_per_projectile": round(sum(counts.values()) / len(counts), 3) if counts else None,
            "maximum_rows_per_projectile": max(counts.values(), default=None),
        })
    return result


class RawArtifactWriter:
    def __init__(self, *, context: ArtifactContext, bridge, client: httpx.AsyncClient) -> None:
        self.context = context
        self.bridge = bridge
        self.client = client

    async def _store_chunk(self, artifact_id: str, section: str, index: int, rows: list[bytes],
                           first_row: int, previous: str | None) -> dict[str, Any]:
        buffer = io.BytesIO()
        with gzip.GzipFile(fileobj=buffer, mode="wb", mtime=0) as stream:
            for row in rows:
                stream.write(row)
        body = buffer.getvalue()
        if len(body) > CHUNK_HARD_MAX_BYTES:
            raise RuntimeError("RAW_CHUNK_TOO_LARGE")
        sha256 = hashlib.sha256(body).hexdigest()
        metadata = {
            "artifactId": artifact_id, "section": section, "chunkIndex": index,
            "firstRow": first_row, "lastRow": first_row + len(rows) - 1,
            "rowCount": len(rows), "byteSize": len(body), "sha256": sha256,
            "previousChunkSha256": previous,
        }
        prepared = await self.bridge("raw-chunk-prepare", metadata)
        if not prepared.get("alreadyVerified"):
            response = await self.client.put(
                prepared["uploadUrl"], content=body,
                headers={"content-type": "application/gzip", "x-upsert": "true"},
            )
            response.raise_for_status()
            await self.bridge("raw-chunk-verify", {
                "artifactId": artifact_id, "section": section, "chunkIndex": index,
            })
        logger.info("raw_chunk_stored section=%s chunk=%s rows=%s bytes=%s sha=%s",
                    section, index, len(rows), len(body), sha256[:12])
        return {"section": section, "chunk_index": index, "storage_path": prepared["path"],
                "first_row": first_row, "last_row": first_row + len(rows) - 1,
                "row_count": len(rows), "byte_size": len(body), "sha256": sha256,
                "previous_chunk_sha256": previous}

    async def write(self, evidence: dict[str, Any], performance: dict[str, Any] | None = None) -> dict[str, Any]:
        started = time.perf_counter()
        artifact = await self.bridge("raw-artifact-init", {})
        if artifact.get("status") == "ready":
            return self._reference(artifact)
        artifact_id = str(artifact["id"])
        if artifact.get("recovered"):
            logger.info("raw_artifact_recovery artifact=%s", artifact_id)
        chunks: list[dict[str, Any]] = []
        section_measurements: dict[str, dict[str, int]] = {}
        grenade_measurements = _grenade_measurements(evidence.get("grenade_samples"))
        previous: str | None = None
        sections = _section_payloads(evidence)
        for section in SECTION_ORDER:
            logger.info("raw_section_start section=%s", section)
            pending: list[bytes] = []
            raw_bytes = 0
            section_uncompressed_bytes = 0
            first_row = 0
            chunk_index = 0
            for row_number, record in enumerate(_records(sections[section])):
                line = _stable(record) + b"\n"
                section_uncompressed_bytes += len(line)
                # Server Parser Lab 1.1 (P1): a line whose worst-case gzip size already fits the
                # limit cannot fail this check, so it is not compressed just to be measured.
                if len(line) > _P1_SAFE_LINE_BYTES and len(gzip.compress(line, mtime=0)) > CHUNK_HARD_MAX_BYTES:
                    raise RuntimeError("RAW_RECORD_TOO_LARGE")
                pending.append(line)
                raw_bytes += len(line)
                if raw_bytes >= CHUNK_TARGET_BYTES:
                    if chunk_index >= MAX_CHUNKS_PER_SECTION or len(chunks) >= MAX_CHUNKS_TOTAL:
                        raise RuntimeError("RAW_CHUNK_LIMIT_EXCEEDED")
                    chunk = await self._store_chunk(artifact_id, section, chunk_index, pending, first_row, previous)
                    chunks.append(chunk); previous = chunk["sha256"]
                    if sum(item["byte_size"] for item in chunks) > RAW_ARTIFACT_MAX_BYTES:
                        raise RuntimeError("RAW_ARTIFACT_TOO_LARGE")
                    first_row = row_number + 1; chunk_index += 1; pending = []; raw_bytes = 0
            if pending:
                if chunk_index >= MAX_CHUNKS_PER_SECTION or len(chunks) >= MAX_CHUNKS_TOTAL:
                    raise RuntimeError("RAW_CHUNK_LIMIT_EXCEEDED")
                chunk = await self._store_chunk(artifact_id, section, chunk_index, pending, first_row, previous)
                chunks.append(chunk); previous = chunk["sha256"]
                if sum(item["byte_size"] for item in chunks) > RAW_ARTIFACT_MAX_BYTES:
                    raise RuntimeError("RAW_ARTIFACT_TOO_LARGE")
            logger.info("raw_section_complete section=%s chunks=%s", section,
                        sum(1 for item in chunks if item["section"] == section))
            own_chunks = [item for item in chunks if item["section"] == section]
            section_measurements[section] = {
                "rows": sum(item["row_count"] for item in own_chunks),
                "uncompressed_bytes": section_uncompressed_bytes,
                "compressed_bytes": sum(item["byte_size"] for item in own_chunks),
                "chunks": len(own_chunks),
                "largest_chunk_bytes": max((item["byte_size"] for item in own_chunks), default=0),
            }
            section_measurements[section]["average_chunk_bytes"] = (
                round(section_measurements[section]["compressed_bytes"] / len(own_chunks))
                if own_chunks else 0
            )
            logger.info(
                "raw_section_metrics section=%s rows=%s uncompressed_bytes=%s compressed_bytes=%s chunks=%s largest_chunk_bytes=%s average_chunk_bytes=%s",
                section, *section_measurements[section].values(),
            )
            raw_key = {"players": "raw_player_info", "rounds": "round_evidence",
                       "events": "raw_events", "ticks": "tick_samples",
                       "grenades": "grenade_samples", "player-info": "player_coverage",
                       "economy": "economy_coverage"}.get(section)
            if raw_key:
                evidence[raw_key] = []
            if section == "game-state":
                evidence["tick_coverage"] = []; evidence["grenade_coverage"] = []
        summaries = []
        for section in SECTION_ORDER:
            own = [item for item in chunks if item["section"] == section]
            summaries.append({"name": section, "chunk_count": len(own),
                              "row_count": sum(item["row_count"] for item in own),
                              "byte_count": sum(item["byte_size"] for item in own),
                              "digest": hashlib.sha256(_stable([item["sha256"] for item in own])).hexdigest()})
        root_digest = hashlib.sha256(_stable(summaries)).hexdigest()
        audit_evidence = _audit_evidence(evidence)
        manifest = {"schema_version": RAW_SCHEMA_VERSION, "demo_sha256": self.context.demo_sha256.lower(),
                    "upload_id": self.context.upload_id, "job_id": self.context.job_id,
                    "attempt_number": self.context.attempt_number, "parser": self.context.parser,
                    "contract_version": self.context.contract_version, "sections": summaries,
                    "root_digest": root_digest, "created_at": artifact.get("created_at"), "status": "ready",
                    "raw_status": "ready",
                    # Informational only. The APP derives and persists the final
                    # decision from audit_evidence instead of trusting this field.
                    "audit_status": "approved" if evidence.get("raw_audit_status") == "APPROVED" else "blocked",
                    "audit_evidence": audit_evidence,
                    "audit_evidence_digest": _audit_evidence_digest(evidence),
                     "measurements": {"sections": section_measurements, "grenades": grenade_measurements},
                    "raw_block_reasons": evidence.get("raw_block_reasons") or []}
        ready = await self.bridge("raw-artifact-finalize", {
            "artifactId": artifact_id, "rootDigest": root_digest, "manifest": manifest,
        })
        logger.info("raw_artifact_ready artifact=%s chunks=%s rows=%s bytes=%s digest=%s raw_write_ms=%s peak_rss_kib=%s download_ms=%s parser_ms=%s hot_ms=%s",
                    artifact_id, ready.get("total_chunks"), ready.get("total_rows"),
                     ready.get("total_bytes"), root_digest[:12],
                     round((time.perf_counter() - started) * 1000),
                     resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                     (performance or {}).get("download_ms"), (performance or {}).get("parser_ms"),
                     (performance or {}).get("hot_build_ms"))
        return self._reference(ready)

    def _reference(self, artifact: dict[str, Any]) -> dict[str, Any]:
        return {"schema_version": RAW_SCHEMA_VERSION, "artifact_id": artifact["id"],
                "bucket": artifact.get("storage_bucket", RAW_BUCKET),
                "manifest_storage_path": artifact["manifest_storage_path"],
                "root_digest": artifact["root_digest"], "status": artifact["status"],
                "raw_status": artifact["raw_status"], "audit_status": artifact["audit_status"],
                "job_id": self.context.job_id, "upload_id": self.context.upload_id,
                "user_id": self.context.user_id, "attempt_number": self.context.attempt_number,
                "demo_sha256": self.context.demo_sha256.lower(), "parser": self.context.parser,
                "contract_version": self.context.contract_version,
                "total_chunks": artifact.get("total_chunks", 0), "total_rows": artifact.get("total_rows", 0),
                "total_bytes": artifact.get("total_bytes", 0)}
