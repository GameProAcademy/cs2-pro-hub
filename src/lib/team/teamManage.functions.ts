/**
 * CS2 PRO TIMES — T3 team management. Thin, validated wrappers over the T1 RPCs; every rule
 * (owner only, active team, limits, coach mode) is enforced again in the database.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { isCountryCode } from "@/lib/profile/taxonomy";
import { regionOfCountry } from "@/lib/team/teamRegions";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import {
  COACH_MODES,
  COMPETITIVE_GOALS,
  SPORT_ROLES,
  TEAM_LANGUAGES,
  TEAM_PERMISSIONS,
  TEAM_REGIONS,
  teamErrorCode,
} from "@/lib/team/teamCore";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const uuid = z.string().uuid();

async function call(db: Db, fn: string, args: Record<string, unknown>): Promise<TeamResult<null>> {
  const { error } = await db.rpc(fn, args);
  return error ? { ok: false, error: teamErrorCode(error) } : { ok: true, data: null };
}

/** Contact links of the team: only https URLs of the expected hosts, plus a plain e-mail. */
export const CONTACT_FIELDS = {
  email: null,
  website: null,
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  youtube: ["youtube.com", "youtu.be"],
  twitch: ["twitch.tv"],
  discord: ["discord.gg", "discord.com"],
} as const;
export type ContactField = keyof typeof CONTACT_FIELDS;

export function validContact(field: ContactField, value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (field === "email")
    return /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(v) && v.length <= 254;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || v.length > 300) return false;
  const hosts = CONTACT_FIELDS[field];
  if (!hosts) return true;
  const host = url.hostname.replace(/^www\./, "");
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

const contactSchema = z.record(z.string(), z.string().max(300)).superRefine((obj, ctx) => {
  for (const [k, v] of Object.entries(obj)) {
    if (!(k in CONTACT_FIELDS) || !validContact(k as ContactField, v))
      ctx.addIssue({ code: "custom", path: [k], message: "invalid" });
  }
});

export const renameTeam = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        teamId: uuid,
        name: z
          .string()
          .trim()
          .min(3)
          .max(32)
          .regex(/^[\p{L}\p{N} ._-]+$/u),
        tag: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9]{2,5}$/)
          .nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "rename_team", {
      _team_id: data.teamId,
      _name: data.name,
      _tag: data.tag,
    }),
  );

export const setCoachMode = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ teamId: uuid, coachMode: z.enum(COACH_MODES) })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "set_team_coach_mode", {
      _team_id: data.teamId,
      _coach_mode: data.coachMode,
    }),
  );

export const updateTeamProfile = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        teamId: uuid,
        description: z.string().trim().max(1000),
        history: z.string().trim().max(2000),
        goals: z.string().trim().max(1000),
        region: z.enum(TEAM_REGIONS).nullable(),
        country: z
          .string()
          .regex(/^[A-Z]{2}$/)
          .nullable(),
        languages: z.array(z.enum(TEAM_LANGUAGES)).max(5),
        teamType: z.enum(COMPETITIVE_GOALS).nullable(),
        contact: contactSchema,
      })
      .strict()
      // Missão 3 (F12): a known country (the app's single catalog) inside the chosen region.
      .refine((v) => v.country === null || isCountryCode(v.country), { path: ["country"] })
      .refine(
        (v) => v.country === null || v.region === null || regionOfCountry(v.country) === v.region,
        { path: ["country"] },
      )
      .parse(input),
  )
  .handler(({ context, data }) => {
    const contact = Object.fromEntries(
      Object.entries(data.contact)
        .map(([k, v]) => [k, v.trim()])
        .filter(([, v]) => v),
    );
    return call(context.supabase, "update_team_profile", {
      _team_id: data.teamId,
      _description: data.description,
      _history: data.history,
      _goals: data.goals,
      _region: data.region,
      _country: data.country,
      _languages: data.languages,
      _team_type: data.teamType,
      _contact: contact,
    });
  });

