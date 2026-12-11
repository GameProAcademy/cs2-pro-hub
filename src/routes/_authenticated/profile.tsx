import { MarketingConsentCard } from "@/components/profile/MarketingConsentCard";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { ProfileSkeleton } from "@/components/common/AppLoaders";
import { PageHeader } from "@/components/common/PageHeader";
import { MapPoolCard, mapPool } from "@/components/real/MapPool";
import { usePlayerOverview } from "@/components/real/RealData";
import { AppShell } from "@/components/layout/AppShell";
import { AvatarCard } from "@/components/profile/AvatarCard";
import { StartPanelCard } from "@/components/profile/StartPanelCard";
import { useOverviewMapRanking } from "@/components/cs2/BestMap";
import { ProfileHero } from "@/components/profile/ProfileHero";
import { ProfileLftCard, ProfileTeamCard } from "@/components/team/ProfileTeamCard";
import { getMyTeam } from "@/lib/team/teamCore.functions";
import { useQuery } from "@tanstack/react-query";
import { SpecialtyStrip } from "@/components/cs2/IdentityKit";
import { useAccount } from "@/hooks/useAccount";
import type { PlayerProfilePayload } from "@/lib/profile.functions";
import { CodeMultiSelect } from "@/components/profile/CodeMultiSelect";
import { CountrySelect } from "@/components/profile/CountrySelect";
import { IdentitiesCard } from "@/components/profile/IdentitiesCard";
import { PasswordCard } from "@/components/profile/PasswordCard";
import { MfaCard } from "@/components/security/MfaCard";
import { PublicProfileCard, PublicProfileShortcut } from "@/components/profile/PublicProfileCard";
import { GameIcon } from "@/components/common/GameIcon";
import { VerificationCard } from "@/components/profile/VerificationCard";
import { NicknameHistoryCard } from "@/components/profile/NicknameHistoryCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePlayerProfile, useSavePlayerProfile } from "@/hooks/usePlayerProfile";
import { useI18n, useT } from "@/i18n";
import {
  EXPERIENCE_CODES,
  GOAL_CODES,
  LEVEL_CODES,
  PLATFORM_CODES,
  TEAM_ROLE_CODES,
  detectCountryCode,
  experienceLabelKey,
  goalLabelKey,
  levelLabelKey,
  platformLabelKey,
  roleLabelKey,
} from "@/lib/profile/taxonomy";
import { hasOwnershipProof } from "@/lib/identity/ownership";
import { evaluateVerification, type IdentitySummary } from "@/lib/profile/verification";

interface ProfileSearch {
  connection?: "steam_success" | "steam_error" | "faceit_success" | "faceit_error";
  reason?: string;
}

