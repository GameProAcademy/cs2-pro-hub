"""Server Parser Lab 1.0 — demo inventory: name, size, SHA-256, magic, structural validity.

Validity uses the official gate (`demo_integrity.validate_demo_structure` of engine A).
Names of demo files are kept as given by the owner; no player data is read.
"""
import hashlib, json, os, sys
engine_a, folder = sys.argv[1], sys.argv[2]
sys.path.insert(0, engine_a)
from demo_integrity import validate_demo_structure  # noqa: E402

def band(n):
    mb = n / 1e6
    for lim, name in ((20, "<20MB"), (50, "20-50MB"), (100, "50-100MB"), (200, "100-200MB"), (300, "200-300MB"), (400, "300-400MB")):
        if mb < lim:
            return name
    return ">400MB"

rows = []
for name in sorted(os.listdir(folder)):
    if not name.endswith(".dem"):
        continue
    p = os.path.join(folder, name)
    h = hashlib.sha256()
    with open(p, "rb") as f:
        magic = f.read(8)
        f.seek(0)
        for c in iter(lambda: f.read(16 << 20), b""):
            h.update(c)
    try:
        validate_demo_structure(p)
        valid, err = True, None
    except Exception as e:  # noqa: BLE001
        valid, err = False, type(e).__name__
    size = os.path.getsize(p)
    rows.append({"name": name, "bytes": size, "band": band(size), "sha256": h.hexdigest(),
                 "magic": magic.decode("latin1"), "structure_valid": valid, "structure_error": err})
json.dump(rows, sys.stdout, indent=1)
