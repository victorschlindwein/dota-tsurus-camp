import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import {
  draftPicks,
  draftSessions,
  matches,
  players,
  teams,
  tournaments,
  users,
} from "@/server/db/schema";
import { getCurrentSession } from "@/server/auth/session";
import { resolveEffectivePlayerSteamFields } from "@/features/steam/steam-utils";
import { isValidPlayerRole, normalizePlayerRoles } from "@/lib/utils";
import type {
  DraftSessionState,
  MatchStage,
  MatchStatus,
  PickSource,
  PlayerDTO,
  PlayerRole,
  PlayerStatus,
  TeamDTO,
  TournamentStatus,
  UserRole,
} from "@/types/domain";
import type { DraftPickDTO, MatchDTO } from "@/types/realtime";

function normalizeRoles(roles: unknown): PlayerRole[] {
  if (!Array.isArray(roles)) return ["POS_1"];
  const normalized = normalizePlayerRoles(roles.filter(isValidPlayerRole));
  return normalized.length > 0 ? normalized : ["POS_1"];
}

export interface AdminUserDTO {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: number;
  updatedAt: number;
  linkedPlayers: Array<{
    playerId: string;
    nickname: string;
    tournamentId: string;
    tournamentSlug: string;
    tournamentName: string;
    teamId: string | null;
    isCaptain: boolean;
  }>;
  captainTeams: Array<{
    teamId: string;
    teamName: string;
    teamTag: string;
    tournamentId: string;
    tournamentSlug: string;
    tournamentName: string;
  }>;
}

export interface AdminUserLinkOptionTournamentDTO {
  id: string;
  slug: string;
  name: string;
  status: TournamentStatus;
  teams: Array<{
    id: string;
    name: string;
    tag: string;
    captainUserId: string | null;
    captainPlayerId: string | null;
  }>;
  players: Array<{
    id: string;
    nickname: string;
    userId: string | null;
    teamId: string | null;
    isCaptain: boolean;
    status: PlayerStatus;
    roles: PlayerRole[];
  }>;
}

export interface AdminUsersManagementData {
  users: AdminUserDTO[];
  tournaments: AdminUserLinkOptionTournamentDTO[];
}

/**
 * Lists all user accounts (explicitly excluding `passwordHash`) along with
 * tournaments, teams, and players available for admin linking.
 */
