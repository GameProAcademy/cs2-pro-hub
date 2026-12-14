"""Server Parser Lab 1.0 — engine B with its dependency-version gate closed must produce engine A's bytes.
Usage: python version_gate_check.py ENGINE_B_DIR DEMO OUT
"""
import os, sys
from pathlib import Path
engine, demo, out = sys.argv[1:4]
os.chdir(engine); sys.path.insert(0, engine)
import parser as P
P._PROVEN_CACHE[:] = [False]  # as if pandas/numpy/demoparser2 were not the proven versions
import parser_child
parser_child.run(demo, Path(out))
