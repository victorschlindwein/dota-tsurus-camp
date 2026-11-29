import { asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import {
  draftPicks,
  draftSessions,
  matches,
  players,
  teams,
  tournamentEvents,
  tournaments,
} from "@/server/db/schema";
import { parseRolesJson } from "@/lib/utils";
import { buildPickOrderTeamIds } from "@/features/draft/draft-engine";
import { computeGroupStandings } from "@/features/tournament/standings-engine";
import type {
  DraftSessionState,
  MatchStage,
  MatchStatus,
  PickSource,
  PlayerDTO,
  PlayerStatus,
  TeamDTO,
  TournamentStatus,
} from "@/types/domain";
import type {
  DraftPickDTO,
  DraftSessionDTO,
  MatchDTO,
  TournamentLiveEvent,
  TournamentSnapshotDTO,
} from "@/types/realtime";

/**
 * Queries public PlayerDTO rows for a tournament (explicitly excluding username, passwordHash, role).
 */
export function getTournamentPlayersPublic(tournamentId: string): PlayerDTO[] {
  const rows = db
    .select({
      id: players.id,
      tournamentId: players.tournamentId,
      nickname: players.nickname,
      mmr: players.mmr,
      rankLabel: players.rankLabel,
      rolesJson: players.rolesJson,
      status: players.status,
      teamId: players.teamId,
      isCaptain: players.isCaptain,
      draftSlot: players.draftSlot,
    })
    .from(players)
    .where(eq(players.tournamentId, tournamentId))
    .orderBy(asc(players.createdAt), asc(players.nickname))
    .all();

  return rows.map((r) => ({
    id: r.id,
    tournamentId: r.tournamentId,
    nickname: r.nickname,
    mmr: r.mmr,
    rankLabel: r.rankLabel,
    roles: parseRolesJson(r.rolesJson),
    status: r.status as PlayerStatus,
    teamId: r.teamId,
    isCaptain: r.isCaptain === 1,
    draftSlot: r.draftSlot,
  }));
}

/**
 * Queries public TeamDTO rows (excluding captainTokenHash) with nested sorted roster.
 */
export function getTournamentTeamsPublic(
  tournamentId: string,
  allPlayers?: PlayerDTO[],
): TeamDTO[] {
  const teamRows = db
    .select({
      id: teams.id,
      tournamentId: teams.tournamentId,
      name: teams.name,
      tag: teams.tag,
      draftOrder: teams.draftOrder,
      captainPlayerId: teams.captainPlayerId,
      seed: teams.seed,
      createdAt: teams.createdAt,
    })
    .from(teams)
    .where(eq(teams.tournamentId, tournamentId))
    .orderBy(asc(teams.draftOrder), asc(teams.createdAt))
    .all();

  const playerList = allPlayers ?? getTournamentPlayersPublic(tournamentId);
  const byTeam = new Map<string, PlayerDTO[]>();
  for (const p of playerList) {
    if (!p.teamId) continue;
    const list = byTeam.get(p.teamId);
    if (list) list.push(p);
    else byTeam.set(p.teamId, [p]);
  }

  for (const roster of byTeam.values()) {
    roster.sort((a, b) => (a.draftSlot ?? 99) - (b.draftSlot ?? 99));
  }

  return teamRows.map((t) => ({
    id: t.id,
    tournamentId: t.tournamentId,
    name: t.name,
    tag: t.tag,
    draftOrder: t.draftOrder,
    captainPlayerId: t.captainPlayerId,
    seed: t.seed,
    roster: byTeam.get(t.id) ?? [],
  }));
}

export function getTournamentDraftSessionPublic(
  tournamentId: string,
  teamsList?: TeamDTO[],
): DraftSessionDTO | null {
  const row = db
    .select()
    .from(draftSessions)
    .where(eq(draftSessions.tournamentId, tournamentId))
    .get();

  if (!row) return null;

  const publicTeams = teamsList ?? getTournamentTeamsPublic(tournamentId);
  let pickOrderTeamIds: string[] = [];
  if (
    publicTeams.length >= 4 &&
    publicTeams.every((t) => t.draftOrder !== null)
  ) {
    try {
      pickOrderTeamIds = buildPickOrderTeamIds(publicTeams);
    } catch {
      pickOrderTeamIds = [];
    }
  }

  return {
    id: row.id,
    tournamentId: row.tournamentId,
    state: row.state as DraftSessionState,
    totalTeams: row.totalTeams,
    totalRounds: row.totalRounds,
    currentPickIndex: row.currentPickIndex,
    currentRound: row.currentRound,
    currentTeamId: row.currentTeamId,
    turnStartedAt: row.turnStartedAt,
    turnEndsAt: row.turnEndsAt,
    pausedRemainingMs: row.pausedRemainingMs,
    pickOrderTeamIds,
  };
}

export function getTournamentDraftPicksPublic(
  tournamentId: string,
): DraftPickDTO[] {
  const rows = db
    .select({
      id: draftPicks.id,
      pickIndex: draftPicks.pickIndex,
      roundNumber: draftPicks.roundNumber,
      pickInRound: draftPicks.pickInRound,
      teamId: draftPicks.teamId,
      playerId: draftPicks.playerId,
      pickSource: draftPicks.pickSource,
      pickedAt: draftPicks.pickedAt,
      playerNickname: players.nickname,
      playerRolesJson: players.rolesJson,
      playerMmr: players.mmr,
      playerRankLabel: players.rankLabel,
    })
    .from(draftPicks)
    .innerJoin(players, eq(draftPicks.playerId, players.id))
    .where(eq(draftPicks.tournamentId, tournamentId))
    .orderBy(asc(draftPicks.pickIndex))
    .all();

  return rows.map((r) => ({
    id: r.id,
    pickIndex: r.pickIndex,
    roundNumber: r.roundNumber,
    pickInRound: r.pickInRound,
    teamId: r.teamId,
    playerId: r.playerId,
    playerNickname: r.playerNickname,
    playerRoles: parseRolesJson(r.playerRolesJson),
    playerMmr: r.playerMmr,
    playerRankLabel: r.playerRankLabel,
    pickSource: r.pickSource as PickSource,
    pickedAt: r.pickedAt,
  }));
}

export function getTournamentMatchesPublic(tournamentId: string): MatchDTO[] {
  const rows = db
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.roundNumber), asc(matches.matchOrder))
    .all();

  return rows.map((m) => ({
    id: m.id,
    stage: m.stage as MatchStage,
    bracketSlot: m.bracketSlot,
    roundNumber: m.roundNumber,
    matchOrder: m.matchOrder,
    bestOf: m.bestOf,
    teamAId: m.teamAId,
    teamBId: m.teamBId,
    scoreTeamA: m.scoreTeamA,
    scoreTeamB: m.scoreTeamB,
    killsTeamA: m.killsTeamA,
    killsTeamB: m.killsTeamB,
    isWalkover: m.isWalkover === 1,
    winnerTeamId: m.winnerTeamId,
    loserTeamId: m.loserTeamId,
    status: m.status as MatchStatus,
    nextWinnerMatchId: m.nextWinnerMatchId,
    nextWinnerSlot: m.nextWinnerSlot as "A" | "B" | null,
    nextLoserMatchId: m.nextLoserMatchId,
    nextLoserSlot: m.nextLoserSlot as "A" | "B" | null,
    finishedAt: m.finishedAt,
  }));
}

