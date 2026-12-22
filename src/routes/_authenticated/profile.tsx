import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";

import { ProfileSkeleton } from "@/components/common/AppLoaders";
import { ChartCard } from "@/components/common/ChartCard";
import { PageHeader } from "@/components/common/PageHeader";
import { useOverviewMapRanking } from "@/components/cs2/BestMap";
import { SpecialtyStrip } from "@/components/cs2/IdentityKit";
import { AppShell } from "@/components/layout/AppShell";
import { SeuPasseCard } from "@/components/pass/GameProBilling";
import { GameProIdCard, SupportCard } from "@/components/profile/AccountLinks";
import { AvatarCard } from "@/components/profile/AvatarCard";
import { CompetitiveIdentityForm, LeaveGuard } from "@/components/profile/CompetitiveIdentityForm";
import { AccountStatesLegend, IdentitiesCard } from "@/components/profile/IdentitiesCard";
import { MarketingConsentCard } from "@/components/profile/MarketingConsentCard";
import { NicknameHistoryCard } from "@/components/profile/NicknameHistoryCard";
import { PasswordCard } from "@/components/profile/PasswordCard";
import { PlayerSummary, PrimaryGoalCard } from "@/components/profile/PlayerSummary";
import { ProfileHero } from "@/components/profile/ProfileHero";
import { ProfileNavigation } from "@/components/profile/ProfileNavigation";
import { PrivacySummaryCard, PublicVisibilityCard } from "@/components/profile/ProfilePrivacy";
import { PublicProfileCard, PublicProfileShortcut } from "@/components/profile/PublicProfileCard";
import { StartPanelCard } from "@/components/profile/StartPanelCard";
import { VerificationCard } from "@/components/profile/VerificationCard";
import { MapPoolCard, mapPool } from "@/components/real/MapPool";
import { usePlayerOverview } from "@/components/real/RealData";
import { MfaCard } from "@/components/security/MfaCard";
import { ProfileTeamCard } from "@/components/team/ProfileTeamCard";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useAccount } from "@/hooks/useAccount";
import { usePlayerProfile } from "@/hooks/usePlayerProfile";
import { useProfileDraft } from "@/hooks/useProfileDraft";
import { useI18n, useT } from "@/i18n";
import { hasOwnershipProof } from "@/lib/identity/ownership";
import type { PlayerProfilePayload } from "@/lib/profile.functions";
import { DEFAULT_PROFILE_TAB, parseProfileTab, type ProfileTab } from "@/lib/profile/profileTabs";
import { levelLabelKey, platformLabelKey, roleLabelKey } from "@/lib/profile/taxonomy";
import { evaluateVerification, type IdentitySummary } from "@/lib/profile/verification";
import { getMyTeam } from "@/lib/team/teamCore.functions";

interface ProfileSearch {
  /** Profile Experience 2.0: the open area; absent = overview. */
  tab?: ProfileTab;
  connection?: "steam_success" | "steam_error" | "faceit_success" | "faceit_error";
  reason?: string;
}

