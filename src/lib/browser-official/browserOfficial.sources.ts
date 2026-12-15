/**
 * The official modules, imported VERBATIM from services/cs2-demo-parser by the bundler,
 * plus the browser shim and runner. Loaded only by the service when the flag is on (dynamic
 * import), so a build with the flag off does not need to ship them in the main bundle.
 * The core re-checks every module against OFFICIAL_MODULE_SHA256 before running it.
 */
import adapter from "../../../services/cs2-demo-parser/adapter.py?raw";
import capabilityCatalog from "../../../services/cs2-demo-parser/capability_catalog.py?raw";
import demoIntegrity from "../../../services/cs2-demo-parser/demo_integrity.py?raw";
import errors from "../../../services/cs2-demo-parser/errors.py?raw";
import forensicAudit from "../../../services/cs2-demo-parser/forensic_audit.py?raw";
import hotPayload from "../../../services/cs2-demo-parser/hot_payload.py?raw";
import parser from "../../../services/cs2-demo-parser/parser.py?raw";
import rawArtifact from "../../../services/cs2-demo-parser/raw_artifact.py?raw";
import rawEvidence from "../../../services/cs2-demo-parser/raw_evidence.py?raw";
import trajectory from "../../../services/cs2-demo-parser/trajectory.py?raw";
import runner from "./python/cs2pro_browser_runner.py?raw";
import shim from "./python/demoparser2/__init__.py?raw";
import type { OfficialSources } from "./browserOfficial.core";

export const OFFICIAL_SOURCES: OfficialSources = {
  modules: {
    "adapter.py": adapter,
    "capability_catalog.py": capabilityCatalog,
    "demo_integrity.py": demoIntegrity,
    "errors.py": errors,
    "forensic_audit.py": forensicAudit,
    "hot_payload.py": hotPayload,
    "parser.py": parser,
    "raw_artifact.py": rawArtifact,
    "raw_evidence.py": rawEvidence,
    "trajectory.py": trajectory,
  },
  shim,
  runner,
};
