"""Offline tests of the privilege gate (run by "Main required gates")."""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import privilege_gate as gate  # noqa: E402

BAD = {
    "GRANT ALL ON public.x TO authenticated;": "RLS does not filter",
    "grant all privileges on table public.x to anon, service_role;": "RLS does not filter",
    "GRANT SELECT, TRUNCATE ON public.x TO authenticated;": "RLS does not filter",
    "GRANT REFERENCES (id) ON public.x TO authenticated;": "RLS does not filter",
    "GRANT TRIGGER ON ALL TABLES IN SCHEMA public TO anon;": "RLS does not filter",
    "GRANT MAINTAIN ON public.x TO PUBLIC;": "RLS does not filter",
    'GRANT ALL ON public.x TO "authenticated";': "RLS does not filter",
    "DO $$ BEGIN EXECUTE format('GRANT ALL ON %I TO authenticated', t); END $$;": "RLS does not filter",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO authenticated;": "default privileges",
    "ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT EXECUTE ON FUNCTIONS TO anon;": "default privileges",
    "GRANT USAGE ON SCHEMA private TO authenticated;": "schema opened",
    "GRANT postgres TO authenticated;": "role membership",
    "GRANT SELECT ON public.x TO authenticated WITH GRANT OPTION;": "grant option",
}
GOOD = [
    "GRANT SELECT, INSERT, UPDATE, DELETE ON public.x TO authenticated;",
    "GRANT ALL ON public.x TO service_role;",
    "GRANT EXECUTE ON FUNCTION public.f(uuid) TO authenticated;",
    "GRANT ALL ON FUNCTION public.f(uuid) TO authenticated;",
    "GRANT USAGE ON SEQUENCE public.s TO authenticated;",
    "REVOKE ALL ON public.x FROM anon, authenticated;",
    "REVOKE GRANT OPTION FOR SELECT ON public.x FROM authenticated;",
    "-- GRANT ALL ON public.x TO authenticated;\nSELECT 1;",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;",
    "GRANT ALL ON public.x TO service_role; GRANT SELECT ON public.x TO authenticated;",
]


class PrivilegeGate(unittest.TestCase):
    def test_dangerous_grants_are_found(self):
        for sql, why in BAD.items():
            with self.subTest(sql):
                self.assertTrue(any(why in p for p in gate.scan_sql(sql)), gate.scan_sql(sql))

    def test_ordinary_grants_pass(self):
        for sql in GOOD:
            with self.subTest(sql):
                self.assertEqual(gate.scan_sql(sql), [])

    def test_repository_is_clean(self):
        self.assertEqual(gate.static_check(), [])

    def test_only_new_migrations_are_read(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "20200101000000_old.sql").write_text("GRANT ALL ON public.x TO anon;")
            self.assertEqual(gate.static_check(Path(d), Path(d) / "none"), [])
            (Path(d) / "20991231000000_new.sql").write_text("GRANT ALL ON public.x TO anon;")
            self.assertEqual(len(gate.static_check(Path(d), Path(d) / "none")), 1)

    def test_rollback_stops_before_it_opens_anything(self):
        """The rollback names the same five tables as the migration and checks the state before the first GRANT."""
        import json
        import re
        text = (gate.ROOT / "docs/database/api-role-privileges/rollback.sql").read_text()
        migration = next(gate.MIGRATIONS.glob("20261224200000_*.sql")).read_text()
        spec = {x["t"] for x in json.loads(re.search(r"\$j\$(.*?)\$j\$", text, re.S)[1])}
        self.assertEqual(spec, set(re.findall(r"'public\.(\w+)'", migration)))
        self.assertLess(text.index("IF problems <> '{}' THEN"), text.index("\n  GRANT "))
        self.assertEqual(len(re.findall(r"^DO ", text, re.M)), 1, "one block: a client that ignores errors cannot go on")
        self.assertIsNone(re.search(r"^(GRANT|ALTER|REVOKE)", text, re.M), "no command outside the block")
        self.assertEqual(text.strip().splitlines()[-1], "COMMIT;")

    def test_exposed_schemas(self):
        ok = ["public", "graphql_public"]
        self.assertEqual(gate.scan_config('[api]\nschemas = ["public", "graphql_public"]', ok), [])
        self.assertEqual(gate.scan_config('# schemas = ["net"]\n', ok), [])
        self.assertEqual(len(gate.scan_config('[api]\nschemas = ["public", "net", "private"]', ok)), 2)

    def test_only_a_local_database_is_accepted(self):
        for url in ("postgresql://example.com:5432/postgres", "postgresql://127.0.0.1.example.com/postgres"):
            with self.assertRaises(SystemExit):
                gate.psql(url, "select 1")


if __name__ == "__main__":
    unittest.main()
