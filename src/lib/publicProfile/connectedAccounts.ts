/**
 * UX 1.1 — the connected accounts badge row of the public player profile (Steam, Gamers Club,
 * FACEIT). Only three booleans reach the page: never an id, username, URL or date.
 *
 * Same rule as the owner's "Conectar Contas" screen (derivePlatformConnections + isProvenLink):
 *  - Steam / FACEIT: a live connection ("connected") AND an identity proven by the provider
 *    (is_verified + identity_status "verified"). A pending or broken link shows as off.
 *  - Gamers Club: the player declared their Gamers Club profile link (a declaration, as on the
 *    owner's screen; the link itself stays private).
 */
export interface PublicConnectedAccounts {
  steam: boolean;
  gamersclub: boolean;
  faceit: boolean;
}

export interface ConnectionRow {
  source: string | null;
  connection_type: string | null;
  status: string | null;
}

export interface IdentityRow {
  platform: string | null;
  identity_status: string | null;
  is_verified: boolean | null;
}

function proven(
  connections: ConnectionRow[],
  identities: IdentityRow[],
  source: string,
  type: string,
  platform: string,
): boolean {
  const live = connections.some(
    (c) => c.source === source && c.connection_type === type && c.status === "connected",
  );
  const verified = identities.some(
    (i) => i.platform === platform && i.is_verified === true && i.identity_status === "verified",
  );
  return live && verified;
}

export function publicConnectedAccounts(
  connections: ConnectionRow[],
  identities: IdentityRow[],
  gamersClubUrl: string | null,
): PublicConnectedAccounts {
  return {
    steam: proven(connections, identities, "steam", "openid", "STEAM"),
    gamersclub: typeof gamersClubUrl === "string" && gamersClubUrl.trim() !== "",
    faceit: proven(connections, identities, "faceit", "oauth", "FACEIT"),
  };
}
