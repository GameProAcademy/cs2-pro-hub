"""CS2 PRO PARSER LAB — automatic comparator (Motor A vs Motor B).

Inputs: two runner documents (cs2pro.browser-official-run/1: full HOT + digest trees of the
parse output and of the RAW evidence) and, optionally, the output of the official contract
chain on each (comparator/chain.ts: canonical bundle, integrity and metrics).

Every difference is reported and classified, never dropped:

- ``identity``: fields that name the engine that ran (``$.hot.parser.*``, the RAW manifest's
  parser revision, ``hot_measurements.hot_payload_bytes`` when it is the only HOT difference
  besides the identity). Reported separately from gameplay, as the mission requires.
- ``environment``: fields that describe where the code is installed (module path of
  demoparser2 and the digests computed over it). Listed with their paths.
- ``gameplay``: everything else. One gameplay difference makes the verdict DIFFERENT.

Verdicts: EQUIVALENT (both ran, 0 gameplay differences in RAW/HOT and in the contract chain),
DIFFERENT, INCOMPLETE (an engine result is missing), FAILED (the comparison could not run),
NOT_COMPARABLE (both engines failed; ``sameFailure`` says whether with the same class).

Reports hold paths, counts, hashes and pseudonyms only: never a player name or a SteamID.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from collections import Counter
from typing import Any

SCHEMA = "cs2pro.parser-lab-comparison/1"
EXCLUDED = ("$.timings_ms", "$.profile")
IDENTITY = re.compile(
    r"^\$\.hot\.parser\.|"
    r"^\$\.digests\.prepared_evidence\.manifest\.parser_(revision|build_revision)\b|"
    r"^\$\.digests\.prepared_evidence\.forensic_contract_v2\.parser\.(revision|semantic_revision|build_revision|runtime)\b"
)
ENVIRONMENT = re.compile(
    r"installed_runtime_surface(\.(module_path|runtime_surface_digest))?(\.\$sha256)?$|"
    r"forensic_contract_v2\.(catalog_digest|capability_inventory_digest|unsigned_contract_digest|deterministic_digest)(\.\$sha256)?$|"
    r"capability_catalog\.catalog_digest(\.\$sha256)?$"
)
HOT_BYTES = "$.hot_measurements.hot_payload_bytes"
SELECTED_METRICS = ("kills", "deaths", "assists", "headshots", "adr", "hsPercent", "kast", "firstKills",
                    "tradeKills", "clutchWins", "flashAssists", "utilityDamage", "sourceRating")


def _pattern(path: str) -> str:
    return re.sub(r"\[\d+\]", "[]", path)


def _same(a: Any, b: Any) -> bool:
    if isinstance(a, float) and isinstance(b, float) and math.isnan(a) and math.isnan(b):
        return True
    return type(a) is type(b) and a == b


def diff_documents(a: dict, b: dict) -> tuple[Counter, int]:
    diffs: Counter = Counter()
    leaves = 0

    def walk(x: Any, y: Any, path: str) -> None:
        nonlocal leaves
        if path in EXCLUDED:
            return
        if isinstance(x, dict) and isinstance(y, dict):
            for key in sorted(set(x) | set(y), key=str):
                sub = f"{path}.{key}"
                if key not in x or key not in y:
                    if sub not in EXCLUDED:
                        diffs[_pattern(sub) + (" (only B)" if key not in x else " (only A)")] += 1
                    continue
                walk(x[key], y[key], sub)
        elif isinstance(x, list) and isinstance(y, list):
            if len(x) != len(y):
                diffs[_pattern(path) + " (length)"] += 1
            for i in range(min(len(x), len(y))):
                walk(x[i], y[i], f"{path}[{i}]")
        else:
            leaves += 1
            if not _same(x, y):
                diffs[_pattern(path)] += 1

    walk(a, b, "$")
    return diffs, leaves


def classify(diffs: Counter) -> dict[str, dict[str, int]]:
    identity, environment, gameplay = {}, {}, {}
    for path, count in diffs.items():
        bare = path.replace(" (only A)", "").replace(" (only B)", "")
        if IDENTITY.search(bare):
            identity[path] = count
        elif ENVIRONMENT.search(bare):
            environment[path] = count
        else:
            gameplay[path] = count
    # The HOT size counts the identity strings too. It is identity-derived only when no other
    # HOT field differs; otherwise it stays a gameplay difference.
    if HOT_BYTES in gameplay and not any(p.startswith("$.hot.") for p in gameplay):
        identity[HOT_BYTES] = gameplay.pop(HOT_BYTES)
    return {"identity": dict(sorted(identity.items())), "environment": dict(sorted(environment.items())),
            "gameplay": dict(sorted(gameplay.items()))}


def pseudonym(salt: str, key: Any) -> str:
    return "P-" + hashlib.sha256(f"{salt}:{key}".encode()).hexdigest()[:10]


def domain_summary(doc: dict | None, salt: str) -> dict | None:
    """Gameplay summary of one HOT payload (counts and pseudonyms only)."""
    if not doc or doc.get("ok") is not True or not isinstance(doc.get("hot"), dict):
        return None
    hot = doc["hot"]
    players = hot.get("players") or []
    per_player: dict[str, dict[str, int]] = {}
    for p in players:
        per_player[pseudonym(salt, p.get("steam_id"))] = {"kills": 0, "deaths": 0, "headshots": 0,
                                                          "damage": 0, "flashes": 0}
    weapons: Counter = Counter()
    combat: Counter = Counter()
    for e in hot.get("combat_events") or []:
        combat[e.get("type")] += 1
        if e.get("type") == "player_death":
            weapons[str(e.get("weapon"))] += 1
            a = per_player.setdefault(pseudonym(salt, e.get("attacker")), {"kills": 0, "deaths": 0, "headshots": 0, "damage": 0, "flashes": 0})
            v = per_player.setdefault(pseudonym(salt, e.get("victim")), {"kills": 0, "deaths": 0, "headshots": 0, "damage": 0, "flashes": 0})
            if e.get("attacker") and e.get("attacker") != e.get("victim"):
                a["kills"] += 1
                a["headshots"] += 1 if e.get("headshot") else 0
            v["deaths"] += 1
        elif e.get("type") == "player_hurt" and e.get("attacker"):
            a = per_player.setdefault(pseudonym(salt, e.get("attacker")), {"kills": 0, "deaths": 0, "headshots": 0, "damage": 0, "flashes": 0})
            a["damage"] += int(e.get("damage") or 0)
    utility: Counter = Counter()
    for e in hot.get("utility_events") or []:
        utility[e.get("type")] += 1
        if e.get("type") == "player_blind" and e.get("attacker"):
            a = per_player.setdefault(pseudonym(salt, e.get("attacker")), {"kills": 0, "deaths": 0, "headshots": 0, "damage": 0, "flashes": 0})
            a["flashes"] += 1
    rounds = hot.get("rounds") or []
    winners = [r.get("winner_side") for r in rounds]
    quality = hot.get("quality") or {}
    return {
        "players": {"count": len(players), "sides": dict(Counter(p.get("side") for p in players)),
                    "identityDigest": hashlib.sha256(json.dumps(sorted(str(p.get("steam_id")) for p in players)).encode()).hexdigest()},
        "perPlayer": dict(sorted(per_player.items())),
        "rounds": {"count": len(rounds), "winners": dict(Counter(winners)),
                   "sequenceDigest": hashlib.sha256(json.dumps(winners).encode()).hexdigest(),
                   "bombPlanted": sum(1 for r in rounds if r.get("bomb_planted")),
                   "bombDefused": sum(1 for r in rounds if r.get("bomb_defused")),
                   "bombExploded": sum(1 for r in rounds if r.get("bomb_exploded"))},
        "events": {"combat": dict(combat), "utility": dict(utility),
                   "objective": dict(Counter(e.get("type") for e in hot.get("objective_events") or [])),
                   "positionSnapshots": len(hot.get("position_snapshots") or []),
                   "economySnapshots": len(hot.get("economy_snapshots") or []),
                   "aimObservations": len(hot.get("aim_observations") or [])},
        "weapons": dict(weapons.most_common()),
        "grenades": {k: v for k, v in utility.items() if k and ("detonate" in k or "startburn" in k)},
        "quality": {"partial": quality.get("partial"), "limitedSections": quality.get("limited_sections"),
                    "unclassifiedEventRows": quality.get("unclassified_event_rows"),
                    "sections": {k: v.get("status") for k, v in (quality.get("sections") or {}).items()}},
        "warnings": len(hot.get("warnings") or []),
        "map": (hot.get("header") or {}).get("map"),
    }


def _chain_compare(ca: dict | None, cb: dict | None) -> dict:
    if not ca or not cb or not ca.get("ran") or not cb.get("ran"):
        return {"status": "NOT_RUN"}
    out: dict[str, Any] = {
        "productionGate": {"A": ca.get("productionGate"), "B": cb.get("productionGate")},
        "contractGate": {"A": ca.get("contractGate"), "B": cb.get("contractGate")},
        "digests": {}, "metricDifferences": {},
    }
    for key in sorted(set((ca.get("digests") or {})) | set((cb.get("digests") or {}))):
        da, db = (ca.get("digests") or {}).get(key), (cb.get("digests") or {}).get(key)
        out["digests"][key] = {"A": da, "B": db, "equal": da == db and da is not None}
    ma, mb = ca.get("metrics") or {}, cb.get("metrics") or {}
    for player in sorted(set(ma) | set(mb)):
        for metric in sorted(set(ma.get(player) or {}) | set(mb.get(player) or {})):
            va, vb = (ma.get(player) or {}).get(metric), (mb.get(player) or {}).get(metric)
            if va != vb:
                out["metricDifferences"].setdefault(player, {})[metric] = {"A": va, "B": vb}
    out["selectedMetrics"] = {
        name: {player: {k: (values or {}).get(k) for k in SELECTED_METRICS} for player, values in sorted(m.items())}
        for name, m in (("A", ma), ("B", mb))
    }
    out["integrity"] = {"A": ca.get("integrity"), "B": cb.get("integrity")}
    out["counts"] = {"A": ca.get("counts"), "B": cb.get("counts")}
    both_ok = (ca.get("contractGate") or {}).get("ok") and (cb.get("contractGate") or {}).get("ok")
    same_gate = (ca.get("contractGate") or {}).get("code") == (cb.get("contractGate") or {}).get("code")
    out["equal"] = bool(same_gate and (not both_ok or (all(d["equal"] for d in out["digests"].values())
                                                       and not out["metricDifferences"])))
    out["status"] = "EQUAL" if out["equal"] else "DIFFERENT"
    return out


def _demo_sha(doc: dict) -> str | None:
    value = ((doc.get("hot") or {}).get("demo") or {}).get("sha256")
    return value if isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) else None


def _same_demo_bytes(a: dict, b: dict) -> bool:
    """Both engines must report a SHA-256 of the bytes they read, and the two must be equal; a
    missing hash is never 'the same bytes'."""
    sha_a, sha_b = _demo_sha(a), _demo_sha(b)
    return sha_a is not None and sha_a == sha_b


def compare(a: dict | None, b: dict | None, chain_a: dict | None = None, chain_b: dict | None = None,
            *, salt: str) -> dict:
    if a is None or b is None:
        return {"schema": SCHEMA, "verdict": "INCOMPLETE",
                "missing": [n for n, d in (("A", a), ("B", b)) if d is None]}
    ok_a, ok_b = a.get("ok") is True, b.get("ok") is True
    # Field-by-field differences are meaningful only between two results; failures are
    # compared by their error class (sameFailure).
    diffs, leaves = diff_documents(a, b) if ok_a and ok_b else (Counter(), 0)
    classes = classify(diffs)
    chain = _chain_compare(chain_a, chain_b)
    same_bytes = _same_demo_bytes(a, b) if ok_a and ok_b else None
    if ok_a and ok_b:
        if not same_bytes:
            verdict = "NOT_COMPARABLE"  # different input files: never compared as results
        elif classes["gameplay"] or chain.get("status") == "DIFFERENT":
            verdict = "DIFFERENT"
        elif chain.get("status") == "EQUAL":
            verdict = "EQUIVALENT"
        else:  # RAW/HOT equal but the contract chain (CANONICAL/metrics) did not run
            verdict = "INCOMPLETE"
    elif ok_a != ok_b:
        verdict = "DIFFERENT"
    else:
        verdict = "NOT_COMPARABLE"
    summary_a, summary_b = domain_summary(a, salt), domain_summary(b, salt)
    domains = {}
    if summary_a and summary_b:
        for key in summary_a:
            domains[key] = {"equal": summary_a[key] == summary_b[key]}
    return {
        "schema": SCHEMA,
        "verdict": verdict,
        "ok": {"A": ok_a, "B": ok_b},
        "errorTypes": {"A": a.get("error_type"), "B": b.get("error_type")},
        "sameFailure": (not ok_a and not ok_b and a.get("error_type") == b.get("error_type")),
        "leafCellsCompared": leaves,
        # Both engines must have read exactly the same bytes (SHA-256 each engine computed).
        "sameDemoBytes": same_bytes,
        "differences": {k: sum(v.values()) for k, v in classes.items()},
        "differencePaths": classes,
        "identity": {"A": (a.get("hot") or {}).get("parser"), "B": (b.get("hot") or {}).get("parser")},
        "domains": domains,
        "summaries": {"A": summary_a, "B": summary_b},
        "contractChain": chain,
        "chainNote": ("A run that fails its contract gate in both engines with the same code is "
                      "reported as equal (same outcome), never as a validated result."),
    }


def render_markdown(report: dict, meta: dict) -> str:
    lines = [
        "# CS2 PRO PARSER LAB — relatório de comparação (experimental)",
        "",
        "> Resultado experimental. Não é enviado à plataforma oficial e não é admissível em produção.",
        "",
        f"- Demo (SHA-256): `{meta.get('demoSha256')}` — {meta.get('demoBytes')} bytes",
        f"- Veredito: **{report.get('verdict')}**",
        f"- Células comparadas: {report.get('leafCellsCompared')}",
        f"- Diferenças: {report.get('differences')}",
    ]
    for engine in ("A", "B"):
        m = (meta.get("engines") or {}).get(engine) or {}
        lines.append(f"- Motor {engine}: {m.get('label')} — identidade `{m.get('identity')}` — "
                     f"tempo {m.get('wallMs')} ms — pico de memória {m.get('peakMemoryBytes')} bytes "
                     f"({m.get('resourceScope')})")
    lines += ["", "## Diferenças por classe", ""]
    for cls, paths in (report.get("differencePaths") or {}).items():
        lines.append(f"### {cls} ({len(paths)})")
        lines += [f"- `{p}`: {n}" for p, n in paths.items()] or ["- nenhuma"]
        lines.append("")
    chain = report.get("contractChain") or {}
    lines += ["## Cadeia de contratos oficial", "", f"- Estado: {chain.get('status')}"]
    for key, d in (chain.get("digests") or {}).items():
        lines.append(f"- {key}: {'igual' if d.get('equal') else 'DIFERENTE'}")
    lines += ["", "## Domínios", ""]
    for key, d in (report.get("domains") or {}).items():
        lines.append(f"- {key}: {'igual' if d.get('equal') else 'DIFERENTE'}")
    return "\n".join(lines) + "\n"


def _canonical_sha(value: Any) -> str:
    text = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=True, default=str)
    return hashlib.sha256(text.encode()).hexdigest()


def fingerprint(doc: dict) -> dict:
    """Engine-independent fingerprint of one runner document: one digest per HOT section (the
    parser identity and the HOT size, which counts the identity, are left out) and one digest
    over all RAW/parse digest-tree leaves that are neither identity nor environment. Equal
    fingerprints from two engines mean equal gameplay data; used to compare runs that cannot
    be loaded side by side (e.g. the deployed lab's self-test against a local engine-B run)."""
    if doc.get("ok") is not True:
        return {"ok": False, "error_type": doc.get("error_type")}
    hot = doc.get("hot") or {}
    leaves: list[str] = []

    def walk(node: Any, path: str) -> None:
        if isinstance(node, dict) and "$sha256" in node:
            if not IDENTITY.search(path) and not ENVIRONMENT.search(path + ".$sha256"):
                leaves.append(f"{path}={node['$sha256']}:{node.get('$len')}")
        elif isinstance(node, dict):
            for key in sorted(node):
                walk(node[key], f"{path}.{key}")

    walk(doc.get("digests") or {}, "$.digests")
    return {
        "ok": True,
        "hotSections": {k: _canonical_sha(v) for k, v in sorted(hot.items()) if k != "parser"},
        "rawAndParse": hashlib.sha256("\n".join(leaves).encode()).hexdigest(),
        "rawAndParseLeaves": len(leaves),
        "counts": {k: len(v) for k, v in hot.items() if isinstance(v, list)},
    }
