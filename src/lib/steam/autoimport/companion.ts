/**
 * Page-side client of the "CS2 INSIGHTS — Match Importer" browser extension
 * (`extensions/match-importer`; formerly "Steam Companion"). Same-window postMessage only, same origin only.
 *
 * The extension fetches allow-listed Steam/Valve URLs with the player's own Steam session in this
 * browser. Nothing secret crosses this channel: no cookie, no token, no CS2 INSIGHTS credential.
 */

export const COMPANION_NS = "cs2pro-steam-companion";

export type CompanionErrorCode =
  | "NOT_INSTALLED"
  | "TIMEOUT"
  | "URL_NOT_ALLOWED"
  | "UNEXPECTED_REDIRECT"
  | "NETWORK_ERROR"
  | "EXTENSION_ERROR"
  | "REPLAY_EXPIRED"
  | "REPLAY_TOO_LARGE"
  | string;

export class CompanionError extends Error {
  constructor(readonly code: CompanionErrorCode) {
    super(code);
    this.name = "CompanionError";
  }
}

export interface CompanionTextResponse {
  status: number;
  finalUrl: string;
  text: string;
}

export interface Companion {
  version: string;
  fetchText(url: string): Promise<CompanionTextResponse>;
  /** Allow-listed demo file (Valve replay or Gamers Club demo), streamed by the extension. */
  fetchFile(
    url: string,
    onProgress?: (p: { received: number; total: number }) => void,
  ): Promise<Uint8Array>;
  /**
   * FACEIT (extension ≥ 1.1.0): demos the player downloaded themselves on faceit.com in the last
   * 15 minutes. Only an opaque id, the file name and size cross this channel — never the URL.
   */
  faceitOffers?(): Promise<FaceitOffer[]>;
  /** Streams one offered FACEIT demo by id (the extension re-fetches it without cookies). */
  fetchFaceitOffer?(
    offerId: string,
    onProgress?: (p: { received: number; total: number }) => void,
  ): Promise<Uint8Array>;
  /** @deprecated alias of fetchFile (Steam-only name kept for compatibility). */
  fetchReplay(
    url: string,
    onProgress?: (p: { received: number; total: number }) => void,
  ): Promise<Uint8Array>;
}

export interface FaceitOffer {
  offerId: string;
  fileName: string;
  size: number;
  at: number;
}

interface Msg {
  ns?: string;
  dir?: string;
  id?: string;
  ok?: boolean;
  code?: string;
  version?: string;
  status?: number;
  finalUrl?: string;
  text?: string;
  data?: ArrayBuffer;
  received?: number;
  total?: number;
  offers?: unknown;
}

function parseOffers(raw: unknown): FaceitOffer[] {
  if (!Array.isArray(raw)) return [];
  const out: FaceitOffer[] = [];
  for (const o of raw.slice(0, 10)) {
    if (!o || typeof o !== "object") continue;
    const r = o as Record<string, unknown>;
    if (typeof r["offerId"] !== "string" || !/^[a-z0-9-]{8,64}$/i.test(r["offerId"])) continue;
    out.push({
      offerId: r["offerId"],
      fileName: typeof r["fileName"] === "string" ? r["fileName"].slice(0, 120) : "demo",
      size: typeof r["size"] === "number" && r["size"] >= 0 ? r["size"] : 0,
      at: typeof r["at"] === "number" ? r["at"] : 0,
    });
  }
  return out;
}

/** Extension versions that answer the FACEIT ops. */
export function supportsFaceit(version: string): boolean {
  const [maj = 0, min = 0] = version.split(".").map((n) => Number.parseInt(n, 10) || 0);
  return maj > 1 || (maj === 1 && min >= 1);
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function request(
  win: Window,
  op: string,
  payload: Record<string, unknown>,
  timeoutMs: number,
  onProgress?: (m: Msg) => void,
): Promise<Msg> {
  return new Promise((resolve, reject) => {
    const id = newId();
    let timer = setTimeout(() => done(new CompanionError("TIMEOUT")), timeoutMs);
    const listener = (event: MessageEvent) => {
      if (event.source !== win || event.origin !== win.location.origin) return;
      const m = event.data as Msg;
      if (!m || m.ns !== COMPANION_NS || m.id !== id) return;
      if (m.dir === "progress") {
        // Activity keeps a long download alive; silence for `timeoutMs` still fails it.
        clearTimeout(timer);
        timer = setTimeout(() => done(new CompanionError("TIMEOUT")), timeoutMs);
        onProgress?.(m);
        return;
      }
      if (m.dir === "res") done(null, m);
    };
    function done(error: Error | null, m?: Msg) {
      clearTimeout(timer);
      win.removeEventListener("message", listener);
      if (error) reject(error);
      else resolve(m!);
    }
    win.addEventListener("message", listener);
    win.postMessage({ ns: COMPANION_NS, dir: "req", id, op, ...payload }, win.location.origin);
  });
}

/** Resolves the companion when the extension answers, or null when it is not installed. */
export async function detectCompanion(
  win: Window = window,
  timeoutMs = 1_200,
): Promise<Companion | null> {
  let hello: Msg;
  try {
    hello = await request(win, "hello", {}, timeoutMs);
  } catch {
    return null;
  }
  if (!hello.ok) return null;
  async function fetchFile(
    url: string,
    onProgress?: (p: { received: number; total: number }) => void,
  ): Promise<Uint8Array> {
    const r = await request(win, "fetchFile", { url }, 60_000, (m) =>
      onProgress?.({ received: m.received ?? 0, total: m.total ?? 0 }),
    );
    if (!r.ok || !(r.data instanceof ArrayBuffer)) {
      throw new CompanionError(r.code ?? "EXTENSION_ERROR");
    }
    return new Uint8Array(r.data);
  }
  return {
    version: hello.version ?? "?",
    async fetchText(url) {
      const r = await request(win, "fetchText", { url }, 30_000);
      if (!r.ok || typeof r.text !== "string") {
        throw new CompanionError(r.code ?? "EXTENSION_ERROR");
      }
      return { status: r.status ?? 0, finalUrl: r.finalUrl ?? "", text: r.text };
    },
    fetchFile: fetchFile,
    fetchReplay: fetchFile,
    async faceitOffers() {
      const r = await request(win, "faceitOffers", {}, 5_000);
      if (!r.ok) throw new CompanionError(r.code ?? "EXTENSION_ERROR");
      return parseOffers(r.offers);
    },
    async fetchFaceitOffer(offerId, onProgress) {
      const r = await request(win, "fetchFile", { offerId }, 60_000, (m) =>
        onProgress?.({ received: m.received ?? 0, total: m.total ?? 0 }),
      );
      if (!r.ok || !(r.data instanceof ArrayBuffer)) {
        throw new CompanionError(r.code ?? "EXTENSION_ERROR");
      }
      return new Uint8Array(r.data);
    },
  };
}