export const setMemberRoles = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        memberId: uuid,
        rosterType: z.enum(["starter", "substitute", "staff"]),
        isCoach: z.boolean(),
        sportRoles: z.array(z.enum(SPORT_ROLES)).max(4),
        slot: z.number().int().min(1).max(7).nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "set_team_member_roles", {
      _member_id: data.memberId,
      _roster_type: data.rosterType,
      _is_coach: data.isCoach,
      _sport_roles: data.sportRoles,
      _slot: data.slot,
    }),
  );

export const setMemberPermissions = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        memberId: uuid,
        permissions: z.record(z.enum(TEAM_PERMISSIONS), z.boolean()),
      })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "set_team_member_permissions", {
      _member_id: data.memberId,
      _permissions: data.permissions,
    }),
  );

export const setMyTeamPreferences = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ showPublicly: z.boolean().nullable(), fanoutOptOut: z.boolean().nullable() })
      .strict()
      .parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "set_my_team_preferences", {
      _show_publicly: data.showPublicly,
      _fanout_opt_out: data.fanoutOptOut,
    }),
  );

/**
 * A spot opened (someone left or was removed): tell the owner in-app. Recruiting is NOT reopened
 * automatically — the owner decides (plan §6.2).
 */
async function notifyVacancy(teamId: string): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const { data: team } = await admin
      .from("teams")
      .select("name, owner_user_id, status")
      .eq("id", teamId)
      .maybeSingle();
    if (!team || team.status !== "active") return;
    await admin.rpc("notification_ingest", {
      p_user_id: team.owner_user_id,
      p_events: [
        {
          type: "team_vacancy_opened",
          version: 1,
          category: "operational",
          occurred_at: new Date().toISOString(),
          source: "team",
          source_ref: teamId,
          payload: {},
          idempotency_key: `team_vacancy:${teamId}:${Date.now()}`,
          link: "/team/recruit",
          params: { team: team.name as string, reason: "" },
        },
      ],
    });
  } catch {
    /* best effort */
  }
}

export const leaveTeam = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }) => {
    const { data: me } = await (context.supabase as Db)
      .from("team_members")
      .select("team_id")
      .eq("user_id", context.userId)
      .is("left_at", null)
      .maybeSingle();
    const r = await call(context.supabase, "leave_team", {});
    if (r.ok && me?.team_id) await notifyVacancy(me.team_id as string);
    return r;
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ memberId: uuid }).strict().parse(input))
  .handler(async ({ context, data }) => {
    const { data: m } = await (context.supabase as Db)
      .from("team_members")
      .select("team_id")
      .eq("id", data.memberId)
      .maybeSingle();
    const r = await call(context.supabase, "remove_team_member", { _member_id: data.memberId });
    if (r.ok && m?.team_id) await notifyVacancy(m.team_id as string);
    return r;
  });

export const transferOwnership = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z.object({ teamId: uuid, toMemberId: uuid }).strict().parse(input),
  )
  .handler(({ context, data }) =>
    call(context.supabase, "transfer_team_ownership", {
      _team_id: data.teamId,
      _to_member_id: data.toMemberId,
    }),
  );

export const archiveTeam = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({ teamId: uuid, confirmName: z.string().max(40) })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    // typed confirmation: the exact current name (checked server-side)
    const { data: team } = await (context.supabase as Db)
      .from("teams")
      .select("name")
      .eq("id", data.teamId)
      .maybeSingle();
    if (!team || team.name !== data.confirmName.trim()) {
      return { ok: false as const, error: "TEAM_BAD_NAME" as const };
    }
    // members released by the dissolution (read before: afterwards the owner no longer sees them)
    const { data: before } = await (context.supabase as Db)
      .from("team_members")
      .select("user_id")
      .eq("team_id", data.teamId)
      .is("left_at", null);
    const result = await call(context.supabase, "archive_team", { _team_id: data.teamId });
    if (result.ok) {
      const { notifyTeamEvent } = await import("@/lib/team/teamNotify.server");
      await notifyTeamEvent({
        event: "team_dissolved",
        userIds: ((before ?? []) as Array<{ user_id: string }>)
          .map((m) => m.user_id)
          .filter((u) => u !== context.userId),
        teamName: team.name as string,
        reason: null,
        path: "/teams",
        eventKey: data.teamId,
      });
    }
    return result;
  });
