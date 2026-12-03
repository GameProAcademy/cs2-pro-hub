/**
 * Browser side of the import environment: reads the real signals once per page load and runs ONE
 * shared handshake with the extension (the existing `detectCompanion` bridge). Every importer
 * surface (Match Importer card, Steam method 2, Gamers Club panel) uses this hook, so they can
 * never disagree about whether the extension is there.
 *
 * Phones and tablets never probe the bridge: there is no extension runtime to answer and the
 * product must not suggest one.
 */
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { detectCompanion, type Companion } from "@/lib/steam/autoimport/companion";

import {
  classifyImportEnvironment,
  shouldProbeBridge,
  type DisplayMode,
  type ImportEnvironment,
} from "./importEnvironment";

interface Snapshot {
  companion: Companion | null | undefined;
}

let snapshot: Snapshot = { companion: undefined };
let probe: Promise<Companion | null> | null = null;
const listeners = new Set<() => void>();
const emit = (next: Snapshot) => {
  snapshot = next;
  listeners.forEach((l) => l());
};

function uaMobile(): boolean | null {
  const data = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  return typeof data?.mobile === "boolean" ? data.mobile : null;
}

function displayModeNow(): DisplayMode | null {
  if (typeof window === "undefined" || !window.matchMedia) return null;
  for (const mode of ["window-controls-overlay", "standalone", "minimal-ui"] as const) {
    if (window.matchMedia(`(display-mode: ${mode})`).matches) return mode;
  }
  return window.matchMedia("(display-mode: browser)").matches ? "browser" : null;
}

/**
 * Runs (once) the handshake with the extension. `force` re-runs it, e.g. after the player says
 * they just installed or enabled it. On phones/tablets it resolves null without messaging.
 */
export function probeExtension(force = false): Promise<Companion | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (probe && !force) return probe;
  if (!shouldProbeBridge(navigator.userAgent, navigator.maxTouchPoints ?? 0, uaMobile())) {
    emit({ companion: null });
    probe = Promise.resolve(null);
    return probe;
  }
  if (force) emit({ companion: undefined });
  probe = detectCompanion().then((c) => {
    emit({ companion: c });
    return c;
  });
  return probe;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
const getSnapshot = () => snapshot;
const serverSnapshot: Snapshot = { companion: undefined };

export interface ImportEnvironmentState extends ImportEnvironment {
  /** The live bridge, when the extension answered. */
  companion: Companion | null | undefined;
  /** Re-run the handshake (after install / enable). */
  recheck: () => void;
}

export function useImportEnvironment(): ImportEnvironmentState {
  const snap = useSyncExternalStore(subscribe, getSnapshot, () => serverSnapshot);
  useEffect(() => {
    void probeExtension();
  }, []);
  return useMemo(() => {
    const isClient = typeof window !== "undefined";
    const env = classifyImportEnvironment({
      userAgent: isClient ? navigator.userAgent : "",
      uaMobile: isClient ? uaMobile() : null,
      maxTouchPoints: isClient ? (navigator.maxTouchPoints ?? 0) : 0,
      displayMode: displayModeNow(),
      iosStandalone:
        isClient && (navigator as Navigator & { standalone?: boolean }).standalone === true,
      bridge: snap.companion === undefined ? "pending" : snap.companion ? "ok" : "none",
    });
    return {
      ...env,
      companion: snap.companion,
      recheck: () => void probeExtension(true),
    };
  }, [snap]);
}
