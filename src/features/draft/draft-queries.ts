import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { players, teams, tournaments } from "@/server/db/schema";
import {
  resolveCaptainBySlugAndToken,
  type ResolvedCaptainContext,
} from "@/server/auth/captain";
import { getCurrentSession } from "@/server/auth/session";
import { buildTournamentSnapshotBySlug } from "@/server/realtime/snapshot-builder";
import type { UserRole } from "@/types/domain";
import type { TournamentSnapshotDTO } from "@/types/realtime";

export interface LiveDraftViewerContext {
  role: UserRole | null;
  captainTeamId: string | null;
  captainTeamTag: string | null;
  captainTeamName: string | null;
}

/**
 * Resolves the current viewer's role and linked captain team (if `CAPTAIN`) for a tournament slug.
 * Never exposes `passwordHash` or `captainTokenHash`.
 */
export async function getLiveDraftViewerContext(
  slug: string,
): Promise<LiveDraftViewerContext> {
  const session = await getCurrentSession();
  if (!session) {
    return {
      role: null,
      captainTeamId: null,
      captainTeamTag: null,
      captainTeamName: null,
    };
  }

  if (session.role !== "CAPTAIN") {
    return {
      role: session.role,
      captainTeamId: null,
      captainTeamTag: null,
      captainTeamName: null,
    };
  }

  const [team] = await db
    .select({
      id: teams.id,
      tag: teams.tag,
      name: teams.name,
    })
    .from(teams)
    .innerJoin(tournaments, eq(teams.tournamentId, tournaments.id))
    .where(
      and(eq(tournaments.slug, slug), eq(teams.captainUserId, session.userId)),
    )
    .limit(1);

  return {
    role: session.role,
    captainTeamId: team?.id ?? null,
    captainTeamTag: team?.tag ?? null,
    captainTeamName: team?.name ?? null,
  };
}

export async function getLiveDraftBoardData(
  slug: string,
): Promise<TournamentSnapshotDTO | null> {
  return buildTournamentSnapshotBySlug(slug);
}

export type CaptainDraftRoomSessionData =
  | { status: "UNAUTHENTICATED" }
  | { status: "FORBIDDEN"; userRole: UserRole }
  | { status: "NOT_FOUND" }
  | {
      status: "OK";
      snapshot: TournamentSnapshotDTO;
      captain: ResolvedCaptainContext;
      user: {
        userId: string;
        displayName: string;
        role: UserRole;
      };
    };

/**
 * Loads the authenticated captain's draft room context using `tsurus_session`
 * (`teams.captainUserId === session.userId`) without relying on URL tokens.
 */
export async function getCaptainDraftRoomSessionData(
  slug: string,
): Promise<CaptainDraftRoomSessionData> {
  const session = await getCurrentSession();
  if (!session) {
    return { status: "UNAUTHENTICATED" };
  }

  if (session.role !== "CAPTAIN" && session.role !== "ADMIN") {
    return { status: "FORBIDDEN", userRole: session.role };
  }

  const [tournament] = await db
    .select({ id: tournaments.id, slug: tournaments.slug })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .limit(1);

  if (!tournament) {
    return { status: "NOT_FOUND" };
  }

  const [team] = await db
    .select({
      id: teams.id,
      name: teams.name,
      tag: teams.tag,
      captainPlayerId: teams.captainPlayerId,
    })
    .from(teams)
    .where(
      and(
        eq(teams.tournamentId, tournament.id),
        eq(teams.captainUserId, session.userId),
      ),
    )
    .limit(1);

  if (!team) {
    return { status: "FORBIDDEN", userRole: session.role };
  }

  let captainNickname: string | null = null;
  if (team.captainPlayerId) {
    const [cap] = await db
      .select({ nickname: players.nickname })
      .from(players)
      .where(eq(players.id, team.captainPlayerId))
      .limit(1);
    captainNickname = cap?.nickname ?? null;
  }

  const snapshot = await buildTournamentSnapshotBySlug(slug);
  if (!snapshot) {
    return { status: "NOT_FOUND" };
  }

  return {
    status: "OK",
    snapshot,
    captain: {
      tournamentId: tournament.id,
      tournamentSlug: tournament.slug,
      teamId: team.id,
      teamName: team.name,
      teamTag: team.tag,
      captainPlayerId: team.captainPlayerId,
      captainNickname,
    },
    user: {
      userId: session.userId,
      displayName: session.displayName,
      role: session.role,
    },
  };
}

export async function getCaptainDraftRoomData(
  slug: string,
  token: string,
): Promise<{
  snapshot: TournamentSnapshotDTO;
  captain: ResolvedCaptainContext;
} | null> {
  const captain = await resolveCaptainBySlugAndToken(slug, token);
  if (!captain) return null;

  const snapshot = await buildTournamentSnapshotBySlug(slug);
  if (!snapshot) return null;

  return { snapshot, captain };
}
