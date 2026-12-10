/**
 * Declarative redirect that navigates exactly ONCE per mount.
 *
 * TanStack Router's `<Navigate>` navigates again whenever its props object changes identity, and a
 * JSX element gets a new props object on every render. When the navigation itself re-renders the
 * component that renders `<Navigate>` (e.g. a layout that reads `useLocation()` while the redirect
 * is pending), each render starts a new navigation, which cancels the previous one and renders
 * again: a synchronous loop that froze the tab and ended in "Out of Memory" (reproduced
 * 2026-12-10 with a revoked session and with no session at all on /dashboard).
 *
 * This component keeps the first target and navigates only once, whatever the number of
 * re-renders. Same props as `<Navigate>`.
 */
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useLayoutEffect, useRef } from "react";

type NavigateArgs = Parameters<ReturnType<typeof useNavigate>>[0];

// Typed exactly like `<Navigate>` (generic route-aware props), implemented once below.
export const NavigateOnce = function NavigateOnce(props: NavigateArgs) {
  const navigate = useNavigate();
  const target = useRef(props);
  const fired = useRef(false);
  useLayoutEffect(() => {
    if (fired.current) return;
    fired.current = true;
    void navigate(target.current);
  }, [navigate]);
  return null;
} as unknown as typeof Navigate;
