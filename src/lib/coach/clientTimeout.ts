/**
 * Mission 2 — the chat never spins forever: one Coach answer has a client-side ceiling. The
 * server keeps its own provider timeout; the request id is kept, so a retry replays a reply
 * that was generated meanwhile instead of billing a new one.
 */
/** Client-side ceiling for one Coach answer (the server has its own provider timeout). */
export const COACH_CLIENT_TIMEOUT_MS = 150_000;

export async function withClientTimeout<T>(
  p: Promise<T>,
  ms = COACH_CLIENT_TIMEOUT_MS,
): Promise<T | "TIMEOUT"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"TIMEOUT">((resolve) => {
    timer = setTimeout(() => resolve("TIMEOUT"), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
