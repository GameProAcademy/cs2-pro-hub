"""The two ownership functions stay one rule. Runs offline inside "Main required gates" (unittest discover)."""
import importlib.util
import json
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("ownership_gate", Path(__file__).with_name("ownership_gate.py"))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


class OwnershipGate(unittest.TestCase):
    def setUp(self):
        self.found = gate.load()
        self.contract = json.loads(gate.CONTRACT.read_text(encoding="utf-8"))

    def test_repository_holds_the_reviewed_pair(self):
        self.assertEqual(gate.check(self.found, self.contract, gate.writers(gate.migrations())), [])

    def test_every_one_sided_change_is_refused_even_with_an_edited_contract(self):
        cases = [m for m in gate.mutations(self.found) if not m[0].startswith("both")]
        self.assertGreaterEqual(len(cases), 6)
        for name, owns, helper in cases:
            with self.subTest(name):
                changed = {gate.OWNS: owns, gate.HELPER: helper}
                self.assertNotEqual(changed, self.found)
                self.assertTrue(gate.check(changed, self.contract))
                edited = dict(self.contract, revisions=self.contract["revisions"]
                              + [{"owns": gate.digest(owns), "helper": gate.digest(helper)}])
                self.assertTrue(gate.check(changed, edited))

    def test_a_change_of_both_needs_a_reviewed_revision_and_then_passes(self):
        both = {gate.OWNS: self.found[gate.OWNS].replace("OR EXISTS", "OR  EXISTS").replace("SELECT 1", "SELECT 2"),
                gate.HELPER: self.found[gate.HELPER].replace("ROWS 50", "ROWS 60")}
        self.assertTrue(gate.check(both, self.contract))
        edited = dict(self.contract, revisions=self.contract["revisions"]
                      + [{"owns": gate.digest(both[gate.OWNS]), "helper": gate.digest(both[gate.HELPER])}])
        self.assertEqual(gate.check(both, edited), [])

    def test_new_migrations_that_touch_a_function_are_refused_until_listed(self):
        for sql in (
            "CREATE OR REPLACE FUNCTION public.owns_canonical_match(_match_id uuid) RETURNS boolean LANGUAGE sql AS $$ select true $$;",
            "create or replace function owns_canonical_match(_m uuid) returns boolean language sql as $$ select true $$;",
            "ALTER FUNCTION public.owns_canonical_match(uuid) SECURITY INVOKER;",
            "DROP FUNCTION private.caller_canonical_match_ids();",
            "DO $$ DECLARE f regprocedure := 'public.owns_canonical_match(uuid)'::regprocedure; BEGIN END $$;",
            "SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname = 'owns_canonical_match';",
            "CREATE FUNCTION private.caller_canonical_match_ids() RETURNS SETOF uuid LANGUAGE sql AS $$ select null::uuid $$;",
        ):
            with self.subTest(sql):
                touched = gate.writers(gate.migrations() + [("29990101000000_new.sql", sql)])
                self.assertTrue(any("29990101000000_new.sql" in p for p in gate.check(self.found, self.contract, touched)))

    def test_calls_and_comments_are_not_changes(self):
        for sql in (
            "CREATE POLICY p ON public.t FOR SELECT TO authenticated USING (public.owns_canonical_match(match_id));",
            "CREATE POLICY p ON public.t FOR SELECT TO authenticated USING (is_staff(auth.uid()) OR owns_canonical_match(t.match_id));",
            "ALTER POLICY p ON public.t USING (match_id IN (SELECT private.caller_canonical_match_ids()));",
            "-- owns_canonical_match changed in D19\nSELECT 1;",
        ):
            with self.subTest(sql):
                self.assertEqual(gate.writers([("x.sql", sql)]), {"owns": set(), "helper": set()})

    def test_comments_and_layout_do_not_change_the_digest_but_attributes_do(self):
        text = self.found[gate.OWNS]
        self.assertEqual(gate.digest(text), gate.digest(text.replace("CREATE FUNCTION", "CREATE OR REPLACE FUNCTION").replace("-- D19", "-- d")))
        self.assertNotEqual(gate.digest(text), gate.digest(text.replace("SECURITY DEFINER", "")))

    def test_a_remote_database_is_refused(self):
        with self.assertRaises(gate.GateError):
            gate.compare_migrated(self.found, "postgresql://u:p@db.example.com:5432/postgres")


if __name__ == "__main__":
    unittest.main()
