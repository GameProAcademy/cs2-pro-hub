/**
 * Missão 3 (F14) — entry animation trigger: `visible` turns true once the element enters the
 * viewport (IntersectionObserver), then the observer disconnects. With prefers-reduced-motion,
 * or without IntersectionObserver, it is visible from the start (no animation, no jump).
 */
import { useEffect, useRef, useState } from "react";

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

export function useReveal<T extends Element>(rootMargin = "0px 0px -10% 0px") {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reducedMotion() || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin]);
  return { ref, visible };
}

/** Classes for a revealed block (opacity + small rise; GPU-friendly, none under reduced motion). */
export const revealClass = (visible: boolean) =>
  visible
    ? "translate-y-0 opacity-100 transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none"
    : "translate-y-3 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100";
