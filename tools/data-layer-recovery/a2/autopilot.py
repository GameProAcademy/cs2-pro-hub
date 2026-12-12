#!/usr/bin/env python3
"""CS2 PRO A2 Autopilot: run the A2 real-export drill with as little owner work as possible.

Runs on the OWNER'S machine (Windows + WSL2, Linux or macOS). Standard library only. It never talks to
production: no Lovable, Supabase or Railway credential is read, asked for or accepted, and the
production export never leaves the machine.

    python3 tools/data-layer-recovery/a2/autopilot.py run            # does every safe step it can,
                                                                     # then says exactly what you must do
    python3 tools/data-layer-recovery/a2/autopilot.py status         # where are we?

Commands: doctor, inventory, inspect-export, secure-copies, restore, validate, report, status, run, cleanup.

Design rules
- One home folder (default ~/cs2pro-a2) holds config.json, state.json, inventory/, manifests/,
  runs/<utc>/ and reports/. Nothing in it is ever overwritten: every run gets a new folder.
- Every step records its status in state.json with a fingerprint of its inputs; `run` skips a step that
  is DONE with the same inputs. Statuses: DONE, NEEDS_OWNER, BLOCKED, FAILED, LAB.
- Nothing is ever deleted except: the temporary decrypted file of a copy test (always), and, with
  `cleanup --yes`, the isolated restore container and the restored databases' socket folder. The
  export, the encrypted copies and every report are never deleted by this tool.
- A2 can only be PASS with a real export, two verified copies on different devices, a real restore and
  passing validation. A run on the synthetic laboratory archive is labelled LAB and never counts.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable

HERE = Path(__file__).resolve().parent
DLR = HERE.parent / "dlr.py"
RUN_A2 = HERE / "run_a2.sh"
NEGATIVE = HERE / "negative_tests.sh"
REPO = HERE.parent.parent.parent
TARGET = os.environ.get("DLR_TARGET_NAME", "dlr-a2-target")
STEPS = ("doctor", "inventory", "inspect-export", "secure-copies", "restore", "validate", "report")
EXPORT_PATTERNS = ("*.dump", "*.backup", "*.pgdump", "*.tar", "*.sql", "*.sql.gz", "*.gz", "*.bak")
PRODUCTION_ENV = ("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL", "DATABASE_URL", "DEMO_PIPELINE_BRIDGE_URL",
                  "DEMO_PIPELINE_BRIDGE_SECRET", "PARSER_TOKEN", "LOVABLE_CRON_SECRET")
SUPABASE_PORTS = (54321, 54322, 54323, 54324)
LAB_LABEL = re.compile(r"^(lab|synthetic|ci)\b", re.I)


class AutopilotError(Exception):
    pass


# ----------------------------------------------------------------- small helpers
def now() -> str:
    return _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def stamp() -> str:
    return _dt.datetime.now(_dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fingerprint(*parts: Any) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:16]


def load(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def save(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True))
    tmp.replace(path)


def write_new(path: Path, data: Any) -> None:
    """Evidence is never overwritten."""
    if path.exists():
        raise AutopilotError(f"refusing to overwrite evidence: {path}")
    save(path, data)


def sh(cmd: list[str], timeout: int = 60, env: dict[str, str] | None = None, check: bool = False,
       cwd: Path | None = None) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env, check=check, cwd=cwd)
    except FileNotFoundError as exc:
        return subprocess.CompletedProcess(cmd, 127, "", str(exc))


def which(tool: str) -> str | None:
    return shutil.which(tool)


def dlr(*args: str, timeout: int = 600) -> dict[str, Any]:
    p = sh([sys.executable, str(DLR), *args], timeout=timeout)
    try:
        out = json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {}
    except ValueError:
        out = {"raw": p.stdout[-500:]}
    out["_exit"] = p.returncode
    return out


# ----------------------------------------------------------------- home, config, state
class Home:
    def __init__(self, root: Path):
        self.root = root.expanduser().resolve()
        self.config_path = self.root / "config.json"
        self.state_path = self.root / "state.json"

    def ensure(self) -> None:
        for sub in ("inventory", "manifests", "runs", "reports", "tmp"):
            (self.root / sub).mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.root, 0o700)
        except OSError:
            pass

    @property
    def config(self) -> dict[str, Any]:
        return load(self.config_path, {}) or {}

    def set_config(self, **values: Any) -> dict[str, Any]:
        cfg = self.config
        cfg.update({k: v for k, v in values.items() if v is not None})
        save(self.config_path, cfg)
        return cfg

    @property
    def state(self) -> dict[str, Any]:
        return load(self.state_path, {"steps": {}, "history": []}) or {"steps": {}, "history": []}

    def record(self, step: str, status: str, message: str, fp: str = "", **data: Any) -> dict[str, Any]:
        st = self.state
        entry = {"status": status, "at": now(), "message": message, "inputs": fp, **data}
        st["steps"][step] = entry
        st["history"].append({"step": step, "status": status, "at": entry["at"]})
        st["history"] = st["history"][-200:]
        save(self.state_path, st)
        return entry

    def done(self, step: str, fp: str) -> bool:
        e = self.state["steps"].get(step) or {}
        return e.get("status") in ("DONE", "LAB") and e.get("inputs") == fp


# ----------------------------------------------------------------- doctor
def detect_os() -> dict[str, Any]:
    info: dict[str, Any] = {"system": platform.system(), "release": platform.release(), "machine": platform.machine()}
    try:
        version = Path("/proc/version").read_text().lower()
    except OSError:
        version = ""
    info["wsl"] = "microsoft" in version or "wsl" in version
    info["kind"] = ("wsl2" if info["wsl"] else {"Linux": "linux", "Darwin": "macos", "Windows": "windows"}
                    .get(info["system"], info["system"].lower()))
    return info


def memory_bytes() -> int | None:
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemTotal:"):
                return int(line.split()[1]) * 1024
    except OSError:
        pass
    try:
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (ValueError, OSError, AttributeError):
        return None


def port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.3)
        return s.connect_ex(("127.0.0.1", port)) == 0


def tool_version(cmd: list[str]) -> str | None:
    if not which(cmd[0]):
        return None
    p = sh(cmd, timeout=20)
    text = (p.stdout or p.stderr).strip().splitlines()
    return text[0][:120] if text else "present"


def pristine_containers() -> list[str]:
    if not which("docker"):
        return []
    p = sh(["docker", "ps", "--format", "{{.Names}}"], timeout=20)
    return sorted(n for n in p.stdout.split() if n.startswith("supabase_db_"))


def doctor(home: Home, export_hint: Path | None = None) -> dict[str, Any]:
    os_info = detect_os()
    tools = {
        "python": sys.version.split()[0],
        "docker": tool_version(["docker", "--version"]),
        "dockerCompose": tool_version(["docker", "compose", "version"]) if which("docker") else None,
        "pg_restore": tool_version(["pg_restore", "--version"]),
        "psql": tool_version(["psql", "--version"]),
        "supabase": tool_version(["supabase", "--version"]),
        "age": tool_version(["age", "--version"]),
        "gpg": tool_version(["gpg", "--version"]),
        "git": tool_version(["git", "--version"]),
        "sha256sum": bool(which("sha256sum")),
    }
    docker_daemon = None
    if tools["docker"]:
        p = sh(["docker", "info", "--format", "{{.ServerVersion}}"], timeout=30)
        docker_daemon = p.stdout.strip() if p.returncode == 0 else None
    target_exists = False
    if docker_daemon:
        p = sh(["docker", "ps", "-a", "--format", "{{.Names}}"], timeout=20)
        target_exists = TARGET in p.stdout.split()
    home.ensure()
    du = shutil.disk_usage(home.root)
    export_bytes = None
    if export_hint and export_hint.exists() and export_hint.is_file():
        export_bytes = export_hint.stat().st_size
    repo = {}
    if tools["git"] and (REPO / ".git").exists():
        repo = {"head": sh(["git", "-C", str(REPO), "rev-parse", "--short", "HEAD"]).stdout.strip(),
                "branch": sh(["git", "-C", str(REPO), "rev-parse", "--abbrev-ref", "HEAD"]).stdout.strip(),
                "dirty": bool(sh(["git", "-C", str(REPO), "status", "--porcelain"]).stdout.strip())}
    production_env = [v for v in PRODUCTION_ENV if os.environ.get(v)]
    pg17 = bool(tools["pg_restore"] and re.search(r"\b17\.", tools["pg_restore"]))
    mem = memory_bytes()
    blockers: list[str] = []
    owner: list[str] = []
    if production_env:
        blockers.append(f"variáveis de produção definidas neste terminal: {', '.join(production_env)} (feche o terminal ou use unset)")
    if not docker_daemon:
        owner.append("instalar/abrir o Docker Desktop com integração WSL2 (Windows) ou Docker Engine (Linux/macOS)")
    if not pg17:
        owner.append("instalar o cliente PostgreSQL 17 (pg_restore/psql 17); ver A2_AUTOPILOT_USER_GUIDE.md §2")
    if not tools["supabase"] and not pristine_containers():
        owner.append("instalar o Supabase CLI (apenas local; nenhum projeto remoto é criado)")
    if not (tools["age"] or tools["gpg"]):
        owner.append("instalar age (preferido) ou GPG para as cópias criptografadas")
    need = (export_bytes or 0) * 6 + 5 * 1024 ** 3   # archive + 2 restored copies + copies + images (estimate)
    if du.free < need:
        blockers.append(f"espaço livre insuficiente: {du.free // 1024**3} GB livres, ~{need // 1024**3} GB estimados")
    if mem is not None and mem < 3 * 1024 ** 3:
        owner.append("memória < 3 GB: feche programas ou aumente a memória do WSL2 (.wslconfig)")
    ports = {p: port_in_use(p) for p in SUPABASE_PORTS}
    result = {
        "at": now(), "os": os_info, "tools": tools, "dockerDaemon": docker_daemon,
        "pgRestore17": pg17, "pristineContainers": pristine_containers(), "targetContainerExists": target_exists,
        "diskFreeBytes": du.free, "memoryBytes": mem, "portsInUse": {str(k): v for k, v in ports.items()},
        "repository": repo, "productionEnvSet": production_env, "blockers": blockers, "ownerActions": owner,
        "ready": not blockers and not owner,
    }
    status = "BLOCKED" if blockers else ("NEEDS_OWNER" if owner else "DONE")
    home.record("doctor", status, "; ".join(blockers + owner) or "ambiente pronto", fingerprint(result["tools"]),
                result=result)
    return result


# ----------------------------------------------------------------- inventory
INVENTORY_FILES = ("source-summary.json", "source-objects.csv", "source-rowcounts.csv")


def adopt_inventory(home: Home, src: Path) -> dict[str, Any]:
    """Use an inventory JSON already produced by dlr.py (ingest or inventory). Copied, never moved."""
    inv = load(src)
    if not isinstance(inv, dict) or not inv.get("objects") or not (inv.get("summary") or {}).get("pgmqSequences"):
        raise AutopilotError(f"{src} não é um inventário dlr.py válido (objects e summary.pgmqSequences são obrigatórios)")
    fp = fingerprint(sha256_file(src))
    existing = home.state["steps"].get("inventory") or {}
    if existing.get("status") == "DONE" and existing.get("inputs") == fp and Path(existing["inventory"]).exists():
        return {"status": "DONE", "inventory": existing["inventory"], "skipped": True}
    out = home.root / "inventory" / src.name
    if out.exists() and sha256_file(out) != sha256_file(src):
        raise AutopilotError(f"já existe outro inventário com o nome {out.name}")
    if not out.exists():
        shutil.copy2(src, out)
    entry = home.record("inventory", "DONE", f"{len(inv['objects'])} objetos (adotado)", fp, inventory=str(out),
                        label=inv.get("label"), serverVersion=inv["summary"].get("serverVersion"),
                        readAt=inv["summary"].get("readAt"), objects=len(inv["objects"]))
    return {"status": "DONE", **entry}


def inventory(home: Home, import_dir: Path | None, label: str | None) -> dict[str, Any]:
    home.ensure()
    out_dir = home.root / "inventory"
    if import_dir is not None and import_dir.is_file():
        return adopt_inventory(home, import_dir)
    if import_dir is None:
        queries = out_dir / "queries"
        if not queries.exists():
            queries.mkdir()
            for kind, name in (("summary", "source-summary.sql"), ("objects-rows", "source-objects.sql"),
                               ("rowcounts-rows", "source-rowcounts.sql")):
                p = sh([sys.executable, str(DLR), "compose", kind], timeout=30, check=True)
                (queries / name).write_text(p.stdout)
        msg = ("coloque source-summary.json, source-objects.csv e source-rowcounts.csv (resultado das consultas "
               f"somente leitura em {queries}) numa pasta e rode: autopilot.py inventory --import <pasta>")
        home.record("inventory", "NEEDS_OWNER", msg, "", queries=str(queries))
        return {"status": "NEEDS_OWNER", "message": msg}
    files = {n: import_dir / n for n in INVENTORY_FILES}
    missing = [n for n, p in files.items() if not p.is_file()]
    if missing:
        raise AutopilotError(f"faltam arquivos de inventário em {import_dir}: {', '.join(missing)}")
    fp = fingerprint({n: sha256_file(p) for n, p in files.items()})
    existing = home.state["steps"].get("inventory") or {}
    if existing.get("status") == "DONE" and existing.get("inputs") == fp and Path(existing["inventory"]).exists():
        return {"status": "DONE", "inventory": existing["inventory"], "skipped": True}
    label = label or f"prod-{_dt.datetime.now(_dt.timezone.utc):%Y%m%d}"
    out = out_dir / f"{label}.inventory.json"
    n = 1
    while out.exists():
        out = out_dir / f"{label}-{n}.inventory.json"
        n += 1
    r = dlr("ingest", "--summary", str(files["source-summary.json"]), "--objects", str(files["source-objects.csv"]),
            "--rowcounts", str(files["source-rowcounts.csv"]), "--label", label, "--out", str(out))
    if r.get("_exit") != 0:
        home.record("inventory", "FAILED", str(r.get("error")), fp)
        raise AutopilotError(f"ingest falhou: {r.get('error')}")
    inv = load(out)
    seq = (inv.get("summary") or {}).get("pgmqSequences")
    if not seq:
        home.record("inventory", "FAILED", "inventário sem pgmqSequences", fp)
        raise AutopilotError("inventário sem pgmqSequences: gere de novo com o dlr.py atual")
    entry = home.record("inventory", "DONE", f"{len(inv['objects'])} objetos", fp, inventory=str(out),
                        label=label, serverVersion=inv["summary"].get("serverVersion"),
                        readAt=inv["summary"].get("readAt"), objects=len(inv["objects"]))
    return {"status": "DONE", **entry}


# ----------------------------------------------------------------- inspect-export
def find_exports(search: list[Path]) -> list[Path]:
    found: list[Path] = []
    for base in search:
        if base.is_file():
            found.append(base)
            continue
        if not base.is_dir():
            continue
        if (base / "toc.dat").is_file():
            found.append(base)
            continue
        for pat in EXPORT_PATTERNS:
            found.extend(p for p in base.glob(pat) if p.is_file())
        found.extend(d for d in base.iterdir() if d.is_dir() and (d / "toc.dat").is_file())
    uniq = sorted(set(found), key=lambda p: p.stat().st_mtime, reverse=True)
    return uniq


def inspect_export(home: Home, export: Path | None, label: str | None) -> dict[str, Any]:
    home.ensure()
    cfg = home.config
    if export is None and cfg.get("export"):
        export = Path(cfg["export"])
    if export is None:
        candidates = find_exports([Path.home() / "Downloads", *(Path(p) for p in cfg.get("searchDirs", []))])
        if len(candidates) != 1:
            names = [str(c) for c in candidates[:10]]
            msg = ("nenhum export encontrado em Downloads: gere e baixe o export no painel do Lovable "
                   "(A2_AUTOPILOT_USER_GUIDE.md §3) e rode: autopilot.py inspect-export --export <arquivo>"
                   if not candidates else "vários candidatos; escolha um com --export: " + "; ".join(names))
            home.record("inspect-export", "NEEDS_OWNER", msg, "", candidates=names)
            return {"status": "NEEDS_OWNER", "message": msg, "candidates": names}
        export = candidates[0]
    export = export.expanduser().resolve()
    if not export.exists():
        raise AutopilotError(f"export não encontrado: {export}")
    fmt = dlr("detect-format", "--archive", str(export))
    size = export.stat().st_size if export.is_file() else sum(p.stat().st_size for p in export.rglob("*") if p.is_file())
    digest = sha256_file(export) if export.is_file() else None
    fp = fingerprint(str(export), size, digest)
    label = label or cfg.get("label") or f"prod-export-{_dt.datetime.now(_dt.timezone.utc):%Y%m%d}"
    home.set_config(export=str(export), label=label)
    if fmt.get("format") == "unknown":
        home.record("inspect-export", "BLOCKED", "formato desconhecido; não é um export do PostgreSQL", fp,
                    format="unknown", bytes=size)
        return {"status": "BLOCKED", "format": "unknown"}
    if fmt.get("format") in ("gzip", "plain-sql"):
        msg = (f"formato {fmt['format']}: não restaurável com segurança por pg_restore (um script SQL executaria os "
               "jobs do pg_cron). Se for gzip, descompacte uma cópia (gzip -dk) e inspecione de novo.")
        home.record("inspect-export", "BLOCKED", msg, fp, format=fmt["format"], bytes=size, sha256=digest)
        return {"status": "BLOCKED", "format": fmt["format"], "message": msg}
    manifest = home.root / "manifests" / f"{label}.manifest.json"
    if manifest.exists():
        m = load(manifest, {})
        if (m.get("archive") or {}).get("sha256") != digest:
            raise AutopilotError(f"manifesto {manifest} pertence a outro arquivo (SHA-256 diferente); use outro --label")
    else:
        inv = (home.state["steps"].get("inventory") or {}).get("inventory")
        args = ["archive-manifest", "--archive", str(export), "--out", str(manifest), "--label", label]
        if inv:
            args += ["--source-inventory", inv]
        r = dlr(*args, timeout=3600)
        if r.get("_exit") != 0:
            home.record("inspect-export", "FAILED", str(r.get("error")), fp)
            raise AutopilotError(f"archive-manifest falhou: {r.get('error')}")
    v = dlr("verify-archive", "--archive", str(export), "--manifest", str(manifest), timeout=3600)
    if v.get("_exit") != 0 or not v.get("ok"):
        home.record("inspect-export", "FAILED", f"verificação falhou: {v.get('error')}", fp)
        raise AutopilotError(f"verify-archive falhou: {v.get('error')}")
    status = "LAB" if LAB_LABEL.match(label) else "DONE"
    entry = home.record("inspect-export", status, f"{fmt['format']}, {size} bytes, {v.get('entries')} entradas", fp,
                        export=str(export), manifest=str(manifest), format=fmt["format"], bytes=size,
                        sha256=v.get("sha256"), tocEntries=v.get("entries"), label=label)
    return {"status": status, **entry}


# ----------------------------------------------------------------- physical device identification
# Fail-closed rule: two copies are independent ONLY with positive evidence that they sit on different physical
# disks (valid, distinct disk serial numbers reported by the operating system) or with the owner's disconnect
# proof. Drive letters, mount points, st_dev values and different paths are NEVER evidence: one disk can carry
# several partitions, WSL2 mounts every drive separately, and the Claude desktop VM mounts every connected
# folder on its own FUSE mount. Anything inconclusive is UNKNOWN, which blocks A2.
APPROVED_INDEPENDENCE = ("PHYSICAL_DISTINCT", "DISCONNECT_PROVEN")
CLOUD_SYNC_MARKERS = ("onedrive", "google drive", "googledrive", "my drive", "meu drive", "dropbox", "icloud drive",
                      "iclouddrive", "icloud", "box sync", "mega", "pcloud", "sync.com")
GENERIC_SERIALS = re.compile(r"^(0+|f+|none|null|n/?a|default string|to be filled by o\.?e\.?m\.?|not specified|"
                             r"system serial number|123456789|0123456789abcdef|serial|unknown|[\s_.:-]*)$", re.I)
WINDOWS_DISK_SCRIPT = (
    "$ErrorActionPreference='Stop';"
    "$ld=Get-CimInstance Win32_LogicalDisk -Filter \"DeviceID='{letter}:'\";"
    "if(-not $ld){{throw 'no logical disk'}};"
    "$parts=@(Get-CimAssociatedInstance -InputObject $ld -ResultClassName Win32_DiskPartition);"
    "$disks=@($parts|ForEach-Object{{Get-CimAssociatedInstance -InputObject $_ -ResultClassName Win32_DiskDrive}});"
    "[pscustomobject]@{{logical=($ld|Select-Object DeviceID,DriveType,ProviderName,FileSystem,VolumeName);"
    "disks=@($disks|Select-Object Index,SerialNumber,Model,InterfaceType,MediaType,Size);"
    "cloudRoots=@($env:OneDrive,$env:OneDriveConsumer,$env:OneDriveCommercial)}}|ConvertTo-Json -Depth 4 -Compress"
)

Runner = Callable[[list[str]], subprocess.CompletedProcess]


def _default_runner(cmd: list[str]) -> subprocess.CompletedProcess:
    return sh(cmd, timeout=60)


def parse_mounts(text: str) -> list[dict[str, str]]:
    out = []
    for line in text.splitlines():
        parts = line.split()
        if len(parts) >= 4:
            dec = [x.replace("\\040", " ").replace("\\011", "\t") for x in parts[:4]]
            out.append({"source": dec[0], "mountpoint": dec[1], "fstype": dec[2], "options": dec[3]})
    return out


def read_mounts() -> list[dict[str, str]]:
    try:
        return parse_mounts(Path("/proc/mounts").read_text())
    except OSError:
        return []


def mount_for(path: Path, mounts: list[dict[str, str]]) -> dict[str, str] | None:
    target = str(path)
    best = None
    for m in mounts:
        mp = m["mountpoint"].rstrip("/") or "/"
        if target == mp or target.startswith(mp + "/") or mp == "/":
            if best is None or len(mp) > len(best["mountpoint"].rstrip("/") or "/"):
                best = m
    return best


def is_claude_vm_mount(m: dict[str, str] | None) -> bool:
    return bool(m) and m["fstype"].startswith("fuse") and ("coworkd" in m["source"] or "hidefs" in m["source"])


def windows_drive_of(m: dict[str, str] | None) -> str | None:
    """Drive letter of a WSL drvfs/9p mount (C:\\ on /mnt/c), from the mount source or its path= option."""
    if not m:
        return None
    if m["fstype"] not in ("9p", "drvfs", "v9fs"):
        return None
    for text in (m["source"], m["options"]):
        hit = re.search(r"(?:^|path=)([A-Za-z]):(?:\\|/|;|,|$)", text)
        if hit:
            return hit.group(1).upper()
    return None


def is_unc_mount(m: dict[str, str] | None) -> bool:
    return bool(m) and (m["source"].startswith(("\\\\", "//")) or "path=\\\\" in m["options"]
                        or m["fstype"] in ("cifs", "smb3", "nfs", "nfs4", "sshfs", "fuse.sshfs"))


def wsl_interop_available() -> bool:
    return Path("/proc/sys/fs/binfmt_misc/WSLInterop").exists() or Path("/proc/sys/fs/binfmt_misc/WSLInterop-late").exists()


def valid_serial(serial: Any) -> bool:
    if not isinstance(serial, str):
        return False
    s = serial.strip()
    compact = re.sub(r"[\s_.:-]", "", s)
    if len(compact) < 4 or set(compact.upper()) <= {"0"} or set(compact.upper()) <= {"F"}:
        return False
    return not GENERIC_SERIALS.match(s)


def serial_digest(serial: str) -> str:
    """Shareable reports never carry a full serial number: a short salted-free digest identifies equality only."""
    return hashlib.sha256(re.sub(r"\s+", "", serial).upper().encode()).hexdigest()[:12]


def cloud_sync_hit(path: Path, cloud_roots: list[str] | None = None) -> str | None:
    low = str(path).replace("\\", "/").lower()
    for seg in low.split("/"):
        for marker in CLOUD_SYNC_MARKERS:
            if seg == marker or seg.startswith(marker + " ") or seg.startswith(marker + "-"):
                return marker
    for root in cloud_roots or []:
        if not root:
            continue
        r = root.replace("\\", "/").lower().rstrip("/")
        # C:/Users/x/OneDrive  ->  /mnt/c/users/x/onedrive
        r2 = re.sub(r"^([a-z]):", lambda m: f"/mnt/{m.group(1)}", r)
        if low.startswith(r2 + "/") or low == r2:
            return "onedrive (Windows environment)"
    return None


def identify_destination(path: Path, mounts: list[dict[str, str]] | None = None, runner: Runner | None = None,
                         platform_kind: str | None = None, interop: bool | None = None) -> dict[str, Any]:
    """Physical identity of the disk holding `path`. Never raises; an inconclusive answer is kind=UNKNOWN."""
    runner = runner or _default_runner
    mounts = read_mounts() if mounts is None else mounts
    real = Path(os.path.realpath(path))
    m = mount_for(real, mounts)
    info: dict[str, Any] = {"path": str(path), "mount": m and {"fstype": m["fstype"], "mountpoint": m["mountpoint"]}}
    if is_claude_vm_mount(m):
        return {**info, "kind": "UNKNOWN", "reason": "Claude desktop VM: every connected folder is a separate FUSE "
                "mount, so the physical disk cannot be identified here. Run on the Windows/WSL2 machine."}
    if is_unc_mount(m):
        return {**info, "kind": "NETWORK", "reason": "network file system"}
    kind = platform_kind or detect_os()["kind"]
    letter = windows_drive_of(m)
    if letter:
        if interop is None:
            interop = bool(shutil.which("powershell.exe")) and wsl_interop_available()
        if not interop:
            return {**info, "kind": "UNKNOWN", "drive": letter,
                    "reason": "WSL↔Windows interop is disabled or powershell.exe is not reachable"}
        p = runner(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                    WINDOWS_DISK_SCRIPT.format(letter=letter)])
        if p.returncode != 0:
            return {**info, "kind": "UNKNOWN", "drive": letter, "reason": "Windows query failed: "
                    + ((p.stderr or "").strip().splitlines() or ["no output"])[-1][:160]}
        try:
            data = json.loads(p.stdout)
        except ValueError:
            return {**info, "kind": "UNKNOWN", "drive": letter, "reason": "Windows query returned no JSON"}
        logical = data.get("logical") or {}
        disks = data.get("disks") or []
        if isinstance(disks, dict):
            disks = [disks]
        roots = [r for r in (data.get("cloudRoots") or []) if r]
        cloud = cloud_sync_hit(real, roots)
        base = {**info, "drive": letter, "driveType": logical.get("DriveType"), "fileSystem": logical.get("FileSystem")}
        if logical.get("DriveType") == 4 or logical.get("ProviderName"):
            return {**base, "kind": "NETWORK", "reason": "mapped network drive"}
        if cloud:
            return {**base, "kind": "CLOUD_SYNC", "reason": f"cloud-synchronised folder ({cloud})"}
        if len(disks) != 1:
            return {**base, "kind": "UNKNOWN", "reason": f"volume maps to {len(disks)} physical disks "
                    "(virtual, spanned or cloud drive); cannot prove a single physical disk"}
        d = disks[0]
        if not valid_serial(d.get("SerialNumber")):
            return {**base, "kind": "UNKNOWN", "reason": "disk serial number missing or generic",
                    "model": d.get("Model"), "bus": d.get("InterfaceType")}
        return {**base, "kind": "DISK", "diskIndex": d.get("Index"), "serialDigest": serial_digest(d["SerialNumber"]),
                "model": d.get("Model"), "bus": d.get("InterfaceType"), "mediaType": d.get("MediaType"),
                "sizeBytes": d.get("Size"), "_serial": re.sub(r"\s+", "", d["SerialNumber"]).upper()}
    cloud = cloud_sync_hit(real)
    if cloud:
        return {**info, "kind": "CLOUD_SYNC", "reason": f"cloud-synchronised folder ({cloud})"}
    if kind == "linux" and m and shutil.which("lsblk"):
        src = m["source"]
        if not src.startswith("/dev/"):
            return {**info, "kind": "UNKNOWN", "reason": f"mount source {src!r} is not a block device"}
        p = runner(["lsblk", "-J", "-s", "-o", "NAME,TYPE,SERIAL,MODEL,TRAN,SIZE", src])
        try:
            tree = json.loads(p.stdout)["blockdevices"][0]
        except (ValueError, KeyError, IndexError):
            return {**info, "kind": "UNKNOWN", "reason": "lsblk query failed"}
        disks = []
        stack = [tree]
        while stack:
            node = stack.pop()
            if node.get("type") == "disk":
                disks.append(node)
            stack.extend(node.get("children") or [])
        if len(disks) != 1 or not valid_serial(disks[0].get("serial")):
            return {**info, "kind": "UNKNOWN", "reason": "no single disk with a valid serial number"}
        d = disks[0]
        return {**info, "kind": "DISK", "serialDigest": serial_digest(d["serial"]), "model": d.get("model"),
                "bus": d.get("tran"), "_serial": re.sub(r"\s+", "", d["serial"]).upper()}
    return {**info, "kind": "UNKNOWN", "reason": f"physical disk identification not supported on {kind}"}


def public_identity(ident: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in ident.items() if not k.startswith("_")}


def independence(export: Path, dest1: Path, dest2: Path, attest_offsite: bool, *, runner: Runner | None = None,
                 mounts: list[dict[str, str]] | None = None, platform_kind: str | None = None,
                 interop: bool | None = None) -> dict[str, Any]:
    """Classify the pair of copy destinations. Only PHYSICAL_DISTINCT is an approval; everything else blocks
    (DISCONNECT_PROVEN is set later, only by the owner's disconnect proof)."""
    i1 = identify_destination(dest1, mounts, runner, platform_kind, interop)
    i2 = identify_destination(dest2, mounts, runner, platform_kind, interop)
    out: dict[str, Any] = {"copy1": public_identity(i1), "copy2": public_identity(i2),
                           "ownerAttestation": bool(attest_offsite),
                           "evidenceRule": "distinct valid disk serials, or the owner's disconnect proof; never paths, "
                                           "drive letters or mount points"}
    kinds = {i1["kind"], i2["kind"]}
    if "CLOUD_SYNC" in kinds:
        return {**out, "result": "CLOUD_SYNC",
                "reason": "a cloud-synchronised folder is not an independent physical device"}
    if "NETWORK" in kinds:
        return {**out, "result": "NETWORK_UNVERIFIED",
                "reason": "network storage: run the disconnect proof to show the copy is off this machine"}
    if kinds != {"DISK"}:
        return {**out, "result": "UNKNOWN", "reason": "; ".join(sorted({i.get("reason", "") for i in (i1, i2)
                                                                       if i["kind"] != "DISK"}))}
    if i1["_serial"] == i2["_serial"]:
        if i1.get("diskIndex") is not None and i1.get("diskIndex") != i2.get("diskIndex"):
            return {**out, "result": "UNKNOWN",
                    "reason": "two different disks report the same serial number (duplicate/inconsistent serial)"}
        return {**out, "result": "SAME_PHYSICAL_DISK",
                "reason": "both destinations are on the same physical disk (different partitions or folders)"}
    if i1.get("diskIndex") is not None and i1.get("diskIndex") == i2.get("diskIndex"):
        return {**out, "result": "UNKNOWN", "reason": "same disk index with different serials (inconsistent)"}
    return {**out, "result": "PHYSICAL_DISTINCT", "reason": "different physical disks (distinct valid serial numbers)"}


# ----------------------------------------------------------------- secure-copies
def encrypt(method: str, recipient: str, src: Path, dst: Path) -> None:
    if method == "age":
        flag = "-R" if Path(recipient).is_file() else "-r"
        cmd = ["age", flag, recipient, "-o", str(dst), str(src)]
    else:
        cmd = ["gpg", "--batch", "--yes", "--trust-model", "always", "--recipient", recipient, "--output", str(dst),
               "--encrypt", str(src)]
    p = sh(cmd, timeout=24 * 3600)
    if p.returncode != 0:
        raise AutopilotError(f"criptografia falhou ({method}): {p.stderr.strip()[:200]}")


def decrypt_test(method: str, identity: str | None, enc: Path, expected_sha: str, tmpdir: Path) -> dict[str, Any]:
    """Decrypt to a temporary file, compare the SHA-256, ALWAYS delete the temporary plaintext."""
    if method == "age" and not identity:
        return {"decryptTest": "NEEDS_OWNER", "reason": "a chave privada age fica com o proprietário: "
                "rode secure-copies --identity <arquivo-da-chave> para o teste de decriptação"}
    tmp = tmpdir / f"decrypt-test-{stamp()}.bin"
    try:
        if method == "age":
            cmd = ["age", "-d", "-i", identity, "-o", str(tmp), str(enc)]
        else:
            cmd = ["gpg", "--batch", "--yes", "--output", str(tmp), "--decrypt", str(enc)]
        p = sh(cmd, timeout=24 * 3600)
        if p.returncode != 0:
            return {"decryptTest": "FAILED", "reason": p.stderr.strip()[:200]}
        got = sha256_file(tmp)
        return {"decryptTest": "PASS" if got == expected_sha else "FAILED", "decryptedSha256Matches": got == expected_sha}
    finally:
        if tmp.exists():
            tmp.unlink()   # only the temporary decrypted file; never the export or a copy


def secure_copies(home: Home, dest1: Path | None, dest2: Path | None, method: str | None, recipient: str | None,
                  identity: str | None, attest_offsite: bool) -> dict[str, Any]:
    home.ensure()
    cfg = home.set_config(dest1=str(dest1) if dest1 else None, dest2=str(dest2) if dest2 else None,
                          method=method, recipient=recipient)
    ins = home.state["steps"].get("inspect-export") or {}
    if ins.get("status") not in ("DONE", "LAB"):
        return {"status": "WAITING", "message": "rode inspect-export primeiro"}
    export, sha = Path(ins["export"]), ins["sha256"]
    if not export.is_file():
        home.record("secure-copies", "BLOCKED", "export em formato diretório: compacte com tar antes de copiar", "")
        return {"status": "BLOCKED"}
    method = cfg.get("method") or ("age" if which("age") else "gpg" if which("gpg") else None)
    if not cfg.get("dest1") or not cfg.get("dest2") or not cfg.get("recipient") or not method:
        msg = ("informe os dois destinos e a chave pública: secure-copies --dest1 <pasta no disco do PC> "
               "--dest2 <pasta em OUTRO dispositivo, ex. pendrive/HD externo> --recipient <chave pública age ou arquivo>")
        home.record("secure-copies", "NEEDS_OWNER", msg, "")
        return {"status": "NEEDS_OWNER", "message": msg}
    d1, d2 = Path(cfg["dest1"]).expanduser(), Path(cfg["dest2"]).expanduser()
    for d in (d1, d2):
        if not d.is_dir():
            msg = f"destino não existe ou não está conectado: {d}"
            home.record("secure-copies", "NEEDS_OWNER", msg, "")
            return {"status": "NEEDS_OWNER", "message": msg}
    ind = independence(export, d1, d2, attest_offsite)
    fp = fingerprint(sha, str(d1), str(d2), method, cfg["recipient"])
    if ind["result"] in ("SAME_PHYSICAL_DISK", "CLOUD_SYNC"):
        msg = ("os dois destinos NÃO são dispositivos físicos independentes (" + ind["reason"] + "). Use para --dest2 "
               "um pendrive ou HD externo. Nada foi gravado.")
        home.record("secure-copies", "BLOCKED", msg, fp, independence=ind)
        return {"status": "BLOCKED", "message": msg, "independence": ind}
    copies = []
    suffix = ".age" if method == "age" else ".gpg"
    for idx, d in ((1, d1), (2, d2)):
        enc = d / f"{export.name}{suffix}"
        if not enc.exists():
            encrypt(method, cfg["recipient"], export, enc)
        test = decrypt_test(method, identity, enc, sha, home.root / "tmp")
        copies.append({"copy": idx, "path": str(enc), "bytes": enc.stat().st_size, "ciphertextSha256": sha256_file(enc),
                       **test})
    if all(c["decryptTest"] == "PASS" for c in copies) and ind["result"] not in APPROVED_INDEPENDENCE:
        status, msg = "NEEDS_OWNER", ("2 cópias verificadas, mas a independência física não foi provada ("
                                      + ind["reason"] + "). Faça a prova de desconexão: autopilot.py disconnect-proof "
                                      "--phase before")
    elif all(c["decryptTest"] == "PASS" for c in copies):
        status, msg = ("LAB" if ins.get("status") == "LAB" else "DONE"), "2 cópias criptografadas verificadas"
    elif any(c["decryptTest"] == "FAILED" for c in copies):
        status, msg = "FAILED", "teste de decriptação falhou; NÃO apague o export do Lovable"
    else:
        status, msg = "NEEDS_OWNER", copies[0].get("reason", "teste de decriptação pendente")
    report = {"at": now(), "method": method, "exportSha256": sha, "independence": ind, "copies": copies}
    write_new(home.root / "reports" / f"secure-copies-{stamp()}.json", report)
    home.record("secure-copies", status, msg, fp, **report)
    return {"status": status, "message": msg, **report}


# ----------------------------------------------------------------- disconnect proof (optional, owner-driven)
def _readable_sha(path: Path) -> str | None:
    try:
        return sha256_file(path)
    except OSError:
        return None


def disconnect_proof(home: Home, phase: str) -> dict[str, Any]:
    """Optional, read-only proof that copy 2 lives on a device that is physically separate from copy 1.

    before      -> both copies readable with their recorded hashes; the owner is told to eject ONLY device 2
    unplugged   -> copy 2 must be unreadable while copy 1 still matches its hash
    reconnected -> copy 2 readable again with exactly its recorded hash; copy 1 still matches
    The tool never ejects, unmounts, moves or deletes anything. Any deviation fails the proof (restart at `before`).
    """
    cop = home.state["steps"].get("secure-copies") or {}
    copies = cop.get("copies") or []
    ind = cop.get("independence") or {}
    if len(copies) != 2 or not all(c.get("decryptTest") == "PASS" for c in copies):
        return {"status": "WAITING", "message": "rode secure-copies até as 2 cópias passarem no teste de decriptação"}
    if ind.get("result") in ("SAME_PHYSICAL_DISK", "CLOUD_SYNC"):
        return {"status": "BLOCKED", "message": "destinos não independentes; a prova de desconexão não se aplica"}
    c1, c2 = Path(copies[0]["path"]), Path(copies[1]["path"])
    h1, h2 = copies[0]["ciphertextSha256"], copies[1]["ciphertextSha256"]
    proof = dict(home.state["steps"].get("disconnect-proof") or {})
    phases = dict(proof.get("phases") or {})

    def fail(msg: str) -> dict[str, Any]:
        home.record("disconnect-proof", "FAILED", msg, "", phases=phases)
        return {"status": "FAILED", "message": msg + " Recomece com --phase before."}

    if phase == "before":
        if _readable_sha(c1) != h1 or _readable_sha(c2) != h2:
            return fail("antes da desconexão, uma das cópias não confere com o SHA-256 registrado.")
        phases = {"before": {"at": now(), "copy1Matches": True, "copy2Matches": True}}
        msg = ("OK. Agora, no Windows, use 'Ejetar com segurança' SOMENTE no dispositivo da cópia 2 (" + str(c2.parent)
               + "), desconecte-o fisicamente e rode: autopilot.py disconnect-proof --phase unplugged")
        home.record("disconnect-proof", "NEEDS_OWNER", msg, "", phases=phases)
        return {"status": "NEEDS_OWNER", "message": msg}
    if phase == "unplugged":
        if "before" not in phases:
            return fail("fase 'before' não foi feita.")
        if _readable_sha(c2) is not None:
            return fail("a cópia 2 continua acessível: o destino 2 não está no dispositivo desconectado.")
        if _readable_sha(c1) != h1:
            return fail("a cópia 1 não confere com o SHA-256 registrado com o dispositivo 2 desconectado.")
        phases["unplugged"] = {"at": now(), "copy2Unreadable": True, "copy1Matches": True}
        msg = "OK. Reconecte o dispositivo da cópia 2 e rode: autopilot.py disconnect-proof --phase reconnected"
        home.record("disconnect-proof", "NEEDS_OWNER", msg, "", phases=phases)
        return {"status": "NEEDS_OWNER", "message": msg}
    if phase == "reconnected":
        if "unplugged" not in phases:
            return fail("fase 'unplugged' não foi feita.")
        if _readable_sha(c2) != h2:
            return fail("depois de reconectar, a cópia 2 não confere com o SHA-256 registrado.")
        if _readable_sha(c1) != h1:
            return fail("a cópia 1 não confere com o SHA-256 registrado.")
        phases["reconnected"] = {"at": now(), "copy1Matches": True, "copy2Matches": True}
        new_ind = {**ind, "result": "DISCONNECT_PROVEN", "previousResult": ind.get("result"),
                   "reason": "copy 2 became unreadable while copy 1 stayed intact, and returned with the same hash"}
        report = {"at": now(), "phases": phases, "independence": new_ind}
        write_new(home.root / "reports" / f"disconnect-proof-{stamp()}.json", report)
        home.record("disconnect-proof", "DONE", "prova de desconexão aprovada", "", phases=phases)
        st = home.state
        entry = dict(st["steps"]["secure-copies"])
        entry.update({"independence": new_ind, "at": now(), "message": "2 cópias verificadas; independência física "
                      "provada por desconexão", "status": "LAB" if entry.get("status") == "LAB" else "DONE"})
        st["steps"]["secure-copies"] = entry
        st["history"].append({"step": "secure-copies", "status": entry["status"], "at": entry["at"]})
        save(home.state_path, st)
        return {"status": "DONE", "message": "independência física provada", **report}
    raise AutopilotError(f"fase desconhecida: {phase}")


# ----------------------------------------------------------------- restore
def restore(home: Home, lab: bool) -> dict[str, Any]:
    st = home.state["steps"]
    ins, inv, cop = st.get("inspect-export") or {}, st.get("inventory") or {}, st.get("secure-copies") or {}
    gates = {
        "exportVerified": ins.get("status") in ("DONE", "LAB") and ins.get("format") in ("custom", "tar", "directory"),
        "inventoryValid": inv.get("status") == "DONE" and Path(inv.get("inventory", "/nonexistent")).exists(),
        "twoCopiesVerified": cop.get("status") == "DONE" or (lab and cop.get("status") in ("DONE", "LAB")),
        "dockerAvailable": bool(which("docker")) and sh(["docker", "info"], timeout=30).returncode == 0,
        "pgRestore17": bool(re.search(r"\b17\.", tool_version(["pg_restore", "--version"]) or "")),
        "noProductionEnv": not any(os.environ.get(v) for v in PRODUCTION_ENV),
    }
    if lab:
        gates["twoCopiesVerified"] = True   # LAB runs never count for A2
        if ins.get("status") != "LAB":
            raise AutopilotError("--lab só é aceito com um export de laboratório (label lab-/synthetic-/ci-)")
    src = os.environ.get("DLR_SOURCE_CONTAINER") or (pristine_containers() or [None])[0]
    gates["pristineStack"] = bool(src)
    fp = fingerprint(ins.get("sha256"), inv.get("inputs"), cop.get("inputs"), lab)
    if home.done("restore", fp) and Path((st.get("restore") or {}).get("workdir", "/nonexistent")).exists():
        return {"status": st["restore"]["status"], "skipped": True, **st["restore"]}
    failed = [k for k, v in gates.items() if not v]
    if failed:
        hints = {
            "exportVerified": "rode inspect-export", "inventoryValid": "rode inventory --import <pasta>",
            "twoCopiesVerified": "rode secure-copies (duas cópias verificadas são obrigatórias antes do restore)",
            "dockerAvailable": "abra o Docker Desktop", "pgRestore17": "instale o cliente PostgreSQL 17",
            "noProductionEnv": "remova variáveis de produção do terminal",
            "pristineStack": "rode `supabase init && supabase start` numa pasta VAZIA (stack local, sem dados)",
        }
        msg = "; ".join(hints[k] for k in failed)
        home.record("restore", "NEEDS_OWNER", msg, fp, gates=gates)
        return {"status": "NEEDS_OWNER", "gates": gates, "message": msg}
    if TARGET in sh(["docker", "ps", "-a", "--format", "{{.Names}}"], timeout=20).stdout.split():
        msg = f"o contêiner {TARGET} de um restore anterior ainda existe: rode `autopilot.py cleanup --yes` primeiro"
        home.record("restore", "NEEDS_OWNER", msg, fp, gates=gates)
        return {"status": "NEEDS_OWNER", "message": msg}
    work = home.root / "runs" / f"run-{stamp()}"
    env = {k: v for k, v in os.environ.items() if k != "PGPASSWORD"}
    env["DLR_SOURCE_CONTAINER"] = src
    log = home.root / "runs" / f"{work.name}.log"
    with log.open("w") as fh:
        p = subprocess.run(["bash", str(RUN_A2), ins["export"], ins["manifest"], inv["inventory"], str(work)],
                           stdout=fh, stderr=subprocess.STDOUT, env=env, timeout=24 * 3600)
    summary = load(work / "shareable" / "a2-summary.json", {}) or {}
    status = "LAB" if lab else ("DONE" if p.returncode == 0 and summary.get("verdict") else "FAILED")
    entry = home.record("restore", status, str(summary.get("verdict", f"run_a2.sh saiu com {p.returncode}")), fp,
                        workdir=str(work), log=str(log), exit=p.returncode, verdict=summary.get("verdict"),
                        failedChecks=summary.get("failedChecks"), gates=gates)
    return {"status": status, **entry}


# ----------------------------------------------------------------- validate (auth, storage, negatives)
AUTH_QUERIES = {
    "users": "select count(*) from auth.users",
    "usersConfirmed": "select count(*) from auth.users where email_confirmed_at is not null",
    "usersWithPasswordHash": "select count(*) from auth.users where encrypted_password is not null and encrypted_password <> ''",
    "usersDeleted": "select count(*) from auth.users where deleted_at is not null",
    "usersAnonymous": "select count(*) from auth.users where is_anonymous",
    "identitiesByProvider": "select coalesce(json_object_agg(provider, n), '{}') from (select provider, count(*) n from auth.identities group by 1) t",
    "identitiesWithoutUser": "select count(*) from auth.identities i where not exists (select 1 from auth.users u where u.id = i.user_id)",
    "sessions": "select count(*) from auth.sessions",
    "refreshTokensActive": "select count(*) from auth.refresh_tokens where not revoked",
    "mfaFactorsByType": "select coalesce(json_object_agg(factor_type || ':' || status, n), '{}') from (select factor_type::text, status::text, count(*) n from auth.mfa_factors group by 1, 2) t",
    "oneTimeTokens": "select count(*) from auth.one_time_tokens",
    "ssoProviders": "select count(*) from auth.sso_providers",
    "authSchemaVersion": "select max(version) from auth.schema_migrations",
}
STORAGE_QUERIES = {
    "buckets": "select coalesce(json_agg(json_build_object('id', id, 'public', public, 'fileSizeLimit', file_size_limit, 'allowedMimeTypes', allowed_mime_types) order by id), '[]') from storage.buckets",
    "objectsByBucket": "select coalesce(json_object_agg(bucket_id, json_build_object('objects', n, 'bytes', b, 'withoutSize', ns)), '{}') from (select bucket_id, count(*) n, coalesce(sum((metadata->>'size')::bigint), 0) b, count(*) filter (where metadata->>'size' is null) ns from storage.objects group by 1) t",
    "objectsWithoutBucket": "select count(*) from storage.objects o where not exists (select 1 from storage.buckets b where b.id = o.bucket_id)",
    "policiesOnObjects": "select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'",
    "policyDefinitionsSha256": "select md5(coalesce(string_agg(policyname || cmd || coalesce(qual, '') || coalesce(with_check, ''), '|' order by policyname), ''))  from pg_policies where schemaname = 'storage'",
    "storageMigrationMax": "select max(id) from storage.migrations",
}
# Not stored in the database, so no export can carry them (must be recorded from the panel by the owner):
AUTH_NOT_IN_EXPORT = ("SMTP/e-mail templates", "Site URL and redirect URL allow-list", "provider settings",
                      "auth hooks configuration", "JWT secret / signing keys", "rate limits", "MFA settings")
STORAGE_NOT_IN_EXPORT = ("object FILE BYTES (the export has only storage.objects metadata)", "CDN / image settings")


def run_queries(sock: Path, db: str, queries: dict[str, str]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, sql in queries.items():
        p = sh(["psql", "-X", "-Atq", "-h", str(sock), "-U", "supabase_admin", "-d", db, "-c", sql], timeout=300,
               env={**os.environ, "PGPASSWORD": "postgres"})
        if p.returncode != 0:
            out[key] = {"unavailable": p.stderr.strip().splitlines()[-1][:160] if p.stderr.strip() else "error"}
            continue
        v = p.stdout.strip()
        try:
            out[key] = json.loads(v)
        except ValueError:
            out[key] = v
    return out


def compare_with_source(audit: dict[str, Any], inv: dict[str, Any]) -> list[dict[str, Any]]:
    """Auth/Storage counts of the restored copy against the production inventory's row counts."""
    rows = inv.get("rowcounts") or {}
    pairs = [("auth.users", audit["auth"].get("users")), ("auth.sessions", audit["auth"].get("sessions")),
             ("storage.buckets", len(audit["storage"]["buckets"]) if isinstance(audit["storage"].get("buckets"), list) else None)]
    obj = audit["storage"].get("objectsByBucket")
    if isinstance(obj, dict):
        pairs.append(("storage.objects", sum(int(v.get("objects", 0)) for v in obj.values())))
    findings = []
    for rel, restored in pairs:
        if rel not in rows or restored is None:
            continue
        try:
            restored = int(restored)
        except (TypeError, ValueError):
            continue
        if int(rows[rel]) != restored:
            findings.append({"class": "data", "relation": rel, "source": int(rows[rel]), "restored": restored})
    return findings


def validate(home: Home, lab: bool) -> dict[str, Any]:
    r = home.state["steps"].get("restore") or {}
    if r.get("status") not in ("DONE", "LAB"):
        return {"status": "WAITING", "message": "restore ainda não foi feito"}
    work = Path(r["workdir"])
    fp = fingerprint(r.get("inputs"), r.get("workdir"))
    if home.done("validate", fp):
        return {"status": "DONE", "skipped": True}
    sock = work / "sock"
    audit: dict[str, Any] = {"at": now(), "auth": run_queries(sock, "recovery", AUTH_QUERIES),
                             "storage": run_queries(sock, "recovery", STORAGE_QUERIES),
                             "authNotInExport": AUTH_NOT_IN_EXPORT, "storageNotInExport": STORAGE_NOT_IN_EXPORT}
    inv = load(Path((home.state["steps"].get("inventory") or {}).get("inventory", "/nonexistent")), {}) or {}
    audit["divergences"] = compare_with_source(audit, inv)
    audit["missingEvidence"] = [k for k, v in {**audit["auth"], **audit["storage"]}.items()
                                if isinstance(v, dict) and "unavailable" in v]
    write_new(work / "shareable" / "auth-storage-audit.json", audit)
    neg = home.root / "runs" / f"{work.name}-negative"
    ins, invs = home.state["steps"]["inspect-export"], home.state["steps"]["inventory"]
    with (home.root / "runs" / f"{neg.name}.log").open("w") as fh:
        subprocess.run(["bash", str(NEGATIVE), ins["export"], ins["manifest"], invs["inventory"], str(work), str(neg)],
                       stdout=fh, stderr=subprocess.STDOUT, timeout=24 * 3600,
                       env={k: v for k, v in os.environ.items() if k != "PGPASSWORD"})
    negative = load(neg / "negative-tests.json", {}) or {}
    neg_pass = bool(negative) and all(v.get("pass") for v in negative.values())
    shareable = sorted((work / "shareable").glob("*.json"))
    scan = dlr("scan-reports", *map(str, shareable))
    summary = load(work / "shareable" / "a2-summary.json", {}) or {}
    checks = dict(summary.get("checks") or {})
    checks.update({"authAudited": not any(k in audit["missingEvidence"] for k in ("users", "identitiesByProvider")),
                   "storageAudited": "buckets" not in audit["missingEvidence"],
                   "noAuthStorageDivergence": not audit["divergences"],
                   "negativeTestsPass": neg_pass, "shareableScanPass": scan.get("result") == "PASS"})
    ok = all(checks.values())
    status = "LAB" if lab or r.get("status") == "LAB" else ("DONE" if ok else "FAILED")
    entry = home.record("validate", status, "todas as verificações passaram" if ok else
                        "falhou: " + ", ".join(k for k, v in checks.items() if not v), fp, checks=checks,
                        negativeTests={"total": len(negative), "passed": sum(1 for v in negative.values() if v.get("pass"))},
                        scan=scan.get("result"))
    return {"status": status, **entry}


# ----------------------------------------------------------------- verdict, report, status
def verdict(state: dict[str, Any]) -> tuple[str, list[str]]:
    s = state["steps"]
    need = {"inventory": "DONE", "inspect-export": "DONE", "secure-copies": "DONE", "restore": "DONE", "validate": "DONE"}
    missing = [k for k, v in need.items() if (s.get(k) or {}).get("status") != v]
    cop = (s.get("secure-copies") or {}).get("independence") or {}
    if not missing and cop.get("result") not in APPROVED_INDEPENDENCE:
        missing.append("secure-copies (independência física não provada)")
    if any((s.get(k) or {}).get("status") == "LAB" for k in need):
        return "LAB (synthetic archive: never counts for A2)", missing
    return ("PASS" if not missing else "BLOCKED"), missing


def report(home: Home) -> dict[str, Any]:
    st = home.state
    v, missing = verdict(st)
    steps = {k: {kk: vv for kk, vv in (st["steps"].get(k) or {}).items()
                 if kk in ("status", "at", "message", "format", "bytes", "sha256", "tocEntries", "verdict", "failedChecks",
                           "checks", "negativeTests", "scan", "independence", "label", "objects", "serverVersion", "readAt")}
             for k in STEPS}
    rep = {"schema": "cs2pro.a2-autopilot-report/1", "at": now(), "a2": v, "notDone": missing, "steps": steps}
    out = home.root / "reports" / f"a2-autopilot-report-{stamp()}.json"
    write_new(out, rep)
    scan = dlr("scan-reports", str(out))
    rep["scan"] = scan.get("result")
    home.record("report", "DONE", f"A2 = {v}", "", report=str(out), scan=scan.get("result"))
    return {"report": str(out), **rep}


NEXT_HINT = {
    "doctor": "autopilot.py doctor", "inventory": "autopilot.py inventory --import <pasta>",
    "inspect-export": "autopilot.py inspect-export --export <arquivo>", "secure-copies": "autopilot.py secure-copies ...",
    "restore": "autopilot.py restore", "validate": "autopilot.py validate", "report": "autopilot.py report",
}


def status(home: Home) -> dict[str, Any]:
    st = home.state
    v, missing = verdict(st)
    rows = {k: (st["steps"].get(k) or {}).get("status", "PENDING") for k in STEPS}
    nxt = next(((k, (st["steps"].get(k) or {}).get("message", NEXT_HINT[k])) for k in STEPS
                if rows[k] not in ("DONE", "LAB")), None)
    return {"home": str(home.root), "a2": v, "steps": rows, "next": nxt and {"step": nxt[0], "do": nxt[1]}}


# ----------------------------------------------------------------- run, cleanup
def run(home: Home, args: argparse.Namespace) -> dict[str, Any]:
    trail: list[dict[str, Any]] = []

    def step(name: str, fn: Callable[[], dict[str, Any]]) -> bool:
        try:
            r = fn()
        except AutopilotError as exc:
            home.record(name, "FAILED", str(exc), "")
            r = {"status": "FAILED", "message": str(exc)}
        trail.append({"step": name, "status": r.get("status"), "message": r.get("message", "")})
        return r.get("status") in ("DONE", "LAB")

    doc = doctor(home, Path(args.export) if args.export else None)
    trail.append({"step": "doctor", "status": home.state["steps"]["doctor"]["status"],
                  "message": home.state["steps"]["doctor"]["message"]})
    if doc["blockers"]:
        return {"stoppedAt": "doctor", "trail": trail, **status(home)}
    # Independent of the machine's tooling, these steps only need Python:
    inv_ok = step("inventory", lambda: inventory(home, Path(args.inventory_dir) if args.inventory_dir else
                                                 (Path(home.config["inventoryDir"]) if home.config.get("inventoryDir") else None),
                                                 None))
    if args.inventory_dir:
        home.set_config(inventoryDir=args.inventory_dir)
    exp_ok = step("inspect-export", lambda: inspect_export(home, Path(args.export) if args.export else None, args.label))
    cop_ok = exp_ok and step("secure-copies", lambda: secure_copies(
        home, Path(args.dest1) if args.dest1 else None, Path(args.dest2) if args.dest2 else None, args.method,
        args.recipient, args.identity, args.attest_offsite))
    if inv_ok and exp_ok and (cop_ok or args.lab):
        if step("restore", lambda: restore(home, args.lab)):
            step("validate", lambda: validate(home, args.lab))
    report(home)
    return {"trail": trail, **status(home)}


def cleanup(home: Home, yes: bool) -> dict[str, Any]:
    """Removes ONLY the isolated restore container and the socket folders. Never the export, copies or reports."""
    plan = {"container": TARGET, "removeSocketDirs": [str(p) for p in (home.root / "runs").glob("run-*/sock")],
            "removeTmp": [str(p) for p in (home.root / "tmp").glob("decrypt-test-*")],
            "neverTouched": ["export", "encrypted copies", "manifests", "inventory", "reports", "runs/*/shareable"]}
    if not yes:
        return {"dryRun": True, **plan, "message": "repita com --yes para remover o contêiner isolado"}
    if which("docker"):
        sh(["docker", "rm", "-f", TARGET], timeout=120)
    for d in plan["removeSocketDirs"]:
        shutil.rmtree(d, ignore_errors=True)
    for f in plan["removeTmp"]:
        Path(f).unlink(missing_ok=True)
    home.record("cleanup", "DONE", "contêiner isolado removido; evidências preservadas", "")
    return {"dryRun": False, **plan}


# ----------------------------------------------------------------- CLI
def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--home", default=os.environ.get("A2_HOME", str(Path.home() / "cs2pro-a2")))
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("doctor").add_argument("--export")
    i = sub.add_parser("inventory"); i.add_argument("--label")
    i.add_argument("--import", dest="import_dir", help="folder with the 3 query results, or an inventory .json")
    e = sub.add_parser("inspect-export"); e.add_argument("--export"); e.add_argument("--label")
    c = sub.add_parser("secure-copies")
    for a in ("--dest1", "--dest2", "--recipient", "--identity"):
        c.add_argument(a)
    c.add_argument("--method", choices=["age", "gpg"]); c.add_argument("--attest-offsite", action="store_true")
    sub.add_parser("restore").add_argument("--lab", action="store_true")
    sub.add_parser("validate").add_argument("--lab", action="store_true")
    sub.add_parser("report")
    sub.add_parser("status")
    r = sub.add_parser("run")
    for a in ("--export", "--label", "--inventory-dir", "--dest1", "--dest2", "--recipient", "--identity"):
        r.add_argument(a)
    r.add_argument("--method", choices=["age", "gpg"]); r.add_argument("--attest-offsite", action="store_true")
    r.add_argument("--lab", action="store_true")
    sub.add_parser("cleanup").add_argument("--yes", action="store_true")
    sub.add_parser("disconnect-proof").add_argument("--phase", required=True, choices=["before", "unplugged", "reconnected"])
    sub.add_parser("identify-device", help="read-only: show the physical disk identity of a folder").add_argument("path")
    args = p.parse_args(argv)
    home = Home(Path(args.home))
    home.ensure()
    try:
        if args.cmd == "doctor":
            out = doctor(home, Path(args.export) if args.export else None)
        elif args.cmd == "inventory":
            out = inventory(home, Path(args.import_dir) if args.import_dir else None, args.label)
        elif args.cmd == "inspect-export":
            out = inspect_export(home, Path(args.export) if args.export else None, args.label)
        elif args.cmd == "secure-copies":
            out = secure_copies(home, Path(args.dest1) if args.dest1 else None, Path(args.dest2) if args.dest2 else None,
                                args.method, args.recipient, args.identity, args.attest_offsite)
        elif args.cmd == "restore":
            out = restore(home, args.lab)
        elif args.cmd == "validate":
            out = validate(home, args.lab)
        elif args.cmd == "report":
            out = report(home)
        elif args.cmd == "status":
            out = status(home)
        elif args.cmd == "disconnect-proof":
            out = disconnect_proof(home, args.phase)
        elif args.cmd == "identify-device":
            out = public_identity(identify_destination(Path(args.path)))
        elif args.cmd == "run":
            out = run(home, args)
        else:
            out = cleanup(home, args.yes)
    except AutopilotError as exc:
        print(json.dumps({"ok": False, "command": args.cmd, "error": str(exc)}, ensure_ascii=False))
        return 1
    print(json.dumps(out, indent=1, sort_keys=True, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
