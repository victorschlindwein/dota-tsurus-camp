import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { players, teams, tournaments } from "@/server/db/schema";
import { getCurrentSession } from "@/server/auth/session";
import { buildTournamentSnapshotBySlug } from "@/server/realtime/snapshot-builder";
import {
  validateDraftPreconditions,
  type DraftPreconditionResult,
} from "@/features/draft/draft-engine";
import type {
  GroupSeriesBestOf,
  PlayoffSeriesBestOf,
  TournamentStatus,
  TournamentStructure,
  TournamentSummaryDTO,
  UserRole,
} from "@/types/domain";
import type { TournamentSnapshotDTO } from "@/types/realtime";

export async function listTournaments(): Promise<TournamentSummaryDTO[]> {
  const rows = await db
    .select({
      id: tournaments.id,
      slug: tournaments.slug,
      name: tournaments.name,
      status: tournaments.status,
      structure: tournaments.structure,
      draftPickSeconds: tournaments.draftPickSeconds,
      groupBestOf: tournaments.groupBestOf,
      playoffBestOf: tournaments.playoffBestOf,
      grandFinalBestOf: tournaments.grandFinalBestOf,
      version: tournaments.version,
      createdAt: tournaments.createdAt,
      updatedAt: tournaments.updatedAt,
    })
    .from(tournaments)
    .orderBy(desc(tournaments.createdAt));

  const teamCounts = await db
    .select({
      tournamentId: teams.tournamentId,
      count: sql<number>`count(*)`,
    })
    .from(teams)
    .groupBy(teams.tournamentId);

  const playerCounts = await db
    .select({
      tournamentId: players.tournamentId,
      count: sql<number>`count(*)`,
    })
    .from(players)
    .groupBy(players.tournamentId);

  const teamCountMap = new Map(
    teamCounts.map((r) => [r.tournamentId, Number(r.count)]),
  );
  const playerCountMap = new Map(
    playerCounts.map((r) => [r.tournamentId, Number(r.count)]),
  );

  return rows.map((t) => ({
    id: t.id,
    slug: t.slug,
    name: t.name,
    status: t.status as TournamentStatus,
    structure: t.structure as TournamentStructure,
    draftPickSeconds: t.draftPickSeconds,
    groupBestOf: t.groupBestOf as GroupSeriesBestOf,
    playoffBestOf: t.playoffBestOf as PlayoffSeriesBestOf,
    grandFinalBestOf: t.grandFinalBestOf as PlayoffSeriesBestOf,
    teamCount: teamCountMap.get(t.id) ?? 0,
    playerCount: playerCountMap.get(t.id) ?? 0,
    version: t.version,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  }));
}

export async function getTournamentSummaryBySlug(
  slug: string,
): Promise<TournamentSummaryDTO | null> {
  const [t] = await db
    .select()
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .limit(1);

  if (!t) return null;

  const [teamCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(teams)
    .where(eq(teams.tournamentId, t.id));
  const [playerCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(players)
    .where(eq(players.tournamentId, t.id));

  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    status: t.status as TournamentStatus,
    structure: t.structure as TournamentStructure,
    draftPickSeconds: t.draftPickSeconds,
    groupBestOf: t.groupBestOf as GroupSeriesBestOf,
    playoffBestOf: t.playoffBestOf as PlayoffSeriesBestOf,
    grandFinalBestOf: t.grandFinalBestOf as PlayoffSeriesBestOf,
    teamCount: Number(teamCountRow?.count ?? 0),
    playerCount: Number(playerCountRow?.count ?? 0),
    version: t.version,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

export async function getTournamentSnapshot(
  slug: string,
): Promise<TournamentSnapshotDTO | null> {
  return buildTournamentSnapshotBySlug(slug);
}

export interface TournamentHeaderViewerAccess {
  role: UserRole | null;
  isAdmin: boolean;
  captainTeamId: string | null;
}

export async function getTournamentHeaderViewerAccess(
  tournamentId: string,
): Promise<TournamentHeaderViewerAccess> {
  const session = await getCurrentSession();
  if (!session) {
    return { role: null, isAdmin: false, captainTeamId: null };
  }

  if (session.role === "ADMIN") {
    return { role: "ADMIN", isAdmin: true, captainTeamId: null };
  }

  if (session.role !== "CAPTAIN") {
    return { role: session.role, isAdmin: false, captainTeamId: null };
  }

  const [team] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(
      and(
        eq(teams.tournamentId, tournamentId),
        eq(teams.captainUserId, session.userId),
      ),
    )
    .limit(1);

  return {
    role: session.role,
    isAdmin: false,
    captainTeamId: team?.id ?? null,
  };
}

export type AdminPageAuthStatus = "UNAUTHENTICATED" | "FORBIDDEN" | "OK";

export async function getAdminTournamentIndexData(): Promise<{
  authenticated: boolean;
  authStatus: AdminPageAuthStatus;
  tournaments: TournamentSummaryDTO[];
}> {
  const session = await getCurrentSession();
  if (!session) {
    return {
      authenticated: false,
      authStatus: "UNAUTHENTICATED",
      tournaments: [],
    };
  }
  if (session.role !== "ADMIN") {
    return {
      authenticated: false,
      authStatus: "FORBIDDEN",
      tournaments: [],
    };
  }
  const list = await listTournaments();
  return { authenticated: true, authStatus: "OK", tournaments: list };
}

export async function getAdminTournamentPanelData(slug: string): Promise<{
  authenticated: boolean;
  authStatus: AdminPageAuthStatus;
  snapshot: TournamentSnapshotDTO | null;
  draftPreconditions: DraftPreconditionResult | null;
}> {
  const session = await getCurrentSession();
  if (!session) {
    return {
      authenticated: false,
      authStatus: "UNAUTHENTICATED",
      snapshot: null,
      draftPreconditions: null,
    };
  }
  if (session.role !== "ADMIN") {
    return {
      authenticated: false,
      authStatus: "FORBIDDEN",
      snapshot: null,
      draftPreconditions: null,
    };
  }

  const snapshot = await buildTournamentSnapshotBySlug(slug);
  if (!snapshot) {
    return {
      authenticated: true,
      authStatus: "OK",
      snapshot: null,
      draftPreconditions: null,
    };
  }

  const allPlayers = [
    ...snapshot.availablePool,
    ...snapshot.teams.flatMap((team) => team.roster),
  ];

  const draftPreconditions = validateDraftPreconditions({
    tournamentId: snapshot.tournament.id,
    teams: snapshot.teams,
    players: allPlayers,
  });

  return {
    authenticated: true,
    authStatus: "OK",
    snapshot,
    draftPreconditions,
  };
}
