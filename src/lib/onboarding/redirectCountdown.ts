/**
 * Owner, 18/12: once the setup is complete, the player is taken to the home screen (Dashboard)
 * after a short visible countdown. The buttons stay available to go right away.
 */
import { useEffect, useRef, useState } from "react";

export const SETUP_DONE_REDIRECT_SECONDS = 4;

/** Counts down from `seconds` while `active`; calls `onDone` once at zero. Returns what is left. */
export function useRedirectCountdown(
  active: boolean,
  onDone: () => void,
  seconds = SETUP_DONE_REDIRECT_SECONDS,
): number {
  const [left, setLeft] = useState(seconds);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!active) {
      setLeft(seconds);
      return;
    }
    let remaining = seconds;
    setLeft(remaining);
    const id = window.setInterval(() => {
      remaining -= 1;
      setLeft(Math.max(0, remaining));
      if (remaining <= 0) {
        window.clearInterval(id);
        done.current();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [active, seconds]);
  return left;
}
