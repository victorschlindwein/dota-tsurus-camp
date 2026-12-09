import "server-only";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { computeGroupStandings } from "@/features/tournament/standings-engine";
import { resolveEffectivePlayerSteamFields } from "@/features/steam/steam-utils";
import { db, type DbExecutor } from "@/server/db/client";
import {
  botAccounts,
  matchGameCommands,
  matchGameLogs,
  matchGames,
  matches,
  players,
  teams,
  tournaments,
  users,
} from "@/server/db/schema";
import { resolveBotAccountsOnline } from "@/server/realtime/bot-signals";
import {
  getTournamentMatchesPublic,
  getTournamentTeamsPublic,
} from "@/server/realtime/snapshot-builder";
import {
  toMatchGameAdminDTO,
  type MatchGameCommandRow,
  type MatchGameLogRow,
} from "./match-game-dto";
import {
  BOT_LOBBY_CONFIG_DEFAULTS,
  type BotAccountState,
  type BotLobbyConfig,
} from "@/types/domain";
import type {
  BotAccountStatusDTO,
  CaptainLobbyAccessDTO,
  GroupStandingRowDTO,
  MatchDTO,
  MatchGameAdminDTO,
  MatchSteamReadinessDTO,
} from "@/types/realtime";

const ADMIN_LOG_LIMIT = 50;

export async function getTournamentMatchesData(tournamentId: string): Promise<{
  matches: MatchDTO[];
  standings: GroupStandingRowDTO[];
  hasUnresolvedTie: boolean;
}> {
  const teams = await getTournamentTeamsPublic(tournamentId);
  const matches = await getTournamentMatchesPublic(tournamentId);
  const { standings, hasUnresolvedTie } = computeGroupStandings(
    teams.map((t) => ({ id: t.id, name: t.name, tag: t.tag })),
    matches,
  );
  return { matches, standings, hasUnresolvedTie };
}

/** `BotLobbyConfig` do campeonato com os padrões aplicados. */
export async function getTournamentBotLobbyConfig(
  tournamentId: string,
  executor: DbExecutor = db,
): Promise<BotLobbyConfig & typeof BOT_LOBBY_CONFIG_DEFAULTS> {
  const [row] = await executor
    .select({ config: tournaments.botLobbyConfig })
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .limit(1);
  return { ...BOT_LOBBY_CONFIG_DEFAULTS, ...(row?.config ?? {}) };
}

/**
 * Prontidão de Steam dos jogadores dos dois times (Spec 05b `botLobbyReady`),
 * para o aviso de "Steam pendente" ao agendar com bot.
 */
export async function getMatchSteamReadiness(
  matchId: string,
  executor: DbExecutor = db,
): Promise<MatchSteamReadinessDTO | null> {
  const [match] = await executor
    .select({ teamAId: matches.teamAId, teamBId: matches.teamBId })
    .from(matches)
    .where(eq(matches.id, matchId))
    .limit(1);
  if (!match) return null;
  const teamIds = [match.teamAId, match.teamBId].filter(
    (id): id is string => id !== null,
  );
  if (teamIds.length === 0) {
    return { matchId, teams: [], pendingPlayers: [] };
  }

  const teamRows = await executor
    .select({ id: teams.id, name: teams.name, tag: teams.tag })
    .from(teams)
    .where(inArray(teams.id, teamIds));
  const playerRows = await executor
    .select({
      id: players.id,
      teamId: players.teamId,
      nickname: players.nickname,
      isCaptain: players.isCaptain,
      draftSlot: players.draftSlot,
      steamId64: players.steamId64,
      steamAccountId32: players.steamAccountId32,
      userSteamId64: users.steamId64,
      userSteamAccountId32: users.steamAccountId32,
    })
    .from(players)
    .leftJoin(users, eq(players.userId, users.id))
    .where(inArray(players.teamId, teamIds))
    .orderBy(asc(players.draftSlot), asc(players.nickname));

  const result: MatchSteamReadinessDTO = {
    matchId,
    teams: [],
    pendingPlayers: [],
  };
  for (const teamId of teamIds) {
    const team = teamRows.find((t) => t.id === teamId);
    if (!team) continue;
    const roster = playerRows
      .filter((p) => p.teamId === teamId)
      .map((p) => {
        const steam = resolveEffectivePlayerSteamFields(
          { steamId64: p.steamId64, steamAccountId32: p.steamAccountId32 },
          {
            steamId64: p.userSteamId64,
            steamAccountId32: p.userSteamAccountId32,
          },
        );
        return {
          playerId: p.id,
          nickname: p.nickname,
          isCaptain: p.isCaptain,
          botLobbyReady: steam.botLobbyReady,
        };
      });
    result.teams.push({
      teamId,
      teamName: team.name,
      teamTag: team.tag,
      players: roster,
    });
    for (const p of roster) {
      if (!p.botLobbyReady) {
        result.pendingPlayers.push({
          playerId: p.playerId,
          nickname: p.nickname,
          teamId,
        });
      }
    }
  }
  return result;
}

