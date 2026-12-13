"""Comparator classification and verdicts (synthetic documents, no player data)."""
import copy

import comparator as c

IDENT_A = {"name": "demoparser2", "version": "0.42.2", "revision": "parser-lab:official-clone:aaaa",
           "semantic_revision": "parser-lab:official-clone:aaaa", "build_revision": "parser-lab:1"}
IDENT_B = {"name": "demoparser2", "version": "0.42.2", "revision": "browser-official:bbbb",
           "semantic_revision": "browser-official:bbbb", "build_revision": "pyodide", "runtime": "pyodide-wasm-browser"}


def doc(identity, kills=1):
    players = [{"steam_id": "1", "name": "x", "side": "T"}, {"steam_id": "2", "name": "y", "side": "CT"}]
    events = [{"type": "player_death", "attacker": "1", "victim": "2", "weapon": "ak47", "headshot": True}] * kills
    return {"schema": "s", "ok": True, "timings_ms": {"parse": 1},
            "hot": {"parser": dict(identity), "players": players, "rounds": [{"winner_side": "T"}],
                    "combat_events": events, "utility_events": [{"type": "flashbang_detonate"}],
                    "objective_events": [], "quality": {}, "header": {"map": "de_test"},
                    "demo": {"sha256": "d" * 64}},
            "hot_measurements": {"hot_payload_bytes": 100 + len(identity["revision"])},
            "digests": {"prepared_evidence": {"manifest": {"parser_revision": {"$sha256": identity["revision"]}},
                                              "rows": {"$sha256": "same"}}}}


def chain(metric=1):
    return {"ran": True, "productionGate": {"ok": False, "code": "PARSER_IDENTITY_MISMATCH"},
            "contractGate": {"ok": True, "code": None}, "digests": {"metrics": f"m{metric}"},
            "metrics": {"P-1": {"kills": metric}}}


def test_identity_only_differences_are_equivalent_and_reported():
    r = c.compare(doc(IDENT_A), doc(IDENT_B), chain(), chain(), salt="s")
    assert r["verdict"] == "EQUIVALENT"
    assert r["differences"]["gameplay"] == 0
    assert r["differences"]["identity"] >= 4  # never dropped, only classified
    assert "$.hot_measurements.hot_payload_bytes" in r["differencePaths"]["identity"]


def test_gameplay_difference_is_different():
    r = c.compare(doc(IDENT_A, kills=1), doc(IDENT_B, kills=2), chain(), chain(), salt="s")
    assert r["verdict"] == "DIFFERENT"
    assert any("combat_events" in p for p in r["differencePaths"]["gameplay"])
    # with a HOT gameplay difference the HOT size is NOT treated as identity
    assert "$.hot_measurements.hot_payload_bytes" in r["differencePaths"]["gameplay"]
    assert r["domains"]["perPlayer"]["equal"] is False


def test_metric_difference_alone_is_different():
    r = c.compare(doc(IDENT_A), doc(IDENT_B), chain(1), chain(2), salt="s")
    assert r["verdict"] == "DIFFERENT"
    assert r["contractChain"]["metricDifferences"]


def test_missing_engine_is_incomplete_and_missing_chain_is_incomplete():
    assert c.compare(doc(IDENT_A), None, salt="s")["verdict"] == "INCOMPLETE"
    assert c.compare(doc(IDENT_A), doc(IDENT_B), None, None, salt="s")["verdict"] == "INCOMPLETE"


def test_failures():
    fa = {"ok": False, "error_type": "CorruptedDemoError"}
    r = c.compare(fa, copy.deepcopy(fa), salt="s")
    assert r["verdict"] == "NOT_COMPARABLE" and r["sameFailure"] is True
    assert c.compare(fa, doc(IDENT_B), salt="s")["verdict"] == "DIFFERENT"


def test_reports_carry_no_player_identifiers():
    r = c.compare(doc(IDENT_A), doc(IDENT_B), chain(), chain(), salt="s")
    text = str(r) + c.render_markdown(r, {"engines": {}})
    assert "'steam_id'" not in text and "'name': 'x'" not in text
    assert all(k.startswith("P-") for k in r["summaries"]["A"]["perPlayer"])


def test_fingerprint_ignores_identity_but_not_gameplay():
    fa, fb = c.fingerprint(doc(IDENT_A)), c.fingerprint(doc(IDENT_B))
    assert fa["hotSections"] == fb["hotSections"] and fa["rawAndParse"] == fb["rawAndParse"]
    assert c.fingerprint(doc(IDENT_A, kills=2))["hotSections"] != fa["hotSections"]


def test_different_input_bytes_are_never_compared_as_results():
    a, b = doc(IDENT_A), doc(IDENT_B)
    a["hot"]["demo"] = {"sha256": "a" * 64}
    b["hot"]["demo"] = {"sha256": "b" * 64}
    r = c.compare(a, b, chain(), chain(), salt="s")
    assert r["verdict"] == "NOT_COMPARABLE" and r["sameDemoBytes"] is False


def test_missing_demo_hashes_are_never_the_same_bytes():
    a, b = doc(IDENT_A), doc(IDENT_B)
    a["hot"].pop("demo", None)
    b["hot"].pop("demo", None)
    r = c.compare(a, b, chain(), chain(), salt="s")
    assert r["verdict"] == "NOT_COMPARABLE" and r["sameDemoBytes"] is False
