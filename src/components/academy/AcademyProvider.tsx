/**
 * GUIDED ACADEMY — the engine. Holds which tutorial is running and at which step, navigates to
 * the step's route and renders the overlay.
 *
 * Mission 2:
 * - Progress lives on the SERVER (`guided_tour_progress`, own rows only) so it follows the player
 *   across devices, browsers and the PWA; a local copy only makes the UI instant and covers the
 *   window before the server answers. Tutorials unlock nothing (UX only).
 * - For accounts activated by their 3 matches (not grandfathered, not admin) the tours are
 *   MANDATORY on the first run: "Primeiros passos" starts on the first Dashboard visit, then each
 *   area's tour starts on the first visit of that area. A mandatory run cannot be skipped or
 *   closed. Any tour can be replayed (and closed) from Tutorial e Suporte.
 */
import { toNavInput, useTeamNav } from "@/components/team/useTeamNav";
import { areaOf } from "@/config/navigation";
import { canOpenTeamPath } from "@/lib/team/teamNav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { TutorialOverlay } from "@/components/academy/TutorialOverlay";
import {
  TUTORIAL_PROGRESS_KEY,
  getTutorialProgress,
  saveTutorialProgress,
  type TutorialProgressState,
} from "@/lib/academy/progress.functions";
import {
  areaTutorialFor,
  isFirstUseMandatory,
  getTutorial,
  resumeIndex,
  type TutorialDefinition,
} from "@/lib/academy/registry";
import { ACTIVATION_QUERY_KEY, getActivationState } from "@/lib/onboarding.functions";
import { emitOnboardingEvent } from "@/lib/onboarding/events";

const STORE = "cs2pro.academy.v1";
export const FIRST_TUTORIAL = "first-steps";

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
    // Private mode: the server copy still keeps the progress.
  }
}

/** Pure: server rows + local copy → one view (the server wins; local fills the gaps). */
export function mergeProgress(
  server: TutorialProgressState | undefined,
  local: AcademyStore,
): AcademyStore {
  const out: AcademyStore = { completed: { ...local.completed }, progress: { ...local.progress } };
  for (const r of server?.rows ?? []) {
    if (r.completed)
      out.completed[r.tutorialId] = Math.max(out.completed[r.tutorialId] ?? 0, r.version);
    else out.progress[r.tutorialId] = { version: r.version, step: r.step };
  }
  return out;
}

/** Pure: which tutorial (if any) must start now, for a mandatory first run. */
export function mandatoryTutorialFor(input: {
  pathname: string;
  newAccount: boolean;
  completed: (id: string) => boolean;
}): TutorialDefinition | null {
  if (!input.newAccount) {
    // CS2 PRO TIMES: team tutorials run on the first use of each team page for every account.
    const team = areaTutorialFor(input.pathname);
    return team && isFirstUseMandatory(team) && !input.completed(team.id) ? team : null;
  }
  const first = getTutorial(FIRST_TUTORIAL);
  if (first && !input.completed(first.id)) {
    const path = input.pathname.replace(/\/+$/, "");
    return path === first.route ? first : null;
  }
  const area = areaTutorialFor(input.pathname);
  return area && !input.completed(area.id) ? area : null;
}

interface Running {
  tutorial: TutorialDefinition;
  index: number;
  mandatory: boolean;
}

interface AcademyApi {
  running: Running | null;
  store: AcademyStore;
  isCompleted: (id: string) => boolean;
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
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [running, setRunning] = useState<Running | null>(null);
  const [local, setLocal] = useState<AcademyStore>(() => readAcademyStore());

