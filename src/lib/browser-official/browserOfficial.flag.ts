/**
 * P8 — activation of the browser official-pipeline runner. OFF by default.
 *
 * - A production build is always OFF (this mission authorizes no production activation;
 *   enabling it later is a separate, reviewed change of this function).
 * - Elsewhere it is ON only when the build sets VITE_BROWSER_OFFICIAL_PARSER=lab.
 * - Kill switch: a `gamepro.browserParser.kill` entry in sessionStorage or localStorage
 *   (any value) turns it OFF at runtime without a rebuild.
 * The official server pipeline is the fallback in every case: nothing here replaces it.
 */
export const BROWSER_OFFICIAL_FLAG_ENV = "VITE_BROWSER_OFFICIAL_PARSER" as const;
export const BROWSER_OFFICIAL_KILL_KEY = "gamepro.browserParser.kill" as const;

export type BrowserOfficialMode = "off" | "lab";
export type BrowserOfficialOffReason = "PRODUCTION_BUILD" | "FLAG_NOT_SET" | "KILL_SWITCH" | null;

export interface BrowserOfficialEnv {
  PROD?: boolean;
  [key: string]: unknown;
}

function killSwitchSet(storages: Array<Pick<Storage, "getItem"> | undefined>): boolean {
  for (const storage of storages) {
    try {
      if (storage && storage.getItem(BROWSER_OFFICIAL_KILL_KEY) !== null) return true;
    } catch {
      // Storage can throw (privacy mode, sandboxed frames): fail closed.
      return true;
    }
  }
  return false;
}

export function browserOfficialActivation(
  env: BrowserOfficialEnv,
  storages: Array<Pick<Storage, "getItem"> | undefined> = [
    typeof sessionStorage === "undefined" ? undefined : sessionStorage,
    typeof localStorage === "undefined" ? undefined : localStorage,
  ],
): { mode: BrowserOfficialMode; reason: BrowserOfficialOffReason } {
  if (env.PROD === true) return { mode: "off", reason: "PRODUCTION_BUILD" };
  if (env[BROWSER_OFFICIAL_FLAG_ENV] !== "lab") return { mode: "off", reason: "FLAG_NOT_SET" };
  if (killSwitchSet(storages)) return { mode: "off", reason: "KILL_SWITCH" };
  return { mode: "lab", reason: null };
}
