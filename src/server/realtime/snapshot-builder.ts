import { asc, desc, eq, sql } from "drizzle-orm";
import { db, type DbExecutor } from "@/server/db/client";
import {
  draftPicks,
  draftSessions,
  matchGames,
  matches,
  players,
  teams,
  tournamentEvents,
  tournaments,
  users,
} from "@/server/db/schema";
import { resolveEffectivePlayerSteamFields } from "@/features/steam/steam-utils";
import { isValidPlayerRole, normalizePlayerRoles } from "@/lib/utils";
import { buildPickOrderTeamIds } from "@/features/draft/draft-engine";
import { computeGroupStandings } from "@/features/tournament/standings-engine";
import {
  buildSeriesGamesView,
  type MatchGameRow,
} from "@/features/match/match-game-dto";
import {
  BOT_LOBBY_CONFIG_DEFAULTS,
  type DraftSessionState,
  type MatchStage,
  type MatchStatus,
  type PickSource,
  type PlayerDTO,
  type PlayerRole,
  type PlayerStatus,
  type TeamDTO,
  type TournamentStatus,
} from "@/types/domain";
import type {
  DraftPickDTO,
  DraftSessionDTO,
  MatchDTO,
  TournamentLiveEvent,
  TournamentSnapshotDTO,
} from "@/types/realtime";

function normalizeRolesColumn(roles: unknown): PlayerRole[] {
  if (!Array.isArray(roles)) return ["POS_1"];
  const normalized = normalizePlayerRoles(roles.filter(isValidPlayerRole));
  return normalized.length > 0 ? normalized : ["POS_1"];
}

/**
 * Queries public PlayerDTO rows for a tournament (explicitly excluding userId or user credentials).
 */
export async function getTournamentPlayersPublic(
  tournamentId: string,
  executor: DbExecutor = db,
): Promise<PlayerDTO[]> {
  const rows = await executor
    .select({
      id: players.id,
      tournamentId: players.tournamentId,
      nickname: players.nickname,
      mmr: players.mmr,
      rankLabel: players.rankLabel,
      roles: players.roles,
      status: players.status,
      teamId: players.teamId,
      isCaptain: players.isCaptain,
      draftSlot: players.draftSlot,
      playerSteamId64: players.steamId64,
      playerSteamAccountId32: players.steamAccountId32,
      playerSteamProfileUrl: players.steamProfileUrl,
      playerSteamPersonaName: players.steamPersonaName,
      playerSteamAvatarUrl: players.steamAvatarUrl,
      playerDotaRankTier: players.dotaRankTier,
      playerSteamSyncedAt: players.steamSyncedAt,
      userSteamId64: users.steamId64,
      userSteamAccountId32: users.steamAccountId32,
      userSteamProfileUrl: users.steamProfileUrl,
      userSteamPersonaName: users.steamPersonaName,
      userSteamAvatarUrl: users.steamAvatarUrl,
      userDotaRankTier: users.dotaRankTier,
      userSteamSyncedAt: users.steamSyncedAt,
    })
    .from(players)
    .leftJoin(users, eq(players.userId, users.id))
    .where(eq(players.tournamentId, tournamentId))
    .orderBy(asc(players.createdAt), asc(players.nickname));

  return rows.map((r) => {
    const steam = resolveEffectivePlayerSteamFields(
      {
        steamId64: r.playerSteamId64,
        steamAccountId32: r.playerSteamAccountId32,
        steamProfileUrl: r.playerSteamProfileUrl,
        steamPersonaName: r.playerSteamPersonaName,
        steamAvatarUrl: r.playerSteamAvatarUrl,
        dotaRankTier: r.playerDotaRankTier,
        steamSyncedAt: r.playerSteamSyncedAt,
      },
      {
        steamId64: r.userSteamId64,
        steamAccountId32: r.userSteamAccountId32,
        steamProfileUrl: r.userSteamProfileUrl,
        steamPersonaName: r.userSteamPersonaName,
        steamAvatarUrl: r.userSteamAvatarUrl,
        dotaRankTier: r.userDotaRankTier,
        steamSyncedAt: r.userSteamSyncedAt,
      },
    );

    return {
      id: r.id,
      tournamentId: r.tournamentId,
      nickname: r.nickname,
      mmr: r.mmr,
      rankLabel: r.rankLabel,
      roles: normalizeRolesColumn(r.roles),
      status: r.status as PlayerStatus,
      teamId: r.teamId,
      isCaptain: r.isCaptain,
      draftSlot: r.draftSlot,
      ...steam,
    };
  });
}