  const server = useQuery({
    queryKey: TUTORIAL_PROGRESS_KEY,
    queryFn: () => getTutorialProgress(),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const activation = useQuery({
    queryKey: ACTIVATION_QUERY_KEY,
    queryFn: () => getActivationState(),
    staleTime: 60_000,
  });
  const persist = useMutation({
    mutationFn: (v: { tutorialId: string; version: number; step: number; completed: boolean }) =>
      saveTutorialProgress({ data: v }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: TUTORIAL_PROGRESS_KEY }),
  });
  const persistRef = useRef(persist.mutate);
  persistRef.current = persist.mutate;

  const store = useMemo(() => mergeProgress(server.data, local), [server.data, local]);
  const isCompleted = useCallback(
    (id: string) => {
      const t = getTutorial(id);
      return !!t && (store.completed[id] ?? 0) >= t.version;
    },
    [store],
  );

  const record = useCallback((t: TutorialDefinition, step: number, completed: boolean) => {
    setLocal((prev) => {
      const progress = { ...prev.progress };
      const done = { ...prev.completed };
      if (completed) {
        delete progress[t.id];
        done[t.id] = t.version;
      } else progress[t.id] = { version: t.version, step };
      const next = { completed: done, progress };
      writeAcademyStore(next);
      return next;
    });
    persistRef.current({ tutorialId: t.id, version: t.version, step, completed });
  }, []);

  const start = useCallback(
    (id: string, opts?: { fromStart?: boolean; mandatory?: boolean }) => {
      const tutorial = getTutorial(id);
      if (!tutorial) return;
      const index = opts?.fromStart ? 0 : resumeIndex(tutorial, store.progress[id]);
      setRunning({ tutorial, index, mandatory: !!opts?.mandatory });
      emitOnboardingEvent("tutorial_started", { tutorialId: id, stepIndex: index });
    },
    [store.progress],
  );

  const runningRef = useRef<Running | null>(null);
  runningRef.current = running;

  const stop = useCallback(
    (reason: "abandoned" | "completed") => {
      const r = runningRef.current;
      if (!r) return;
      if (reason === "abandoned" && r.mandatory) return; // a mandatory first run cannot be closed
      record(r.tutorial, r.index, reason === "completed");
      emitOnboardingEvent(reason === "completed" ? "tutorial_completed" : "tutorial_abandoned", {
        tutorialId: r.tutorial.id,
        stepIndex: r.index,
      });
      setRunning(null);
    },
    [record],
  );

  const move = useCallback(
    (delta: number) => {
      const r = runningRef.current;
      if (!r) return;
      const index = r.index + delta;
      if (index < 0) return;
      if (index >= r.tutorial.steps.length) {
        stop("completed");
        return;
      }
      record(r.tutorial, index, false);
      setRunning({ ...r, index });
    },
    [record, stop],
  );

  const reset = useCallback(
    (id: string) => {
      const t = getTutorial(id);
      if (!t) return;
      setLocal((prev) => {
        const progress = { ...prev.progress };
        delete progress[id];
        const next = { ...prev, progress };
        writeAcademyStore(next);
        return next;
      });
      if (!isCompleted(id))
        persistRef.current({ tutorialId: id, version: t.version, step: 0, completed: false });
    },
    [isCompleted],
  );

  // Navigate to the current step's route on step change.
  const step = running ? running.tutorial.steps[running.index] : null;
  const wantedRoute = step?.route ?? null;
  useEffect(() => {
    if (wantedRoute && pathname !== wantedRoute) void navigate({ to: wantedRoute });
    // Only on step change: the player may navigate freely afterwards (when not mandatory).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running?.tutorial.id, running?.index]);

  // Mandatory first runs: new accounts only (activated by their matches), never grandfathered or
  // admin accounts; never before the server progress answered (no tour that was already done).
  const newAccount = activation.data?.reason === "MATCHES";
  const ready = server.isSuccess || server.isError;
  const lastAuto = useRef<string | null>(null);
  // Times pages: no tutorial for a page the user cannot use (player mode or missing
  // permission: the page shows its gate instead); wait until the authorized state is known.
  const onTeamArea = areaOf(pathname)?.id === "team";
  const teamNav = useTeamNav(onTeamArea);
  const teamAllowed =
    !onTeamArea || (teamNav.state !== null && canOpenTeamPath(toNavInput(teamNav.state), pathname));
  const teamPending = onTeamArea && teamNav.loading;
  useEffect(() => {
    if (!ready || running || teamPending || !teamAllowed) return;
    const t = mandatoryTutorialFor({ pathname, newAccount, completed: isCompleted });
    if (!t) return;
    const key = `${t.id}@${pathname}`;
    if (lastAuto.current === key) return;
    lastAuto.current = key;
    start(t.id, { mandatory: true });
  }, [ready, running, pathname, newAccount, isCompleted, start, teamPending, teamAllowed]);

  const api = useMemo<AcademyApi>(
    () => ({
      running,
      store,
      isCompleted,
      start: (id, opts) => start(id, { fromStart: opts?.fromStart === true }),
      next: () => move(1),
      prev: () => move(-1),
      stop,
      reset,
    }),
    [running, store, isCompleted, start, move, stop, reset],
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
          mandatory={running.mandatory}
          onNext={api.next}
          onPrev={api.prev}
          onClose={() => stop("abandoned")}
        />
      ) : null}
    </Ctx.Provider>
  );
}
