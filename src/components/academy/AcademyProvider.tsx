/**
 * GUIDED ACADEMY — the engine. Holds which tutorial is running and at which step, navigates to
 * the step's route, and renders the overlay. Progress and "done" marks live in localStorage
 * (UX preferences only, never authorization: tutorials unlock nothing).
 */
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { TutorialOverlay } from "@/components/academy/TutorialOverlay";
import { getTutorial, resumeIndex, type TutorialDefinition } from "@/lib/academy/registry";
import { emitOnboardingEvent } from "@/lib/onboarding/events";

const STORE = "cs2pro.academy.v1";
const AUTOSTART = "cs2pro.academy.autostart";

export interface AcademyStore {
  completed: Record<string, number>;
  progress: Record<string, { version: number; step: number }>;
}

export function readAcademyStore(): AcademyStore {
  if (typeof window === "undefined") return { completed: {}, progress: {} };
  try {
    const v = JSON.parse(window.localStorage.getItem(STORE) ?? "null") as AcademyStore | null;
    return { completed: v?.completed ?? {}, progress: v?.progress ?? {} };
  } catch {
    return { completed: {}, progress: {} };
  }
}
function writeAcademyStore(s: AcademyStore) {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    // Private mode: tutorials still run, progress is just not remembered.
  }
}

/** Called by the activation celebration: the next authenticated page starts this tutorial. */
export function requestAcademyAutostart(id: string) {
  try {
    window.sessionStorage.setItem(AUTOSTART, id);
  } catch {
    // ignore
  }
  // The provider is usually already mounted (same layout): tell it directly too.
  window.dispatchEvent(new Event(AUTOSTART_EVENT));
}
const AUTOSTART_EVENT = "cs2pro:academy-autostart";

interface Running {
  tutorial: TutorialDefinition;
  index: number;
}

interface AcademyApi {
  running: Running | null;
  store: AcademyStore;
  start: (id: string, opts?: { fromStart?: boolean }) => void;
  next: () => void;
  prev: () => void;
  stop: (reason: "abandoned" | "completed") => void;
  reset: (id: string) => void;
}

const Ctx = createContext<AcademyApi | null>(null);

export function useAcademy(): AcademyApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAcademy outside AcademyProvider");
  return v;
}

export function AcademyProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [running, setRunning] = useState<Running | null>(null);
  const [store, setStore] = useState<AcademyStore>(() => readAcademyStore());

  const save = useCallback((fn: (s: AcademyStore) => AcademyStore) => {
    setStore((prev) => {
      const next = fn(prev);
      writeAcademyStore(next);
      return next;
    });
  }, []);

  const start = useCallback((id: string, opts?: { fromStart?: boolean }) => {
    const tutorial = getTutorial(id);
    if (!tutorial) return;
    const index = opts?.fromStart ? 0 : resumeIndex(tutorial, readAcademyStore().progress[id]);
    setRunning({ tutorial, index });
    emitOnboardingEvent("tutorial_started", { tutorialId: id, stepIndex: index });
  }, []);

  const stop = useCallback(
    (reason: "abandoned" | "completed") => {
      setRunning((r) => {
        if (!r) return null;
        const { tutorial, index } = r;
        save((s) => {
          const progress = { ...s.progress };
          if (reason === "completed") delete progress[tutorial.id];
          else progress[tutorial.id] = { version: tutorial.version, step: index };
          return {
            completed:
              reason === "completed"
                ? { ...s.completed, [tutorial.id]: tutorial.version }
                : s.completed,
            progress,
          };
        });
        emitOnboardingEvent(reason === "completed" ? "tutorial_completed" : "tutorial_abandoned", {
          tutorialId: tutorial.id,
          stepIndex: index,
        });
        return null;
      });
    },
    [save],
  );

  const move = useCallback(
    (delta: number) => {
      setRunning((r) => {
        if (!r) return r;
        const index = r.index + delta;
        if (index < 0) return r;
        if (index >= r.tutorial.steps.length) {
          queueMicrotask(() => stop("completed"));
          return r;
        }
        save((s) => ({
          ...s,
          progress: {
            ...s.progress,
            [r.tutorial.id]: { version: r.tutorial.version, step: index },
          },
        }));
        return { ...r, index };
      });
    },
    [save, stop],
  );

  const reset = useCallback(
    (id: string) =>
      save((s) => {
        const completed = { ...s.completed };
        const progress = { ...s.progress };
        delete completed[id];
        delete progress[id];
        return { completed, progress };
      }),
    [save],
  );

  // Navigate to the current step's route (or the tutorial's start route).
  const step = running ? running.tutorial.steps[running.index] : null;
  const wantedRoute = running
    ? (step?.route ?? (running.index === 0 ? running.tutorial.route : null))
    : null;
  useEffect(() => {
    if (wantedRoute && pathname !== wantedRoute) void navigate({ to: wantedRoute });
    // Only on step change: the player may navigate freely afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running?.tutorial.id, running?.index]);

  // Autostart requested by the activation celebration (once).
  useEffect(() => {
    const consume = () => {
      let id: string | null = null;
      try {
        id = window.sessionStorage.getItem(AUTOSTART);
        if (id) window.sessionStorage.removeItem(AUTOSTART);
      } catch {
        id = null;
      }
      if (id && !readAcademyStore().completed[id]) start(id, { fromStart: true });
    };
    consume();
    window.addEventListener(AUTOSTART_EVENT, consume);
    return () => window.removeEventListener(AUTOSTART_EVENT, consume);
  }, [start]);

  const api = useMemo<AcademyApi>(
    () => ({ running, store, start, next: () => move(1), prev: () => move(-1), stop, reset }),
    [running, store, start, move, stop, reset],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      {running && step ? (
        <TutorialOverlay
          key={`${running.tutorial.id}:${running.index}:${pathname}`}
          tutorial={running.tutorial}
          index={running.index}
          step={step}
          onNext={api.next}
          onPrev={api.prev}
          onClose={() => stop("abandoned")}
        />
      ) : null}
    </Ctx.Provider>
  );
}
