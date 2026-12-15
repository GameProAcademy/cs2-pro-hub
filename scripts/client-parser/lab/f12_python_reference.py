"""P1.1-F12 laboratory reference: Python demoparser2 0.42.2 list_updated_fields.

Manual tool, not run in CI. Usage: python -I f12_python_reference.py DEMO.dem out.json
"""

import json
import sys
from importlib.metadata import version

from demoparser2 import DemoParser

if version("demoparser2") != "0.42.2":
    raise SystemExit(f"demoparser2 0.42.2 required, found {version('demoparser2')}")
with open(sys.argv[2], "w", encoding="utf-8") as handle:
    json.dump(DemoParser(sys.argv[1]).list_updated_fields(), handle)