export function buildTournamentSnapshotById(
  tournamentId: string,
): TournamentSnapshotDTO | null {
  const t = db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .get();

  if (!t) return null;

  const allPlayers = getTournamentPlayersPublic(t.id);
  const publicTeams = getTournamentTeamsPublic(t.id, allPlayers);
  const availablePool = allPlayers.filter(
    (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
  );
  const draftSession = getTournamentDraftSessionPublic(t.id, publicTeams);
  const picks = getTournamentDraftPicksPublic(t.id);
  const matchList = getTournamentMatchesPublic(t.id);
  const { standings, hasUnresolvedTie } = computeGroupStandings(
    publicTeams.map((team) => ({
      id: team.id,
      name: team.name,
      tag: team.tag,
    })),
    matchList,
  );

  return {
    tournament: {
      id: t.id,
      slug: t.slug,
      name: t.name,
      status: t.status as TournamentStatus,
      draftPickSeconds: t.draftPickSeconds,
      groupBestOf: t.groupBestOf,
      playoffBestOf: t.playoffBestOf,
      grandFinalBestOf: t.grandFinalBestOf,
      version: t.version,
    },
    teams: publicTeams,
    availablePool,
    draftSession,
    picks,
    matches: matchList,
    standings,
    hasUnresolvedTie,
  };
}

export function buildTournamentSnapshotBySlug(
  slug: string,
): TournamentSnapshotDTO | null {
  const t = db
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .get();

  if (!t) return null;
  return buildTournamentSnapshotById(t.id);
}

export function getLatestEventSeq(tournamentId: string): number {
  const row = db
    .select({ seq: tournamentEvents.seq })
    .from(tournamentEvents)
    .where(eq(tournamentEvents.tournamentId, tournamentId))
    .orderBy(desc(tournamentEvents.seq))
    .limit(1)
    .get();
  return row?.seq ?? 0;
}

type EventPayloadWithoutHeader =
  | Omit<
      Extract<TournamentLiveEvent, { type: "draft_state_changed" }>,
      "seq" | "serverTime" | "tournamentId"
    >
  | Omit<
      Extract<TournamentLiveEvent, { type: "draft_pick_committed" }>,
      "seq" | "serverTime" | "tournamentId"
    >
  | Omit<
      Extract<TournamentLiveEvent, { type: "draft_corrected" }>,
      "seq" | "serverTime" | "tournamentId"
    >
  | Omit<
      Extract<TournamentLiveEvent, { type: "match_updated" }>,
      "seq" | "serverTime" | "tournamentId"
    >
  | Omit<
      Extract<TournamentLiveEvent, { type: "tournament_phase_changed" }>,
      "seq" | "serverTime" | "tournamentId"
    >
  | Omit<
      Extract<TournamentLiveEvent, { type: "roster_updated" }>,
      "seq" | "serverTime" | "tournamentId"
    >;

/**
 * Persists an incremental SSE event in `tournament_events`, bumps tournament version,
 * and updates draft_sessions.event_seq when present. Must be called inside a write transaction.
 */
export function recordTournamentEventInTx(
  tournamentId: string,
  payload: EventPayloadWithoutHeader,
  now = Date.now(),
): TournamentLiveEvent {
  const nextSeq = getLatestEventSeq(tournamentId) + 1;

  const fullEvent: TournamentLiveEvent = {
    seq: nextSeq,
    serverTime: now,
    tournamentId,
    ...payload,
  } as TournamentLiveEvent;

  db.update(tournaments)
    .set({
      version: sql`${tournaments.version} + 1`,
      updatedAt: now,
    })
    .where(eq(tournaments.id, tournamentId))
    .run();

  db.update(draftSessions)
    .set({ eventSeq: nextSeq, updatedAt: now })
    .where(eq(draftSessions.tournamentId, tournamentId))
    .run();

  db.insert(tournamentEvents)
    .values({
      tournamentId,
      seq: nextSeq,
      eventType: fullEvent.type,
      payloadJson: JSON.stringify(fullEvent),
      createdAt: now,
    })
    .run();

  return fullEvent;
}
