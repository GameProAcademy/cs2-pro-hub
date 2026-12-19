/**
 * MATCH IMPORTER 1.3.0 — the page end of the direct import, without React or server imports, so
 * the packaged-extension E2E harness runs exactly this code. The app wires it in
 * `components/integrations/DirectImportBridge.tsx` (real server functions, confirmation dialog).
 *
 * Module-level on purpose: every CS2 INSIGHTS page mounts its own AppShell, and an import must keep
 * running while the player navigates. Nothing here is aborted by a re-render; only an explicit
 * cancel from the extension aborts a request.
 */
import { COMPANION_NS, detectCompanion, type Companion } from "@/lib/steam/autoimport/companion";

import {
  parseDirectRequest,
  parseListRequest,
  runDirectImport,
  runDirectList,
  type DirectDeps,
  type DirectEvent,
  type DirectImportRequest,
} from "./directImport";

export interface DirectBridgeHooks {
  deps(companion: Companion): DirectDeps;
  /** A request that waited for a sign-in: the player confirms on the page. */
  confirm(req: DirectImportRequest): Promise<boolean>;
  /** After each request (refresh lists, pending actions…). */
  settled?(): void;
}

const SEEN_KEY = "cs2pro.mi.directSeen";
const handled = new Set<string>();
const controllers = new Map<string, AbortController>();
let chain: Promise<void> = Promise.resolve();
let companion: Companion | null = null;
let hooks: DirectBridgeHooks | null = null;
let started = false;

function seen(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
function markSeen(id: string) {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen(), id].slice(-50)));
  } catch {
    /* the in-memory guard still applies */
  }
}

function post(payload: Record<string, unknown>) {
  window.postMessage({ ns: COMPANION_NS, dir: "req", ...payload }, window.location.origin);
}
const emit = (e: DirectEvent) => post({ op: "directEvent", event: e });
const fail = (requestId: string, code: string) =>
  emit({ requestId, key: null, stage: "failed", percent: null, code });

async function ensureCompanion() {
  companion ??= await detectCompanion(window, 2_000);
  return companion;
}

function run(req: DirectImportRequest) {
  chain = chain.then(async () => {
    const h = hooks;
    if (!h) return;
    if (req.resumed && !(await h.confirm(req))) {
      emit({ requestId: req.requestId, key: null, stage: "cancelled", percent: null });
      return;
    }
    emit({ requestId: req.requestId, key: null, stage: "connecting", percent: null });
    const c = await ensureCompanion();
    if (!c) {
      fail(req.requestId, "EXTENSION_NOT_DETECTED");
      return;
    }
    const controller = new AbortController();
    controllers.set(req.requestId, controller);
    try {
      await runDirectImport(req, h.deps(c), emit, controller.signal);
    } catch {
      fail(req.requestId, "IMPORT_ERROR");
    } finally {
      controllers.delete(req.requestId);
      h.settled?.();
    }
  });
}

function onMessage(event: MessageEvent) {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const m = event.data as Record<string, unknown> | null;
  if (!m || m["ns"] !== COMPANION_NS || m["dir"] !== "push") return;
  if (m["op"] === "directImport") {
    const req = parseDirectRequest(m["request"]);
    if (!req) return;
    const duplicate = handled.has(req.requestId) || seen().has(req.requestId);
    post({ op: "directAck", requestId: req.requestId, duplicate });
    if (duplicate) return;
    handled.add(req.requestId);
    markSeen(req.requestId);
    run(req);
  } else if (m["op"] === "directCancel") {
    const id = typeof m["requestId"] === "string" ? m["requestId"] : "";
    controllers.get(id)?.abort();
  } else if (m["op"] === "directList") {
    const req = parseListRequest(m["request"]);
    if (!req || !hooks) return;
    const h = hooks;
    void (async () => {
      const c = await ensureCompanion();
      if (!c) {
        post({
          op: "directListResult",
          listId: req.listId,
          ok: false,
          code: "EXTENSION_NOT_DETECTED",
        });
        return;
      }
      try {
        post({
          op: "directListResult",
          listId: req.listId,
          ...(await runDirectList(req.platform, h.deps(c))),
        });
      } catch {
        post({ op: "directListResult", listId: req.listId, ok: false, code: "LIST_ERROR" });
      }
    })();
  }
}

/**
 * Installs the listener once and tells the extension this tab is a signed-in CS2 INSIGHTS session.
 * Only ever called by the authenticated shell (or the E2E harness).
 */
export function startDirectBridge(next: DirectBridgeHooks): void {
  hooks = next;
  if (typeof window === "undefined") return;
  if (!started) {
    started = true;
    window.addEventListener("message", onMessage);
  }
  post({ op: "appReady" });
}