/**
 * Queries public TeamDTO rows (excluding captainTokenHash and captainUserId) with nested sorted roster.
 */
export async function getTournamentTeamsPublic(
  tournamentId: string,
  allPlayers?: PlayerDTO[],
  executor: DbExecutor = db,
): Promise<TeamDTO[]> {
  const teamRows = await executor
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
    .orderBy(asc(teams.draftOrder), asc(teams.createdAt));

  const playerList =
    allPlayers ?? (await getTournamentPlayersPublic(tournamentId, executor));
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

export async function getTournamentDraftSessionPublic(
  tournamentId: string,
  teamsList?: TeamDTO[],
  executor: DbExecutor = db,
): Promise<DraftSessionDTO | null> {
  const [row] = await executor
    .select()
    .from(draftSessions)
    .where(eq(draftSessions.tournamentId, tournamentId))
    .limit(1);

  if (!row) return null;

  const publicTeams =
    teamsList ??
    (await getTournamentTeamsPublic(tournamentId, undefined, executor));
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

export async function getTournamentDraftPicksPublic(
  tournamentId: string,
  executor: DbExecutor = db,
): Promise<DraftPickDTO[]> {
  const rows = await executor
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
      playerRoles: players.roles,
      playerMmr: players.mmr,
      playerRankLabel: players.rankLabel,
    })
    .from(draftPicks)
    .innerJoin(players, eq(draftPicks.playerId, players.id))
    .where(eq(draftPicks.tournamentId, tournamentId))
    .orderBy(asc(draftPicks.pickIndex));

  return rows.map((r) => ({
    id: r.id,
    pickIndex: r.pickIndex,
    roundNumber: r.roundNumber,
    pickInRound: r.pickInRound,
    teamId: r.teamId,
    playerId: r.playerId,
    playerNickname: r.playerNickname,
    playerRoles: normalizeRolesColumn(r.playerRoles),
    playerMmr: r.playerMmr,
    playerRankLabel: r.playerRankLabel,
    pickSource: r.pickSource as PickSource,
    pickedAt: r.pickedAt,
  }));
}

export async function getTournamentMatchesPublic(
  tournamentId: string,
  executor: DbExecutor = db,
): Promise<MatchDTO[]> {
  const rows = await executor
    .select()
    .from(matches)
    .where(eq(matches.tournamentId, tournamentId))
    .orderBy(asc(matches.roundNumber), asc(matches.matchOrder));

  // Spec 09: agenda e estado de cada jogo da série (sem senha/logs).
  const gameRows = await executor
    .select()
    .from(matchGames)
    .where(eq(matchGames.tournamentId, tournamentId))
    .orderBy(asc(matchGames.matchId), asc(matchGames.gameNumber));
  const gamesByMatch = new Map<string, MatchGameRow[]>();
  for (const g of gameRows) {
    const list = gamesByMatch.get(g.matchId);
    if (list) list.push(g);
    else gamesByMatch.set(g.matchId, [g]);
  }
  let leadMinutes = BOT_LOBBY_CONFIG_DEFAULTS.leadMinutes;
  if (gameRows.length > 0) {
    const [t] = await executor
      .select({ botLobbyConfig: tournaments.botLobbyConfig })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .limit(1);
    leadMinutes = t?.botLobbyConfig?.leadMinutes ?? leadMinutes;
  }
  const now = Date.now();

  return rows.map((m) => {
    const status = m.status as MatchStatus;
    const view = buildSeriesGamesView(gamesByMatch.get(m.id) ?? [], status, {
      now,
      leadMinutes,
      seriesBotEnabled: m.botEnabled,
    });
    return {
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
      isWalkover: m.isWalkover,
      winnerTeamId: m.winnerTeamId,
      loserTeamId: m.loserTeamId,
      status,
      nextWinnerMatchId: m.nextWinnerMatchId,
      nextWinnerSlot: m.nextWinnerSlot as "A" | "B" | null,
      nextLoserMatchId: m.nextLoserMatchId,
      nextLoserSlot: m.nextLoserSlot as "A" | "B" | null,
      finishedAt: m.finishedAt,
      scheduledAt: m.scheduledAt ? m.scheduledAt.getTime() : null,
      botEnabled: m.botEnabled,
      games: view.games,
      nextGame: view.nextGame,
    };
  });
}