export async function listAdminUsersData(): Promise<AdminUsersManagementData> {
  const [userRows, tournamentRows, teamRows, playerRows] = await Promise.all([
    db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
        mustChangePassword: users.mustChangePassword,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .orderBy(asc(users.role), asc(users.username)),
    db
      .select({
        id: tournaments.id,
        slug: tournaments.slug,
        name: tournaments.name,
        status: tournaments.status,
      })
      .from(tournaments)
      .orderBy(desc(tournaments.createdAt)),
    db
      .select({
        id: teams.id,
        tournamentId: teams.tournamentId,
        name: teams.name,
        tag: teams.tag,
        captainUserId: teams.captainUserId,
        captainPlayerId: teams.captainPlayerId,
      })
      .from(teams)
      .orderBy(asc(teams.draftOrder), asc(teams.name)),
    db
      .select({
        id: players.id,
        tournamentId: players.tournamentId,
        userId: players.userId,
        nickname: players.nickname,
        teamId: players.teamId,
        isCaptain: players.isCaptain,
        status: players.status,
        roles: players.roles,
      })
      .from(players)
      .orderBy(asc(players.nickname)),
  ]);

  const tournamentById = new Map(tournamentRows.map((t) => [t.id, t]));
  const playersByUserId = new Map<string, AdminUserDTO["linkedPlayers"]>();
  const captainTeamsByUserId = new Map<string, AdminUserDTO["captainTeams"]>();

  const teamsByTournament = new Map<
    string,
    AdminUserLinkOptionTournamentDTO["teams"]
  >();
  for (const tm of teamRows) {
    const tList = teamsByTournament.get(tm.tournamentId) ?? [];
    tList.push({
      id: tm.id,
      name: tm.name,
      tag: tm.tag,
      captainUserId: tm.captainUserId,
      captainPlayerId: tm.captainPlayerId,
    });
    teamsByTournament.set(tm.tournamentId, tList);

    if (tm.captainUserId) {
      const tournament = tournamentById.get(tm.tournamentId);
      if (tournament) {
        const capList = captainTeamsByUserId.get(tm.captainUserId) ?? [];
        capList.push({
          teamId: tm.id,
          teamName: tm.name,
          teamTag: tm.tag,
          tournamentId: tournament.id,
          tournamentSlug: tournament.slug,
          tournamentName: tournament.name,
        });
        captainTeamsByUserId.set(tm.captainUserId, capList);
      }
    }
  }

  const playersByTournament = new Map<
    string,
    AdminUserLinkOptionTournamentDTO["players"]
  >();
  for (const p of playerRows) {
    const pList = playersByTournament.get(p.tournamentId) ?? [];
    pList.push({
      id: p.id,
      nickname: p.nickname,
      userId: p.userId,
      teamId: p.teamId,
      isCaptain: p.isCaptain,
      status: p.status as PlayerStatus,
      roles: normalizeRoles(p.roles),
    });
    playersByTournament.set(p.tournamentId, pList);

    if (p.userId) {
      const tournament = tournamentById.get(p.tournamentId);
      if (tournament) {
        const linked = playersByUserId.get(p.userId) ?? [];
        linked.push({
          playerId: p.id,
          nickname: p.nickname,
          tournamentId: tournament.id,
          tournamentSlug: tournament.slug,
          tournamentName: tournament.name,
          teamId: p.teamId,
          isCaptain: p.isCaptain,
        });
        playersByUserId.set(p.userId, linked);
      }
    }
  }

  return {
    users: userRows.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role as UserRole,
      isActive: u.isActive,
      mustChangePassword: u.mustChangePassword,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
      linkedPlayers: playersByUserId.get(u.id) ?? [],
      captainTeams: captainTeamsByUserId.get(u.id) ?? [],
    })),
    tournaments: tournamentRows.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      status: t.status as TournamentStatus,
      teams: teamsByTournament.get(t.id) ?? [],
      players: playersByTournament.get(t.id) ?? [],
    })),
  };
}

export interface MemberPortalTournamentEntryDTO {
  tournament: {
    id: string;
    slug: string;
    name: string;
    status: TournamentStatus;
  };
  draftSession: {
    state: DraftSessionState;
    currentPickIndex: number;
    currentRound: number;
    currentTeamId: string | null;
    turnEndsAt: number | null;
  } | null;
  myPlayer: PlayerDTO | null;
  captainTeam: TeamDTO | null;
  myTeam: TeamDTO | null;
  isMyDraftTurn: boolean;
  upcomingMatches: MatchDTO[];
  recentMatches: MatchDTO[];
  teamLookup: Record<string, { name: string; tag: string }>;
  draftPicks: DraftPickDTO[];
}

export interface MemberPortalDTO {
  user: {
    userId: string;
    username: string;
    displayName: string;
    role: UserRole;
    mustChangePassword: boolean;
    steamId64: string | null;
    steamAccountId32: number | null;
    steamProfileUrl: string | null;
    steamPersonaName: string | null;
    steamAvatarUrl: string | null;
    dotaRankTier: number | null;
    steamSyncedAt: number | null;
  };
  tournaments: MemberPortalTournamentEntryDTO[];
}

/**
 * Queries the authenticated portal view for `MEMBER` and `CAPTAIN` (and `ADMIN` preview),
 * returning player profile/roles, current drafted or captained team, roster teammates,
 * draft picks, and upcoming/recent matches without exposing sensitive credential columns.
 */