export const Route = createFileRoute("/_authenticated/profile")({
  validateSearch: (search: Record<string, unknown>): ProfileSearch => {
    const connection = search["connection"];
    const reason = search["reason"];
    const tab = parseProfileTab(search["tab"]);
    return {
      ...(tab ? { tab } : {}),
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
      { title: "Meu Perfil — CS2 INSIGHTS" },
      {
        name: "description",
        content:
          "Gerencie seus dados de jogador, plataforma principal, funções no time, objetivos e verificação de identidade.",
      },
      { property: "og:title", content: "Meu Perfil — CS2 INSIGHTS" },
      {
        property: "og:description",
        content: "Perfil competitivo real e verificação de identidade no CS2 INSIGHTS.",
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
  const { data: profile, isLoading, isError, refetch } = usePlayerProfile();
  // One draft above the areas: changing area never loses what was typed.
  const form = useProfileDraft(profile, locale);
  // CS2 PRO TIMES: the official association (team_members) replaces the free-text field.
  const myTeam = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  const officialTeam = myTeam.data ? myTeam.data.name : null;
  // Verification describes the SAVED profile, never what is still being typed.
  const verification = useMemo(() => profileVerification(profile), [profile]);

  // Parsed again: the router keeps unknown search values next to the validated ones.
  const tab: ProfileTab = parseProfileTab(search.tab) ?? DEFAULT_PROFILE_TAB;
  const openTab = (next: string) => {
    const target = parseProfileTab(next);
    void navigate({
      to: "/profile",
      search: target ? { tab: target } : {},
      resetScroll: false,
    });
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("profile.eyebrow")}
          title={t("profile.title")}
          description={t("profile.description")}
        />

        {isError && !profile ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-4 rounded-lg border border-destructive/40 bg-destructive/10 p-5"
            data-profile-error
          >
            <p className="text-sm text-foreground">{t("profile.loadError")}</p>
            <Button type="button" variant="outline" onClick={() => void refetch()}>
              {t("pf2.accounts.retry")}
            </Button>
          </div>
        ) : isLoading || !profile ? (
          <ProfileSkeleton />
        ) : (
          <>
            <ProfileIdentityHero profile={profile} verified={verification.verifiedBadge} />
            <Tabs
              value={tab}
              onValueChange={openTab}
              activationMode="manual"
              className="space-y-5"
              data-profile-area={tab}
            >
              <ProfileNavigation unsaved={form.dirty} />

              <TabsContent value="overview" className={AREA}>
                <div className="grid items-start gap-5 lg:grid-cols-3">
                  <div className="min-w-0 space-y-5 lg:col-span-2" data-profile-main>
                    <PlayerSummary
                      profile={profile}
                      team={officialTeam ?? (myTeam.isLoading ? null : profile.team)}
                      verification={verification}
                    />
                    <PrimaryGoalCard goalCodes={goalOrder(profile)} />
                    <SpecialtyStrip />
                    <ProfileMapPool />
                    <div className="grid items-start gap-5 xl:grid-cols-2" data-profile-team-nicks>
                      <ProfileTeamCard />
                      <NicknameHistoryCard history={profile.nicknameHistory} />
                    </div>
                  </div>
                  <div className="min-w-0 space-y-5" data-profile-side>
                    <VerificationCard result={verification} />
                    <IdentitiesCard compact />
                    <SeuPasseCard compact />
                    <PrivacySummaryCard />
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="competitive" className={AREA}>
                <div className="grid items-start gap-5 lg:grid-cols-3">
                  <div className="min-w-0 lg:col-span-2">
                    <CompetitiveIdentityForm
                      state={form}
                      email={profile.email}
                      officialTeam={officialTeam}
                    />
                  </div>
                  <div className="min-w-0 max-lg:order-first">
                    <ChartCard title={t("profile.preferences")} showDemoTag={false}>
                      <AvatarCard embedded />
                      {/* PX 2.0: below the photo, only for team members (server state). */}
                      <StartPanelCard />
                    </ChartCard>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="accounts" className={AREA}>
                <div className="grid items-start gap-5 lg:grid-cols-3">
                  <div className="min-w-0 lg:col-span-2">
                    <IdentitiesCard embedded />
                  </div>
                  <AccountStatesLegend />
                </div>
              </TabsContent>

              <TabsContent value="privacy" className={AREA}>
                <div className="grid items-start gap-5 lg:grid-cols-2">
                  <div className="min-w-0 space-y-5">
                    <PublicProfileCard />
                    <MarketingConsentCard />
                  </div>
                  <PublicVisibilityCard />
                </div>
              </TabsContent>

              <TabsContent value="security" className={AREA}>
                <div className="space-y-5">
                  <div className="grid items-stretch gap-5 md:grid-cols-2" data-profile-security>
                    <MfaCard />
                    <PasswordCard />
                  </div>
                  <div className="grid items-stretch gap-5 md:grid-cols-2" data-profile-account>
                    <GameProIdCard email={profile.email} />
                    <SupportCard />
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>
      <LeaveGuard dirty={form.dirty && !form.saving} />
    </AppShell>
  );
}

const AREA = "mt-0 vgl-rise";

const goalOrder = (profile: PlayerProfilePayload) =>
  [...profile.goals].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((g) => g.code);

const IDENTITY_SOURCE: Record<string, string> = {
  FACEIT: "faceit",
  GAMERS_CLUB: "gamers_club",
  STEAM: "steam",
};

/** The verification engine over the stored profile and identities (no visual shortcut). */
function profileVerification(profile: PlayerProfilePayload | undefined) {
  const identities = (profile?.identities ?? []).map((identity): IdentitySummary => ({
    source: IDENTITY_SOURCE[identity.platform] ?? identity.platform.toLowerCase(),
    connected: Boolean(identity.external_id || identity.username),
    status: (identity.identity_status ?? "unlinked") as IdentitySummary["status"],
    confidence: Number(identity.confidence_score ?? 0),
    // Single source of truth: OAuth (FACEIT) and OpenID (Steam) both prove
    // ownership; correlation never does.
    ownershipProven: hasOwnershipProof(identity),
    blockedExternalAccess: identity.platform === "GAMERS_CLUB",
  }));
  const goalCodes = profile ? goalOrder(profile) : [];
  return evaluateVerification(
    {
      nickname: profile?.nickname ?? null,
      country: profile?.country ?? null,
      mainPlatform: profile?.mainPlatform ?? null,
      experience: profile?.experience ?? null,
      roleCodes: profile?.roleCodes ?? [],
      goalCodes,
      primaryGoalCode: goalCodes[0] ?? null,
    },
    identities,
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
  return <MapPoolCard rows={q.data.matches} compact />;
}

/**
 * VGL 2.0 continuation: the competitive identity hero. Reads the saved profile (never the unsaved
 * form) and the overview's match rows when they load; nothing else.
 */
function ProfileIdentityHero({
  profile,
  verified,
}: {
  profile: PlayerProfilePayload;
  verified: boolean;
}) {
  const t = useT();
  const q = usePlayerOverview();
  const { data: account } = useAccount();
  const ranking = useOverviewMapRanking();
  const myTeam = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  const officialTeam = myTeam.data ? myTeam.data.name : null;
  const officialTeamLoaded = !myTeam.isLoading;
  const main = profile.primaryRoleCode;
  return (
    <ProfileHero
      backgroundMap={ranking?.best?.map ?? null}
      avatarSource={account?.avatar_url ?? null}
      displayName={profile.displayName}
      nickname={profile.nickname}
      team={officialTeam ?? (officialTeamLoaded ? profile.team : null)}
      level={profile.currentLevel ? t(levelLabelKey(profile.currentLevel)) : null}
      platform={profile.mainPlatform ? t(platformLabelKey(profile.mainPlatform)) : null}
      primaryRole={main ? t(roleLabelKey(main)) : null}
      roles={profile.roleCodes.filter((c) => c !== main).map((c) => t(roleLabelKey(c)))}
      verified={verified}
      country={profile.country}
      seed={profile.playerId}
      matches={q.data ? q.data.matches : null}
      extraActions={<PublicProfileShortcut />}
    />
  );
}
