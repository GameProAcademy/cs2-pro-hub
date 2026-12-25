"""SIMULATED tests of physical-disk identification and of the disconnect proof (a2/autopilot.py).

Everything Windows-specific is simulated: /proc/mounts text from WSL2 and the JSON that the read-only
PowerShell CIM query would return. These tests prove the DECISION LOGIC only. Real detection on the owner's
WSL2 machine is validated separately (A2_AUTOPILOT_USER_GUIDE.md §4.1) and is NOT established here.

Run: python3 -m unittest tools/data-layer-recovery/tests/test_device_identity.py
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "a2"))
import autopilot as ap  # noqa: E402

WSL_MOUNTS = "\n".join(
    f"{L}:\\134 /mnt/{L.lower()} 9p rw,noatime,dirsync,aname=drvfs;path={L}:\\;uid=1000;gid=1000;symlinkroot=/mnt/,"
    "mmap,access=client,msize=65536,trans=fd,rfd=5,wfd=5 0 0" for L in "CDEZG"
) + "\n/dev/sdc / ext4 rw,relatime 0 0\n//nas/backup /mnt/nas cifs rw,vers=3.0 0 0\n"
CLAUDE_VM_MOUNTS = ("none /sessions/x/mnt tmpfs rw 0 0\n"
                    "/run/coworkd/hidefs/oneshot-1/Downloads /sessions/x/mnt/Downloads fuse rw 0 0\n"
                    "/run/coworkd/hidefs/oneshot-1/Backup /sessions/x/mnt/Backup fuse rw 0 0\n")

NVME = {"Index": 0, "SerialNumber": "0025_388B_91B2_3C41.", "Model": "Samsung SSD 980 1TB", "InterfaceType": "SCSI",
        "MediaType": "Fixed hard disk media", "Size": 1000202273280}
SATA = {"Index": 1, "SerialNumber": "WD-WX12A3456789", "Model": "WDC WD20EZAZ", "InterfaceType": "IDE",
        "MediaType": "Fixed hard disk media", "Size": 2000396321280}
USB = {"Index": 2, "SerialNumber": "4C530001231108115143", "Model": "SanDisk Ultra USB Device", "InterfaceType": "USB",
       "MediaType": "Removable Media", "Size": 61530439680}


def logical(letter: str, drive_type: int = 3, provider: str | None = None) -> dict:
    return {"DeviceID": f"{letter}:", "DriveType": drive_type, "ProviderName": provider, "FileSystem": "NTFS",
            "VolumeName": ""}


def runner_for(table: dict[str, dict | Exception | str], cloud_roots: list[str] | None = None):
    """Simulates powershell.exe: answers the CIM query per drive letter."""
    calls: list[str] = []

    def run(cmd: list[str]) -> subprocess.CompletedProcess:
        assert cmd[0] == "powershell.exe" and "-NonInteractive" in cmd, cmd
        script = cmd[-1]
        assert "Remove-" not in script and "Set-" not in script and "Format-Volume" not in script  # read-only query
        letter = script.split("DeviceID='")[1][0]
        calls.append(letter)
        ans = table.get(letter)
        if isinstance(ans, Exception) or ans is None:
            return subprocess.CompletedProcess(cmd, 1, "", "Get-CimInstance : Access denied")
        if isinstance(ans, str):
            return subprocess.CompletedProcess(cmd, 0, ans, "")
        return subprocess.CompletedProcess(cmd, 0, json.dumps({**ans, "cloudRoots": cloud_roots or []}), "")

    run.calls = calls  # type: ignore[attr-defined]
    return run


def classify(d1: str, d2: str, table: dict, mounts: str = WSL_MOUNTS, interop: bool = True, cloud: list | None = None):
    return ap.independence(Path("/mnt/c/Users/T/Downloads/export.dump"), Path(d1), Path(d2), False,
                           runner=runner_for(table, cloud), mounts=ap.parse_mounts(mounts), platform_kind="wsl2",
                           interop=interop)


class SimulatedWindowsDisks(unittest.TestCase):
    def test_two_partitions_of_the_same_disk(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/d/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "D": {"logical": logical("D"), "disks": [NVME]}})
        self.assertEqual(r["result"], "SAME_PHYSICAL_DISK")

    def test_two_distinct_physical_disks(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/d/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "D": {"logical": logical("D"), "disks": [SATA]}})
        self.assertEqual(r["result"], "PHYSICAL_DISTINCT")

    def test_usb_pendrive(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/e/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "E": {"logical": logical("E", 2), "disks": [USB]}})
        self.assertEqual(r["result"], "PHYSICAL_DISTINCT")
        self.assertEqual(r["copy2"]["bus"], "USB")

    def test_full_serial_never_in_the_report(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/e/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "E": {"logical": logical("E", 2), "disks": [USB]}})
        text = json.dumps(r)
        for serial in ("4C530001231108115143", "0025_388B_91B2_3C41", "0025388B91B23C41"):
            self.assertNotIn(serial, text)
        self.assertEqual(len(r["copy2"]["serialDigest"]), 12)

    def test_onedrive_on_the_same_disk_by_windows_environment(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/c/Users/T/OneDrive - Empresa/A2",
                     {"C": {"logical": logical("C"), "disks": [NVME]}},
                     cloud=["C:\\Users\\T\\OneDrive - Empresa"])
        self.assertEqual(r["result"], "CLOUD_SYNC")

    def test_onedrive_by_folder_name_even_on_another_disk(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/d/OneDrive/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                         "D": {"logical": logical("D"), "disks": [SATA]}})
        self.assertEqual(r["result"], "CLOUD_SYNC")

    def test_google_drive_virtual_letter_without_physical_disk(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/g/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "G": {"logical": logical("G"), "disks": []}})
        self.assertEqual(r["result"], "UNKNOWN")

    def test_mapped_network_drive(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/z/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "Z": {"logical": logical("Z", 4, "\\\\nas\\backup"), "disks": []}})
        self.assertEqual(r["result"], "NETWORK_UNVERIFIED")

    def test_cifs_network_mount(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/nas/A2", {"C": {"logical": logical("C"), "disks": [NVME]}})
        self.assertEqual(r["result"], "NETWORK_UNVERIFIED")

    def test_wsl_windows_interop_disabled(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/e/A2", {}, interop=False)
        self.assertEqual(r["result"], "UNKNOWN")
        self.assertIn("interop", r["reason"])

    def test_claude_vm_isolated_mounts(self) -> None:
        run = runner_for({"C": {"logical": logical("C"), "disks": [NVME]}})
        r = ap.independence(Path("/x"), Path("/sessions/x/mnt/Downloads/A2"), Path("/sessions/x/mnt/Backup/A2"),
                            False, runner=run, mounts=ap.parse_mounts(CLAUDE_VM_MOUNTS), platform_kind="linux",
                            interop=True)
        self.assertEqual(r["result"], "UNKNOWN")
        self.assertIn("FUSE", r["reason"])
        self.assertEqual(run.calls, [])  # never guesses from the mount

    def test_missing_serial(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/e/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "E": {"logical": logical("E", 2), "disks": [{**USB, "SerialNumber": ""}]}})
        self.assertEqual(r["result"], "UNKNOWN")

    def test_generic_serials(self) -> None:
        for bad in ("0000_0000_0000_0000_0000_0000_0000_0000.", "To be filled by O.E.M.", "Default string", "None",
                    "FFFFFFFF", "123"):
            r = classify("/mnt/c/A2", "/mnt/e/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                    "E": {"logical": logical("E"), "disks": [{**SATA, "SerialNumber": bad}]}})
            self.assertEqual(r["result"], "UNKNOWN", bad)

    def test_duplicate_serial_on_two_disks(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/d/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "D": {"logical": logical("D"), "disks": [{**SATA, "SerialNumber": NVME["SerialNumber"]}]}})
        self.assertEqual(r["result"], "UNKNOWN")
        self.assertIn("duplicate", r["reason"])

    def test_windows_query_fails(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/e/A2", {"C": {"logical": logical("C"), "disks": [NVME]}, "E": RuntimeError()})
        self.assertEqual(r["result"], "UNKNOWN")

    def test_windows_query_returns_garbage(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/e/A2", {"C": {"logical": logical("C"), "disks": [NVME]}, "E": "not json"})
        self.assertEqual(r["result"], "UNKNOWN")

    def test_spanned_volume_over_two_disks(self) -> None:
        r = classify("/mnt/c/A2", "/mnt/e/A2", {"C": {"logical": logical("C"), "disks": [NVME]},
                                                "E": {"logical": logical("E"), "disks": [SATA, USB]}})
        self.assertEqual(r["result"], "UNKNOWN")

    def test_different_letters_alone_are_never_evidence(self) -> None:
        # Every letter answers, but no valid serial anywhere: different paths/letters must not approve.
        nos = {**SATA, "SerialNumber": None}
        r = classify("/mnt/c/A2", "/mnt/e/A2", {"C": {"logical": logical("C"), "disks": [nos]},
                                                "E": {"logical": logical("E"), "disks": [{**nos, "Index": 3}]}})
        self.assertNotIn(r["result"], ap.APPROVED_INDEPENDENCE)

    def test_query_is_read_only(self) -> None:
        self.assertNotRegex(ap.WINDOWS_DISK_SCRIPT, r"(?i)\b(remove|set|new|format|clear|initialize|mount|dismount)-")


class DisconnectProof(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp())
        self.home = ap.Home(self.tmp / "home")
        self.home.ensure()
        self.dev1, self.dev2 = self.tmp / "disk1", self.tmp / "usb"
        self.dev1.mkdir(); self.dev2.mkdir()
        self.c1, self.c2 = self.dev1 / "x.dump.age", self.dev2 / "x.dump.age"
        self.c1.write_bytes(b"age-encryption.org/v1 one")
        self.c2.write_bytes(b"age-encryption.org/v1 two")
        self.home.record("secure-copies", "NEEDS_OWNER", "", "fp", independence={"result": "UNKNOWN", "reason": "t"},
                         copies=[{"copy": 1, "path": str(self.c1), "ciphertextSha256": ap.sha256_file(self.c1), "decryptTest": "PASS"},
                                 {"copy": 2, "path": str(self.c2), "ciphertextSha256": ap.sha256_file(self.c2), "decryptTest": "PASS"}])

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def unplug(self) -> None:   # simulation of the owner ejecting the device: the folder disappears
        self.dev2.rename(self.tmp / "usb-away")

    def replug(self) -> None:
        (self.tmp / "usb-away").rename(self.dev2)

    def test_proof_passes(self) -> None:
        self.assertEqual(ap.disconnect_proof(self.home, "before")["status"], "NEEDS_OWNER")
        self.unplug()
        self.assertEqual(ap.disconnect_proof(self.home, "unplugged")["status"], "NEEDS_OWNER")
        self.replug()
        r = ap.disconnect_proof(self.home, "reconnected")
        self.assertEqual(r["status"], "DONE")
        cop = self.home.state["steps"]["secure-copies"]
        self.assertEqual(cop["independence"]["result"], "DISCONNECT_PROVEN")
        self.assertEqual(cop["status"], "DONE")
        self.assertTrue(self.c1.exists() and self.c2.exists())  # nothing deleted or moved by the tool

    def test_fails_if_copy2_still_readable(self) -> None:
        ap.disconnect_proof(self.home, "before")
        r = ap.disconnect_proof(self.home, "unplugged")   # owner did not unplug
        self.assertEqual(r["status"], "FAILED")
        self.assertNotEqual(self.home.state["steps"]["secure-copies"]["independence"]["result"], "DISCONNECT_PROVEN")

    def test_fails_if_copy2_changed_after_reconnect(self) -> None:
        ap.disconnect_proof(self.home, "before")
        self.unplug()
        ap.disconnect_proof(self.home, "unplugged")
        self.replug()
        self.c2.write_bytes(b"different")
        self.assertEqual(ap.disconnect_proof(self.home, "reconnected")["status"], "FAILED")

    def test_fails_if_copy1_disappears_with_device2(self) -> None:
        ap.disconnect_proof(self.home, "before")
        self.unplug()
        self.dev1.rename(self.tmp / "disk1-away")   # both copies were on the removed device
        self.assertEqual(ap.disconnect_proof(self.home, "unplugged")["status"], "FAILED")

    def test_phases_cannot_be_skipped(self) -> None:
        self.assertEqual(ap.disconnect_proof(self.home, "reconnected")["status"], "FAILED")
        self.assertEqual(ap.disconnect_proof(self.home, "unplugged")["status"], "FAILED")

    def test_not_applicable_to_same_disk(self) -> None:
        st = self.home.state
        st["steps"]["secure-copies"]["independence"] = {"result": "SAME_PHYSICAL_DISK"}
        ap.save(self.home.state_path, st)
        self.assertEqual(ap.disconnect_proof(self.home, "before")["status"], "BLOCKED")


class SecureCopiesWithUnprovenIndependence(unittest.TestCase):
    def test_copies_kept_but_not_done_until_independence_is_proven(self) -> None:
        tmp = Path(tempfile.mkdtemp())
        try:
            home = ap.Home(tmp / "home"); home.ensure()
            f = tmp / "e.dump"; f.write_bytes(b"PGDMP" + b"x" * 100)
            home.record("inspect-export", "DONE", "", "x", export=str(f), sha256=ap.sha256_file(f), format="custom")
            d1, d2 = tmp / "a", tmp / "b"; d1.mkdir(); d2.mkdir()
            with mock.patch.object(ap, "independence", return_value={"result": "UNKNOWN", "reason": "interop off"}), \
                 mock.patch.object(ap, "encrypt", side_effect=lambda m, r, s, d: d.write_bytes(b"enc")), \
                 mock.patch.object(ap, "decrypt_test", return_value={"decryptTest": "PASS"}):
                r = ap.secure_copies(home, d1, d2, "age", "age1x", "k", False)
            self.assertEqual(r["status"], "NEEDS_OWNER")
            self.assertIn("disconnect-proof", r["message"])
            for k in ("inventory", "inspect-export", "restore", "validate"):
                home.record(k, "DONE", "", "")
            self.assertEqual(ap.verdict(home.state)[0], "BLOCKED")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