export async function getMemberPortalData(): Promise<MemberPortalDTO | null> {
  const session = await getCurrentSession();
  if (!session) {
    return null;
  }

  const [
    tournamentRows,
    teamRows,
    playerRows,
    sessionRows,
    matchRows,
    pickRows,
  ] = await Promise.all([
    db
      .select({
        id: tournaments.id,
        slug: tournaments.slug,
        name: tournaments.name,
        status: tournaments.status,
      })
      .from(tournaments)
      .orderBy(desc(tournaments.createdAt)),
    db
      .select({
        id: teams.id,
        tournamentId: teams.tournamentId,
        name: teams.name,
        tag: teams.tag,
        draftOrder: teams.draftOrder,
        captainPlayerId: teams.captainPlayerId,
        captainUserId: teams.captainUserId,
        seed: teams.seed,
        createdAt: teams.createdAt,
      })
      .from(teams)
      .orderBy(asc(teams.draftOrder), asc(teams.createdAt)),
    db
      .select({
        id: players.id,
        tournamentId: players.tournamentId,
        userId: players.userId,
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
      .orderBy(asc(players.draftSlot), asc(players.nickname)),
    db
      .select({
        tournamentId: draftSessions.tournamentId,
        state: draftSessions.state,
        currentPickIndex: draftSessions.currentPickIndex,
        currentRound: draftSessions.currentRound,
        currentTeamId: draftSessions.currentTeamId,
        turnEndsAt: draftSessions.turnEndsAt,
      })
      .from(draftSessions),
    db
      .select()
      .from(matches)
      .orderBy(asc(matches.roundNumber), asc(matches.matchOrder)),
    db
      .select({
        id: draftPicks.id,
        tournamentId: draftPicks.tournamentId,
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
      .orderBy(asc(draftPicks.pickIndex)),
  ]);

  const draftSessionByTournament = new Map(
    sessionRows.map((s) => [s.tournamentId, s]),
  );

  const rosterByTeam = new Map<string, PlayerDTO[]>();
  const myPlayerByTournament = new Map<string, PlayerDTO>();

  for (const row of playerRows) {
    const steam = resolveEffectivePlayerSteamFields(
      {
        steamId64: row.playerSteamId64,
        steamAccountId32: row.playerSteamAccountId32,
        steamProfileUrl: row.playerSteamProfileUrl,
        steamPersonaName: row.playerSteamPersonaName,
        steamAvatarUrl: row.playerSteamAvatarUrl,
        dotaRankTier: row.playerDotaRankTier,
        steamSyncedAt: row.playerSteamSyncedAt,
      },
      {
        steamId64: row.userSteamId64,
        steamAccountId32: row.userSteamAccountId32,
        steamProfileUrl: row.userSteamProfileUrl,
        steamPersonaName: row.userSteamPersonaName,
        steamAvatarUrl: row.userSteamAvatarUrl,
        dotaRankTier: row.userDotaRankTier,
        steamSyncedAt: row.userSteamSyncedAt,
      },
    );

    const dto: PlayerDTO = {
      id: row.id,
      tournamentId: row.tournamentId,
      nickname: row.nickname,
      mmr: row.mmr,
      rankLabel: row.rankLabel,
      roles: normalizeRoles(row.roles),
      status: row.status as PlayerStatus,
      teamId: row.teamId,
      isCaptain: row.isCaptain,
      draftSlot: row.draftSlot,
      ...steam,
    };

    if (row.teamId) {
      const list = rosterByTeam.get(row.teamId) ?? [];
      list.push(dto);
      rosterByTeam.set(row.teamId, list);
    }

    if (row.userId === session.userId) {
      myPlayerByTournament.set(row.tournamentId, dto);
    }
  }

  for (const roster of rosterByTeam.values()) {
    roster.sort((a, b) => (a.draftSlot ?? 99) - (b.draftSlot ?? 99));
  }

  const teamDtoById = new Map<string, TeamDTO>();
  const teamLookupByTournament = new Map<
    string,
    Record<string, { name: string; tag: string }>
  >();
  const captainTeamByTournament = new Map<string, TeamDTO>();

  for (const tm of teamRows) {
    const teamDto: TeamDTO = {
      id: tm.id,
      tournamentId: tm.tournamentId,
      name: tm.name,
      tag: tm.tag,
      draftOrder: tm.draftOrder,
      captainPlayerId: tm.captainPlayerId,
      seed: tm.seed,
      roster: rosterByTeam.get(tm.id) ?? [],
    };
    teamDtoById.set(tm.id, teamDto);

    const lookup = teamLookupByTournament.get(tm.tournamentId) ?? {};
    lookup[tm.id] = { name: tm.name, tag: tm.tag };
    teamLookupByTournament.set(tm.tournamentId, lookup);

    if (tm.captainUserId === session.userId) {
      captainTeamByTournament.set(tm.tournamentId, teamDto);
    }
  }

  const matchesByTournament = new Map<string, MatchDTO[]>();
  for (const m of matchRows) {
    const list = matchesByTournament.get(m.tournamentId) ?? [];
    list.push({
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
      status: m.status as MatchStatus,
      nextWinnerMatchId: m.nextWinnerMatchId,
      nextWinnerSlot: m.nextWinnerSlot as "A" | "B" | null,
      nextLoserMatchId: m.nextLoserMatchId,
      nextLoserSlot: m.nextLoserSlot as "A" | "B" | null,
      finishedAt: m.finishedAt,
    });
    matchesByTournament.set(m.tournamentId, list);
  }

  const picksByTournament = new Map<string, DraftPickDTO[]>();
  for (const p of pickRows) {
    const list = picksByTournament.get(p.tournamentId) ?? [];
    list.push({
      id: p.id,
      pickIndex: p.pickIndex,
      roundNumber: p.roundNumber,
      pickInRound: p.pickInRound,
      teamId: p.teamId,
      playerId: p.playerId,
      playerNickname: p.playerNickname,
      playerRoles: normalizeRoles(p.playerRoles),
      playerMmr: p.playerMmr,
      playerRankLabel: p.playerRankLabel,
      pickSource: p.pickSource as PickSource,
      pickedAt: p.pickedAt,
    });
    picksByTournament.set(p.tournamentId, list);
  }

  const entries: MemberPortalTournamentEntryDTO[] = tournamentRows.map((t) => {
    const ds = draftSessionByTournament.get(t.id) ?? null;
    const myPlayer = myPlayerByTournament.get(t.id) ?? null;
    const captainTeam = captainTeamByTournament.get(t.id) ?? null;
    const myTeam =
      captainTeam ??
      (myPlayer?.teamId ? (teamDtoById.get(myPlayer.teamId) ?? null) : null);

    const isMyDraftTurn =
      captainTeam !== null &&
      ds !== null &&
      ds.state === "ACTIVE" &&
      ds.currentTeamId === captainTeam.id;

    const allTournamentMatches = matchesByTournament.get(t.id) ?? [];
    const teamMatches = myTeam
      ? allTournamentMatches.filter(
          (m) => m.teamAId === myTeam.id || m.teamBId === myTeam.id,
        )
      : [];

    const upcomingMatches = teamMatches.filter((m) => m.status !== "FINISHED");
    const recentMatches = teamMatches.filter((m) => m.status === "FINISHED");

    const allPicks = picksByTournament.get(t.id) ?? [];
    const relevantPicks = myTeam
      ? allPicks.filter((p) => p.teamId === myTeam.id)
      : myPlayer
        ? allPicks.filter((p) => p.playerId === myPlayer.id)
        : [];

    return {
      tournament: {
        id: t.id,
        slug: t.slug,
        name: t.name,
        status: t.status as TournamentStatus,
      },
      draftSession: ds
        ? {
            state: ds.state as DraftSessionState,
            currentPickIndex: ds.currentPickIndex,
            currentRound: ds.currentRound,
            currentTeamId: ds.currentTeamId,
            turnEndsAt: ds.turnEndsAt,
          }
        : null,
      myPlayer,
      captainTeam,
      myTeam,
      isMyDraftTurn,
      upcomingMatches,
      recentMatches,
      teamLookup: teamLookupByTournament.get(t.id) ?? {},
      draftPicks: relevantPicks,
    };
  });

  return {
    user: {
      userId: session.userId,
      username: session.username,
      displayName: session.displayName,
      role: session.role,
      mustChangePassword: session.mustChangePassword,
      steamId64: session.steamId64,
      steamAccountId32: session.steamAccountId32,
      steamProfileUrl: session.steamProfileUrl,
      steamPersonaName: session.steamPersonaName,
      steamAvatarUrl: session.steamAvatarUrl,
      dotaRankTier: session.dotaRankTier,
      steamSyncedAt: session.steamSyncedAt,
    },
    tournaments: entries,
  };
}
