import {
  ADMIN_USER_SORTS,
  type AccountStatus,
  type AdminRole,
  type AdminUserSort,
} from "@/lib/admin.functions";

/** VGL Admin 1.0 — users list URL state (every key maps to a server-side parameter). */
export const PAGE_SIZES = [10, 20, 50] as const;
export const WINDOWS = [7, 30, 90] as const;

export interface UsersSearch {
  q?: string | undefined;
  role?: AdminRole | undefined;
  status?: AccountStatus | undefined;
  since?: (typeof WINDOWS)[number] | undefined;
  sort?: AdminUserSort | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: (typeof PAGE_SIZES)[number] | undefined;
  /** Opens the existing "create user" dialog (command palette entry point). */
  create?: 1 | undefined;
}

export function validateUsersSearch(raw: Record<string, unknown>): UsersSearch {
  const out: UsersSearch = {};
  if (typeof raw["q"] === "string" && raw["q"].trim()) out.q = raw["q"].slice(0, 120);
  if (raw["role"] === "player" || raw["role"] === "admin_master") out.role = raw["role"];
  if (raw["status"] === "active" || raw["status"] === "inactive") out.status = raw["status"];
  const since = Number(raw["since"]);
  if ((WINDOWS as readonly number[]).includes(since)) out.since = since as UsersSearch["since"];
  if (ADMIN_USER_SORTS.includes(raw["sort"] as AdminUserSort))
    out.sort = raw["sort"] as AdminUserSort;
  if (raw["dir"] === "asc" || raw["dir"] === "desc") out.dir = raw["dir"];
  const page = Number(raw["page"]);
  if (Number.isInteger(page) && page > 1) out.page = page;
  const size = Number(raw["size"]);
  if ((PAGE_SIZES as readonly number[]).includes(size)) out.size = size as UsersSearch["size"];
  if (raw["create"] === 1 || raw["create"] === "1") out.create = 1;
  return out;
}