export async function buildTournamentSnapshotById(
  tournamentId: string,
  executor: DbExecutor = db,
): Promise<TournamentSnapshotDTO | null> {
  const [t] = await executor
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .limit(1);

  if (!t) return null;

  const allPlayers = await getTournamentPlayersPublic(t.id, executor);
  const publicTeams = await getTournamentTeamsPublic(
    t.id,
    allPlayers,
    executor,
  );
  const availablePool = allPlayers.filter(
    (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
  );
  const draftSession = await getTournamentDraftSessionPublic(
    t.id,
    publicTeams,
    executor,
  );
  const picks = await getTournamentDraftPicksPublic(t.id, executor);
  const matchList = await getTournamentMatchesPublic(t.id, executor);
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

export async function buildTournamentSnapshotBySlug(
  slug: string,
  executor: DbExecutor = db,
): Promise<TournamentSnapshotDTO | null> {
  const [t] = await executor
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .limit(1);

  if (!t) return null;
  return buildTournamentSnapshotById(t.id, executor);
}

export async function getLatestEventSeq(
  tournamentId: string,
  executor: DbExecutor = db,
): Promise<number> {
  const [row] = await executor
    .select({ seq: tournamentEvents.seq })
    .from(tournamentEvents)
    .where(eq(tournamentEvents.tournamentId, tournamentId))
    .orderBy(desc(tournamentEvents.seq))
    .limit(1);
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
      Extract<TournamentLiveEvent, { type: "match_game_updated" }>,
      "seq" | "serverTime" | "tournamentId"
    >
  | Omit<
      Extract<TournamentLiveEvent, { type: "tournament_phase_changed" }>,
      "seq" | "serverTime" | "tournamentId"
    >
  | Omit<
      Extract<TournamentLiveEvent, { type: "roster_updated" }>,
      "seq" | "serverTime" | "tournamentId"
    >
  | Omit<
      Extract<TournamentLiveEvent, { type: "DRAFT_CHAT_MESSAGE" }>,
      "seq" | "serverTime" | "tournamentId"
    >;

/**
 * Persists an incremental SSE event in `tournament_events`, bumps tournament version,
 * and updates draft_sessions.event_seq when present. Must be called inside a write transaction.
 */
export async function recordTournamentEventInTx(
  executor: DbExecutor,
  tournamentId: string,
  payload: EventPayloadWithoutHeader,
  now = Date.now(),
): Promise<TournamentLiveEvent> {
  const nextSeq = (await getLatestEventSeq(tournamentId, executor)) + 1;

  const fullEvent: TournamentLiveEvent = {
    seq: nextSeq,
    serverTime: now,
    tournamentId,
    ...payload,
  } as TournamentLiveEvent;

  await executor
    .update(tournaments)
    .set({
      version: sql`${tournaments.version} + 1`,
      updatedAt: now,
    })
    .where(eq(tournaments.id, tournamentId));

  await executor
    .update(draftSessions)
    .set({ eventSeq: nextSeq, updatedAt: now })
    .where(eq(draftSessions.tournamentId, tournamentId));

  await executor.insert(tournamentEvents).values({
    tournamentId,
    seq: nextSeq,
    eventType: fullEvent.type,
    payload: fullEvent,
    createdAt: now,
  });

  return fullEvent;
}

/**
 * Rebuilds teams & availablePool for a tournament and records a `roster_updated`
 * event inside the active write transaction.
 */
export async function recordRosterUpdatedEventInTx(
  executor: DbExecutor,
  tournamentId: string,
  now = Date.now(),
): Promise<TournamentLiveEvent> {
  const allPlayers = await getTournamentPlayersPublic(tournamentId, executor);
  const publicTeams = await getTournamentTeamsPublic(
    tournamentId,
    allPlayers,
    executor,
  );
  const availablePool = allPlayers.filter(
    (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
  );
  return recordTournamentEventInTx(
    executor,
    tournamentId,
    {
      type: "roster_updated",
      teams: publicTeams,
      availablePool,
    },
    now,
  );
}