export const Route = createFileRoute("/_authenticated/profile")({
  validateSearch: (search: Record<string, unknown>): ProfileSearch => {
    const connection = search["connection"];
    const reason = search["reason"];
    return {
      ...(connection === "steam_success" ||
      connection === "steam_error" ||
      connection === "faceit_success" ||
      connection === "faceit_error"
        ? { connection }
        : {}),
      ...(typeof reason === "string" && /^[a-z_]{1,40}$/.test(reason) ? { reason } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Meu Perfil — CS2 PRO INSIGHTS" },
      {
        name: "description",
        content:
          "Gerencie seus dados de jogador, plataforma principal, funções no time, objetivos e verificação de identidade.",
      },
      { property: "og:title", content: "Meu Perfil — CS2 PRO INSIGHTS" },
      {
        property: "og:description",
        content: "Perfil competitivo real e verificação de identidade no CS2 PRO INSIGHTS.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const t = useT();
  const search = Route.useSearch();
  // Integrations moved to /connected-accounts. The Steam OpenID and FACEIT OAuth callbacks still
  // return here (`?connection=…`, untouched server code): forward them, so the result popups and the
  // account cards show on the integrations page.
  const navigate = useNavigate();
  useEffect(() => {
    if (!search.connection) return;
    void navigate({
      to: "/connected-accounts",
      search: {
        connection: search.connection,
        ...(search.reason ? { reason: search.reason } : {}),
      },
      replace: true,
    });
  }, [navigate, search.connection, search.reason]);
  const { locale } = useI18n();
  const { data: profile, isLoading, isError } = usePlayerProfile();
  const save = useSavePlayerProfile();

  const [displayName, setDisplayName] = useState("");
  const [nickname, setNickname] = useState("");
  const [team, setTeam] = useState("");
  // CS2 PRO TIMES: the official association (team_members) replaces the free-text field.
  const myTeam = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  const officialTeam = myTeam.data ? myTeam.data.name : null;
  const [country, setCountry] = useState<string | null>(null);
  const [mainPlatform, setMainPlatform] = useState<string | null>(null);
  const [currentLevel, setCurrentLevel] = useState<string | null>(null);
  const [experience, setExperience] = useState<string | null>(null);
  const [roleCodes, setRoleCodes] = useState<string[]>([]);
  const [goalCodes, setGoalCodes] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Persisted values always win; detection only fills an empty country.
  useEffect(() => {
    if (!profile || hydrated) return;
    setDisplayName(profile.displayName ?? "");
    setNickname(profile.nickname ?? "");
    setTeam(profile.team ?? "");
    setCountry(profile.country ?? detectCountryCode({ fallbackLocale: locale }));
    setMainPlatform(profile.mainPlatform);
    setCurrentLevel(profile.currentLevel);
    setExperience(profile.experience);
    setRoleCodes(profile.roleCodes);
    setGoalCodes(
      [...profile.goals]
        .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
        .map((g) => g.code),
    );
    setHydrated(true);
  }, [profile, hydrated, locale]);

  const identitySummaries = useMemo<IdentitySummary[]>(() => {
    const sourceOf: Record<string, string> = {
      FACEIT: "faceit",
      GAMERS_CLUB: "gamers_club",
      STEAM: "steam",
    };
    return (profile?.identities ?? []).map((identity) => ({
      source: sourceOf[identity.platform] ?? identity.platform.toLowerCase(),
      connected: Boolean(identity.external_id || identity.username),
      status: (identity.identity_status ?? "unlinked") as IdentitySummary["status"],
      confidence: Number(identity.confidence_score ?? 0),
      // Single source of truth: OAuth (FACEIT) and OpenID (Steam) both prove
      // ownership; correlation never does.
      ownershipProven: hasOwnershipProof(identity),
      blockedExternalAccess: identity.platform === "GAMERS_CLUB",
    }));
  }, [profile]);

  const verification = useMemo(
    () =>
      evaluateVerification(
        {
          nickname,
          country,
          mainPlatform,
          experience,
          roleCodes,
          goalCodes,
          primaryGoalCode: goalCodes[0] ?? null,
        },
        identitySummaries,
      ),
    [nickname, country, mainPlatform, experience, roleCodes, goalCodes, identitySummaries],
  );

  const busy = save.isPending;

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          eyebrow={t("profile.eyebrow")}
          title={t("profile.title")}
          description={t("profile.description")}
        />

        {isError && !profile ? (
          <p role="alert" className="text-sm text-destructive">
            {t("profile.loadError")}
          </p>
        ) : isLoading && !profile ? (
          <ProfileSkeleton />
        ) : (
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="lg:col-span-3">
              <ProfileIdentityHero profile={profile ?? null} />
              <SpecialtyStrip className="mt-5" />
            </div>
            {/* Advanced Defense UX §1.1: main column = identity (with external accounts) and,
                right below it, the two security cards side by side (stacked on small screens). */}
            <div className="min-w-0 space-y-5 lg:col-span-2" data-profile-main>
              <ChartCard
                icon="dna"
                title={t("profile.section.identity")}
                subtitle={t("profile.section.identityDesc")}
                showDemoTag={false}
              >
                <form
                  className="grid gap-4 sm:grid-cols-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    save.mutate({
                      displayName,
                      nickname,
                      team,
                      country: (country ?? null) as never,
                      mainPlatform: (mainPlatform ?? null) as never,
                      currentLevel: (currentLevel ?? null) as never,
                      primaryGoalCode: (goalCodes[0] ?? null) as never,
                      experience: (experience ?? null) as never,
                      roleCodes: roleCodes as never,
                      goalCodes: goalCodes as never,
                    });
                  }}
                >
                  <div className="space-y-2">
                    <Label htmlFor="displayName">{t("profile.field.displayName")}</Label>
                    <Input
                      id="displayName"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="nickname">{t("profile.field.nickname")}</Label>
                    <Input
                      id="nickname"
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">{t("profile.field.email")}</Label>
                    <Input id="email" value={profile?.email ?? ""} readOnly disabled />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="country">{t("profile.field.country")}</Label>
                    <CountrySelect value={country} onChange={setCountry} disabled={busy} />
                  </div>

                  <div className="space-y-2 sm:col-span-2">
                    <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                      {t("profile.section.competitive")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("profile.section.competitiveDesc")}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="mainPlatform">{t("profile.field.mainPlatform")}</Label>
                    <Select
                      value={mainPlatform ?? ""}
                      onValueChange={(value) => {
                        // Radix mirrors the value in a hidden native select inside the
                        // form and emits "" on mount; an empty code is never valid.
                        if (value) setMainPlatform(value);
                      }}
                      disabled={busy}
                    >
                      <SelectTrigger id="mainPlatform">
                        <SelectValue placeholder={t("profile.selectPlaceholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {PLATFORM_CODES.map((code) => (
                          <SelectItem key={code} value={code}>
                            {t(platformLabelKey(code))}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="currentLevel">{t("profile.field.currentLevel")}</Label>
                    <Select
                      value={currentLevel ?? ""}
                      onValueChange={(value) => {
                        if (value) setCurrentLevel(value);
                      }}
                      disabled={busy}
                    >
                      <SelectTrigger id="currentLevel">
                        <SelectValue placeholder={t("profile.selectPlaceholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {LEVEL_CODES.map((code) => (
                          <SelectItem key={code} value={code}>
                            {t(levelLabelKey(code))}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      {t("profile.field.currentLevelHint")}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="experience">{t("profile.field.experienceCode")}</Label>
                    <Select
                      value={experience ?? ""}
                      onValueChange={(value) => {
                        if (value) setExperience(value);
                      }}
                      disabled={busy}
                    >
                      <SelectTrigger id="experience">
                        <SelectValue placeholder={t("profile.selectPlaceholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {EXPERIENCE_CODES.map((code) => (
                          <SelectItem key={code} value={code}>
                            {t(experienceLabelKey(code))}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {officialTeam ? (
                    <div className="space-y-2 sm:col-span-2" data-profile-official-team>
                      <Label>{t("profile.field.team")}</Label>
                      <p className="text-sm text-foreground">
                        {officialTeam}{" "}
                        <span className="text-muted-foreground">
                          · {t("team.profile.officialHint")}
                        </span>
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor="team">{t("profile.field.team")}</Label>
                      <Input
                        id="team"
                        value={team}
                        onChange={(e) => setTeam(e.target.value)}
                        disabled={busy}
                      />
                    </div>
                  )}

                  <div className="space-y-2 sm:col-span-2">
                    <Label>{t("profile.field.teamRoles")}</Label>
                    <CodeMultiSelect
                      codes={TEAM_ROLE_CODES}
                      selected={roleCodes}
                      onChange={setRoleCodes}
                      labelKey={roleLabelKey}
                      disabled={busy}
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("profile.field.teamRolesHint")}
                    </p>
                  </div>

                  <div className="space-y-2 sm:col-span-2">
                    <Label>{t("profile.field.goals")}</Label>
                    <CodeMultiSelect
                      codes={GOAL_CODES}
                      selected={goalCodes}
                      onChange={setGoalCodes}
                      labelKey={goalLabelKey}
                      disabled={busy}
                      primaryFirst
                      primaryLabel={t("profile.primaryGoal")}
                    />
                    <p className="text-xs text-muted-foreground">{t("profile.field.goalsHint")}</p>
                    {/* VGL 5.2 (11): each chosen objective becomes an editable objective in /goals. */}
                    <Link
                      to="/goals"
                      className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline"
                      data-profile-goals-link
                    >
                      <GameIcon name="target" className="size-3.5" />
                      {t("vgl52.goals.profileLink")}
                    </Link>
                  </div>

                  <div className="sm:col-span-2">
                    <Button type="submit" disabled={busy}>
                      {t("profile.save")}
                    </Button>
                    {save.isSuccess ? (
                      <p className="mt-3 text-xs text-success">{t("profile.saved")}</p>
                    ) : null}
                    {save.isError ? (
                      <p role="alert" className="mt-3 text-xs text-destructive">
                        {t("profile.saveError")}
                      </p>
                    ) : null}
                  </div>
                </form>
                {/* VGL 5.3 (5): the external accounts fill the space under "Salvar alterações". */}
                <div className="mt-8 border-t border-border pt-6">
                  <IdentitiesCard embedded />
                </div>
              </ChartCard>
              <div className="grid items-stretch gap-5 md:grid-cols-2" data-profile-security>
                <MfaCard />
                <PasswordCard />
              </div>
            </div>

            <div className="space-y-5">
              <ChartCard title={t("profile.preferences")} showDemoTag={false}>
                <AvatarCard embedded />
                {/* PX 2.0: below the photo, only for team members (server state). */}
                <StartPanelCard />
              </ChartCard>
              <PublicProfileCard />
              <MarketingConsentCard />
              <ProfileTeamCard />
              <VerificationCard result={verification} />
            </div>

            {/* VGL 5.3 (6): maps and nicknames side by side, same height. */}
            <div
              className="grid items-stretch gap-5 lg:col-span-3 lg:grid-cols-2"
              data-profile-maps-nicks
            >
              <ProfileMapPool />
              <NicknameHistoryCard history={profile?.nicknameHistory ?? []} className="h-full" />
            </div>
            {/* LFT editor: its own full-width card (only without a team), not inside "Meu time". */}
            <div className="lg:col-span-3">
              <ProfileLftCard />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

/**
 * VGL: the maps of the player's analysed matches on the profile. Shown only when the overview
 * loads and has an identified map; otherwise the profile is exactly as before.
 */
function ProfileMapPool() {
  const q = usePlayerOverview();
  // No identified map → no grid cell at all (an empty cell would still add a gap).
  if (!q.data || mapPool(q.data.matches).entries.length === 0) return null;
  return <MapPoolCard rows={q.data.matches} compact className="h-full" />;
}

/**
 * VGL 2.0 continuation: the competitive identity hero. Reads the saved profile (never the unsaved
 * form) and the overview's match rows when they load; nothing else.
 */
function ProfileIdentityHero({ profile }: { profile: PlayerProfilePayload | null }) {
  const t = useT();
  const q = usePlayerOverview();
  const { data: account } = useAccount();
  const ranking = useOverviewMapRanking();
  const myTeam = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  const officialTeam = myTeam.data ? myTeam.data.name : null;
  const officialTeamLoaded = !myTeam.isLoading;
  if (!profile) return null;
  return (
    <ProfileHero
      backgroundMap={ranking?.best?.map ?? null}
      avatarSource={account?.avatar_url ?? null}
      displayName={profile.displayName}
      nickname={profile.nickname}
      team={officialTeam ?? (officialTeamLoaded ? profile.team : null)}
      level={profile.currentLevel ? t(levelLabelKey(profile.currentLevel as never)) : null}
      platform={profile.mainPlatform ? t(platformLabelKey(profile.mainPlatform as never)) : null}
      roles={profile.roleCodes.map((c) => t(roleLabelKey(c as never)))}
      matches={q.data ? q.data.matches : null}
      extraActions={<PublicProfileShortcut />}
    />
  );
}
