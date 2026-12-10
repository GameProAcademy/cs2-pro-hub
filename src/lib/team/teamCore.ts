/**
 * CS2 PRO TIMES — pure shared definitions (client + server). No I/O.
 */
import { z } from "zod";

export const TEAM_CONSENT_VERSION = 1;

export const SPORT_ROLES = [
  "igl",
  "captain",
  "awp",
  "entry",
  "support",
  "lurker",
  "anchor",
  "rifle",
] as const;
export type SportRole = (typeof SPORT_ROLES)[number];

export const TEAM_PERMISSIONS = [
  "invite",
  "upload_demo",
  "edit_board",
  "manage_reviews",
  "manage_applications",
  "publish_listing",
] as const;
export type TeamPermission = (typeof TEAM_PERMISSIONS)[number];

export const TEAM_REGIONS = [
  "south_america",
  "north_america",
  "europe_west",
  "europe_east",
  "asia",
  "oceania",
  "africa",
  "middle_east",
] as const;

export const TEAM_LANGUAGES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;
export const COMPETITIVE_GOALS = ["casual", "competitive", "semi_pro"] as const;
export const COACH_MODES = ["none", "dedicated", "player"] as const;

export const REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "changes_requested",
  "cancelled",
  "consumed",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export type TeamStatus = "active" | "suspended" | "archived" | "purged";

/** Known server error codes (raised by the RPCs as `TEAM_*`). Anything else is `TEAM_UNKNOWN`. */
export const TEAM_ERROR_CODES = [
  "TEAM_FORBIDDEN",
  "TEAM_PROFILE_REQUIRED",
  "TEAM_ALREADY_MEMBER",
  "TEAM_NAME_TAKEN",
  "TEAM_REQUEST_ALREADY_OPEN",
  "TEAM_REQUEST_NOT_EDITABLE",
  "TEAM_REQUEST_NOT_PENDING",
  "TEAM_REQUEST_NOT_APPROVED",
  "TEAM_CONSENT_REQUIRED",
  "TEAM_BAD_DECISION",
  "TEAM_REASON_REQUIRED",
  "TEAM_NOT_FOUND",
  "TEAM_NOT_ACTIVE",
  "TEAM_NOT_SUSPENDED",
  "TEAM_BAD_ACTION",
  "TEAM_EVENT_LIMIT",
  "TEAM_BAD_EVENT_DATE",
  "TEAM_OPPONENT_LIMIT",
  "TEAM_COACH_UNAVAILABLE",
  "TEAM_COACH_LIMIT",
  "TEAM_ASSISTANT_BUSY",
  "TEAM_REVIEW_ACTION_LIMIT",
  "TEAM_REVIEW_CLOSED",
  "TEAM_BOARD_ARCHIVED",
  "TEAM_BOARD_LIMIT",
  "TEAM_TRYOUT_LIMIT",
  "TEAM_TRYOUT_DECIDED",
  "TEAM_BAD_TRYOUT_DATE",
  "TEAM_PLAYER_NOT_FOUND",
  "TEAM_BAD_NAME",
  "TEAM_BAD_COACH_MODE",
  "TEAM_BAD_ROLE",
  "TEAM_NOT_MEMBER",
  "TEAM_OWNER_MUST_TRANSFER",
  "TEAM_INVITE_LIMIT",
  "TEAM_INVITE_UNAVAILABLE",
  "TEAM_INVITE_ALREADY_PENDING",
  "TEAM_INVITE_RATE_LIMITED",
  "TEAM_INVITE_NOT_PENDING",
  "TEAM_INVITE_EXPIRED",
  "TEAM_INVITE_INVALID",
  "TEAM_COACH_SEAT_TAKEN",
  "TEAM_FULL",
  "TEAM_BAD_MEDIA",
  "TEAM_PUBLISH_BLOCKED",
  "TEAM_PUBLIC_PROFILE_REQUIRED",
  "TEAM_RECRUITING_BLOCKED",
  "TEAM_NO_OPENINGS",
  "TEAM_NOT_RECRUITING",
  "TEAM_APPLICATION_LIMIT",
  "TEAM_APPLICATION_ALREADY_OPEN",
  "TEAM_APPLICATION_CLOSED",
  "TEAM_SELF_DECISION",
  "TEAM_MAP_MISMATCH",
  "TEAM_BAD_ROUND",
  "TEAM_UNKNOWN",
] as const;
export type TeamErrorCode = (typeof TEAM_ERROR_CODES)[number];

export function teamErrorCode(error: unknown): TeamErrorCode {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error ?? "");
  const found = TEAM_ERROR_CODES.find((code) => message.includes(code));
  return found ?? "TEAM_UNKNOWN";
}

const name = z
  .string()
  .trim()
  .min(3)
  .max(32)
  .regex(/^[\p{L}\p{N} ._-]+$/u);
const tag = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{2,5}$/)
  .nullable();

export const activationRequestSchema = z
  .object({
    teamName: name,
    teamTag: tag,
    description: z.string().trim().max(1000),
    region: z.enum(TEAM_REGIONS).nullable(),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable(),
    languages: z.array(z.enum(TEAM_LANGUAGES)).max(5),
    competitiveGoal: z.enum(COMPETITIVE_GOALS).nullable(),
  })
  .strict();
export type ActivationRequestInput = z.infer<typeof activationRequestSchema>;

export const createTeamSchema = z
  .object({
    requestId: z.string().uuid(),
    name,
    tag,
    coachMode: z.enum(COACH_MODES),
    sportRoles: z.array(z.enum(SPORT_ROLES)).max(4),
    consentVersion: z.literal(TEAM_CONSENT_VERSION),
  })
  .strict();

export const decisionSchema = z
  .object({
    requestId: z.string().uuid(),
    decision: z.enum(["approve", "reject", "changes"]),
    reason: z.string().trim().max(500).nullable(),
  })
  .strict()
  .refine((v) => v.decision === "approve" || Boolean(v.reason), { path: ["reason"] });

export const teamStateActionSchema = z
  .object({
    teamId: z.string().uuid(),
    action: z.enum([
      "suspend",
      "reactivate",
      "block_publish",
      "unblock_publish",
      "block_recruiting",
      "unblock_recruiting",
    ]),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

/** Mirror of `public.team_slugify` (used for previews only; the database is authoritative). */
export function slugPreview(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

/**
 * Name of a player inside Times when he has no nickname: his public ID ("#A1B2C3"), never "—"
 * or an empty string. Only ever fed with the public ID, never an e-mail or SteamID.
 */
export function playerLabel(
  nickname: string | null | undefined,
  publicId: string | null | undefined,
): string {
  const n = nickname?.trim();
  if (n) return n;
  return publicId ? `#${publicId}` : "#?";
}