/** Jogos da série com dados de admin (senha, observação, logs, comandos pendentes). */
export async function getMatchGamesAdmin(
  matchId: string,
  executor: DbExecutor = db,
): Promise<MatchGameAdminDTO[]> {
  const [match] = await executor
    .select({
      tournamentId: matches.tournamentId,
      botEnabled: matches.botEnabled,
    })
    .from(matches)
    .where(eq(matches.id, matchId))
    .limit(1);
  if (!match) return [];

  const rows = await executor
    .select()
    .from(matchGames)
    .where(eq(matchGames.matchId, matchId))
    .orderBy(asc(matchGames.gameNumber));
  if (rows.length === 0) return [];
  const gameIds = rows.map((r) => r.id);

  const logs = await executor
    .select()
    .from(matchGameLogs)
    .where(inArray(matchGameLogs.gameId, gameIds))
    .orderBy(desc(matchGameLogs.createdAt), desc(matchGameLogs.id));
  const pending = await executor
    .select()
    .from(matchGameCommands)
    .where(
      and(
        inArray(matchGameCommands.gameId, gameIds),
        isNull(matchGameCommands.consumedAt),
      ),
    )
    .orderBy(asc(matchGameCommands.createdAt));

  const config = await getTournamentBotLobbyConfig(
    match.tournamentId,
    executor,
  );
  const ctx = {
    now: Date.now(),
    leadMinutes: config.leadMinutes,
    seriesBotEnabled: match.botEnabled,
  };

  const logsByGame = new Map<string, MatchGameLogRow[]>();
  for (const l of logs) {
    const list = logsByGame.get(l.gameId) ?? [];
    if (list.length < ADMIN_LOG_LIMIT) list.push(l);
    logsByGame.set(l.gameId, list);
  }
  const commandsByGame = new Map<string, MatchGameCommandRow[]>();
  for (const c of pending) {
    const list = commandsByGame.get(c.gameId) ?? [];
    list.push(c);
    commandsByGame.set(c.gameId, list);
  }

  return rows.map((r) =>
    toMatchGameAdminDTO(
      r,
      rows,
      ctx,
      logsByGame.get(r.id) ?? [],
      commandsByGame.get(r.id) ?? [],
    ),
  );
}

const LOBBY_ACCESS_STATUSES = [
  "CREATING_LOBBY",
  "WAITING_PLAYERS",
  "WAITING_PDG",
  "COUNTDOWN",
  "IN_PROGRESS",
] as const;

/**
 * Nome e senha das salas abertas em que o usuário é capitão de um dos dois
 * times (D5). Nunca trafega via SSE.
 */
export async function getCaptainLobbyAccess(
  sessionUserId: string,
  executor: DbExecutor = db,
): Promise<CaptainLobbyAccessDTO[]> {
  const captainPlayers = await executor
    .select({ id: players.id })
    .from(players)
    .where(eq(players.userId, sessionUserId));
  const captainPlayerIds = captainPlayers.map((p) => p.id);

  const captainTeams = await executor
    .select({ id: teams.id })
    .from(teams)
    .where(
      captainPlayerIds.length > 0
        ? or(
            eq(teams.captainUserId, sessionUserId),
            inArray(teams.captainPlayerId, captainPlayerIds),
          )
        : eq(teams.captainUserId, sessionUserId),
    );
  const teamIds = captainTeams.map((t) => t.id);
  if (teamIds.length === 0) return [];

  const rows = await executor
    .select({
      gameId: matchGames.id,
      lobbyName: matchGames.lobbyName,
      lobbyPassword: matchGames.lobbyPassword,
    })
    .from(matchGames)
    .innerJoin(matches, eq(matches.id, matchGames.matchId))
    .where(
      and(
        inArray(matchGames.status, [...LOBBY_ACCESS_STATUSES]),
        or(
          inArray(matches.teamAId, teamIds),
          inArray(matches.teamBId, teamIds),
        ),
      ),
    )
    .orderBy(asc(matchGames.scheduledAt));

  return rows
    .filter((r) => r.lobbyName !== null || r.lobbyPassword !== null)
    .map((r) => ({
      gameId: r.gameId,
      lobbyName: r.lobbyName,
      lobbyPassword: r.lobbyPassword,
    }));
}

/** Estado das contas do bot (online por heartbeat no Redis, fallback no banco). */
export async function getBotAccountsStatus(
  executor: DbExecutor = db,
): Promise<BotAccountStatusDTO[]> {
  const rows = await executor
    .select()
    .from(botAccounts)
    .orderBy(asc(botAccounts.id));
  const online = await resolveBotAccountsOnline(rows);
  return rows.map((r) => ({
    id: r.id,
    personaName: r.personaName,
    state: r.state as BotAccountState,
    online: Boolean(online.get(r.id)) && r.isEnabled,
    currentGameId: r.currentGameId,
    lastHeartbeatAt: r.lastHeartbeatAt ? r.lastHeartbeatAt.getTime() : null,
    botVersion: r.botVersion,
  }));
}
