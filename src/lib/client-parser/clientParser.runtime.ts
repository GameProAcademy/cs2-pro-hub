import { sha256Text, stableClientJson } from "./clientParser.hash";
import { throwIfFatalWasmError } from "./clientParser.errors";
import {
  CLIENT_PARSER_BUILD_IDENTITY,
  CLIENT_PARSER_NAME,
  CLIENT_PARSER_VERSION,
  CLIENT_PLAYER_LIMIT,
  type ClientCapability,
  type ClientParserArtifactProvenance,
  type ClientPlayerInventory,
  type ClientRuntimeSurface,
} from "./clientParser.types";

export const CLIENT_RUNTIME_EXPORT_NAMES = [
  "listGameEvents",
  "parseEvent",
  "parseEvents",
  "parseGrenades",
  "parseGrenadesColumns",
  "parseChatMessages",
  "parseHeader",
  "parsePlayerInfo",
  "parseTicks",
  "listUpdatedFields",
] as const;

/**
 * P1.1: the calls the browser pipeline actually makes. parseEvents (one pass) replaces
 * one parseEvent per event; parseGrenadesColumns (A9.1 export, same ParserInputs as
 * parseGrenades) replaces the row-major table. parsePlayerInfo is not exported by the
 * upstream WASM wrapper: identity stays server-side.
 */
export const CLIENT_REQUIRED_RUNTIME_EXPORTS = [
  "parseHeader",
  "listGameEvents",
  "listUpdatedFields",
  "parseEvents",
  "parseGrenadesColumns",
  "parseTicks",
] as const;

export const CLIENT_WASM_ARTIFACT_DIRECTORY = "/client-parser/demoparser2/0.42.2" as const;
export const CLIENT_WASM_BINDING_URL = "/client-parser/demoparser2/0.42.2/demoparser2.js" as const;
export const CLIENT_WASM_BINARY_URL =
  "/client-parser/demoparser2/0.42.2/demoparser2_bg.wasm" as const;
export const CLIENT_WASM_BINDING_SHA256 =
  "d0df2bb5c774e7e1516057633bc565ffd3fd4ea42bd3a0e535c53af498893cc6" as const;
export const CLIENT_WASM_BINARY_SHA256 =
  "6531cebe395a3d800c1ac92fc7b44148bafc501c3525ad2c7a713ab4eba76013" as const;
export const CLIENT_WASM_BINARY_BYTES = 3_374_735;

export const CLIENT_PARSER_ARTIFACT_PROVENANCE: ClientParserArtifactProvenance = {
  status: "VERIFIED",
  sourceRepository: "https://github.com/LaihoE/demoparser",
  sourceCommit: "dd71c09b32fb7ada7597bd83390a2ec3d3cd3812",
  sourceTag: "v0.42.2",
  buildTool: "wasm-pack 0.13.1 + wasm-bindgen-cli 0.2.100 (pinned, CI)",
  buildTarget: "wasm32-unknown-unknown",
  wasmBindgenTarget: "no-modules",
  buildToolchain: "rustc 1.91.1; cargo --locked; scripts/a91/wasm_patches.py (hermetic)",
  buildCommand:
    "python scripts/client-parser/build_demoparser2_wasm_0422.py (wasm-pack build src/wasm --target no-modules --release --mode no-install -- --locked)",
  artifactSize: CLIENT_WASM_BINARY_BYTES,
  bindingUrl: CLIENT_WASM_BINDING_URL,
  wasmUrl: CLIENT_WASM_BINARY_URL,
  wasmBindingSha256: CLIENT_WASM_BINDING_SHA256,
  wasmBinarySha256: CLIENT_WASM_BINARY_SHA256,
  reason:
    "rebuilt_twice_by_ci_from_pinned_upstream_tag_and_toolchain; committed_bytes_verified_by_p11_wasm_0422_provenance_workflow",
};

export function inspectRuntimeSurface(runtime: Record<string, unknown>): ClientRuntimeSurface {
  const observedExports = CLIENT_RUNTIME_EXPORT_NAMES.filter(
    (name) => typeof runtime[name] === "function",
  );
  return {
    observedExports,
    minimumReady: CLIENT_REQUIRED_RUNTIME_EXPORTS.every((name) => observedExports.includes(name)),
    runtimeSurfaceDigest: sha256Text(
      stableClientJson({
        parserName: CLIENT_PARSER_NAME,
        parserVersion: CLIENT_PARSER_VERSION,
        buildIdentity: CLIENT_PARSER_BUILD_IDENTITY,
        observedExports,
      }),
    ),
  };
}

export function capabilitiesForSurface(surface: ClientRuntimeSurface): ClientCapability[] {
  return CLIENT_RUNTIME_EXPORT_NAMES.map((id) => {
    const available = surface.observedExports.includes(id);
    return {
      id,
      classification: available ? "RAW_ONLY" : "UNAVAILABLE",
      available,
      nullOnly: false,
      reason: available
        ? "observed_client_api_never_grants_canonical_admission"
        : "not_exported_by_loaded_runtime",
      source: "demoparser2-wasm",
      parserName: CLIENT_PARSER_NAME,
      parserVersion: CLIENT_PARSER_VERSION,
    };
  });
}

function rows(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is Record<string, unknown> =>
      Boolean(row) && typeof row === "object" && !Array.isArray(row),
  );
}

function safeString(value: unknown): string | null {
  return typeof value === "string" || typeof value === "number" ? String(value) : null;
}

function safeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function playerInventoryFromRuntime(
  runtime: Record<string, unknown>,
  bytes: Uint8Array,
): ClientPlayerInventory {
  const parser = runtime["parsePlayerInfo"];
  if (typeof parser !== "function")
    return { status: "UNAVAILABLE", identityAuthority: "SERVER", count: null, players: [] };
  try {
    const players = rows(parser(bytes))
      .slice(0, CLIENT_PLAYER_LIMIT)
      .map((row) => ({
        steamId: safeString(row["steamid"] ?? row["steam_id"]),
        name: safeString(row["name"] ?? row["player_name"]),
        internalSlot: safeNumber(row["internal_slot"] ?? row["slot"]),
        userId: safeNumber(row["user_id"] ?? row["userid"]),
        participantId: safeString(row["participant_id"]),
        teamNumber: safeNumber(row["team_number"] ?? row["teamNumber"]),
      }));
    return { status: "AVAILABLE", identityAuthority: "SERVER", count: players.length, players };
  } catch (error) {
    throwIfFatalWasmError(error);
    return { status: "PARSE_FAILED", identityAuthority: "SERVER", count: null, players: [] };
  }
}

export function trustedRuntimeUrl(raw: string | undefined, baseUrl: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, baseUrl);
    const base = new URL(baseUrl);
    if (url.origin !== base.origin || url.protocol !== base.protocol) return null;
    if (url.username || url.password || url.hash) return null;
    return url.href;
  } catch {
    return null;
  }
}
