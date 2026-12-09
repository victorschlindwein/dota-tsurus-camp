import type {
  BotAccountState,
  BotCommand,
  DraftSessionState,
  LobbyMemberStatus,
  LobbySide,
  MatchGameLogLevel,
  MatchGameResultSource,
  MatchGameScheduleMode,
  MatchGameStatsStatus,
  MatchGameStatus,
  MatchStage,
  MatchStatus,
  PickSource,
  PlayerDTO,
  PlayerRole,
  TeamDTO,
  TournamentStatus,
  UserRole,
} from "./domain";

export interface DraftPickDTO {
  id: string;
  pickIndex: number;
  roundNumber: number;
  pickInRound: number;
  teamId: string;
  playerId: string;
  playerNickname: string;
  playerRoles: PlayerRole[];
  playerMmr: number | null;
  playerRankLabel: string | null;
  pickSource: PickSource;
  pickedAt: number;
}

export interface DraftSessionDTO {
  id: string;
  tournamentId: string;
  state: DraftSessionState;
  totalTeams: number;
  totalRounds: number;
  currentPickIndex: number;
  currentRound: number;
  currentTeamId: string | null;
  turnStartedAt: number | null;
  turnEndsAt: number | null;
  pausedRemainingMs: number | null;
  pickOrderTeamIds: string[];
}

export interface MatchDTO {
  id: string;
  stage: MatchStage;
  bracketSlot: string | null;
  roundNumber: number;
  matchOrder: number;
  bestOf: number;
  teamAId: string | null;
  teamBId: string | null;
  scoreTeamA: number;
  scoreTeamB: number;
  killsTeamA: number;
  killsTeamB: number;
  isWalkover: boolean;
  winnerTeamId: string | null;
  loserTeamId: string | null;
  status: MatchStatus;
  nextWinnerMatchId: string | null;
  nextWinnerSlot: "A" | "B" | null;
  nextLoserMatchId: string | null;
  nextLoserSlot: "A" | "B" | null;
  finishedAt: number | null;
  /**
   * Spec 09 — horário do jogo 1 (epoch ms). Opcional até o snapshot público
   * passar a montar a agenda (tarefa B4); `null` = série não agendada.
   */
  scheduledAt?: number | null;
  /** Spec 09 — "Usar bot de sala" nesta série. */
  botEnabled?: boolean;
  /** Spec 09 — todas as linhas de jogo da série (vazio quando não agendada). */
  games?: MatchGamePublicDTO[];
  /** Spec 09 — primeiro jogo não final da série (calculado na query). */
  nextGame?: MatchNextGameDTO | null;
}

// ---------------------------------------------------------------------------
// Spec 09 — Bot de sala do Dota 2 (§3.5)
// ---------------------------------------------------------------------------

export type MatchGameAdminAlert =
  | "NO_SHOW_BOTH"
  | "WO_BLOCKED"
  | "TEAMS_WITHOUT_PDG"
  | "SCHEDULE_PASSED"
  | "PREVIOUS_GAME_PENDING";

export interface MatchNextGameDTO {
  gameNumber: number;
  scheduleMode: MatchGameScheduleMode;
  scheduledAt: number | null;
}

/** Jogo da série visível publicamente — nunca carrega senha, logs ou erros brutos. */
export interface MatchGamePublicDTO {
  id: string;
  matchId: string;
  gameNumber: number;
  status: MatchGameStatus;
  statusReason: string | null;
  scheduledAt: number | null;
  scheduleMode: MatchGameScheduleMode;
  teamALobbySide: LobbySide;
  lobbyMembers: LobbyMemberStatus[] | null;
  pdgTeamA: boolean;
  pdgTeamB: boolean;
  countdownEndsAt: number | null;
  walkoverDeadlineAt: number | null;
  isWalkover: boolean;
  dotaMatchId: string | null;
  radiantTeamId: string | null;
  winnerTeamId: string | null;
  durationSeconds: number | null;
  killsTeamA: number | null;
  killsTeamB: number | null;
  resultSource: MatchGameResultSource | null;
  statsStatus: MatchGameStatsStatus;
  adminAlert: MatchGameAdminAlert | null;
  updatedAt: number;
}

export interface MatchGameLogDTO {
  id: number;
  level: MatchGameLogLevel;
  code: string;
  message: string;
  steamId64: string | null;
  createdAt: number;
}

export interface MatchGameCommandDTO {
  id: number;
  command: BotCommand;
  payload: Record<string, unknown> | null;
  createdAt: number;
}

export interface MatchGameAdminDTO extends MatchGamePublicDTO {
  lobbyName: string | null;
  lobbyPassword: string | null;
  observationContinuous: boolean;
  observationBrokenReason: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  botAccountId: string | null;
  claimAttempt: number;
  /** Últimos 50 registros, do mais recente ao mais antigo. */
  logs: MatchGameLogDTO[];
  pendingCommands: MatchGameCommandDTO[];
}

/** Servido só ao capitão de um dos dois times do jogo; nunca via SSE. */
export interface CaptainLobbyAccessDTO {
  gameId: string;
  lobbyName: string | null;
  lobbyPassword: string | null;
}

export interface BotAccountStatusDTO {
  id: string;
  personaName: string | null;
  state: BotAccountState;
  online: boolean;
  currentGameId: string | null;
  lastHeartbeatAt: number | null;
  botVersion: string | null;
}

export type TiebreakerNote =
  "POINTS" | "HEAD_TO_HEAD" | "MINI_TABLE" | "TOTAL_KILLS" | "UNRESOLVED_TIE";

export interface GroupStandingRowDTO {
  rank: number;
  teamId: string;
  teamName: string;
  teamTag: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  totalKills: number;
  tiebreakerNote: TiebreakerNote;
}

export interface TournamentSnapshotDTO {
  tournament: {
    id: string;
    slug: string;
    name: string;
    status: TournamentStatus;
    draftPickSeconds: number;
    groupBestOf: number;
    playoffBestOf: number;
    grandFinalBestOf: number;
    version: number;
  };
  teams: TeamDTO[];
  availablePool: PlayerDTO[];
  draftSession: DraftSessionDTO | null;
  picks: DraftPickDTO[];
  matches: MatchDTO[];
  standings: GroupStandingRowDTO[];
  hasUnresolvedTie: boolean;
}

export interface DraftChatMessageDTO {
  id: number;
  tournamentId: string;
  userId: string;
  authorName: string;
  authorRole: UserRole;
  authorAvatarUrl: string | null;
  content: string;
  createdAt: number; // epoch ms
}

interface BaseSSEEvent {
  seq: number;
  serverTime: number;
  tournamentId: string;
}

export type TournamentLiveEvent =
  | (BaseSSEEvent & {
      type: "sync_snapshot";
      snapshot: TournamentSnapshotDTO;
    })
  | (BaseSSEEvent & {
      type: "draft_state_changed";
      draftSession: DraftSessionDTO;
      tournamentStatus: TournamentStatus;
    })
  | (BaseSSEEvent & {
      type: "draft_pick_committed";
      pick: DraftPickDTO;
      draftSession: DraftSessionDTO;
      tournamentStatus: TournamentStatus;
      generatedMatches?: MatchDTO[];
    })
  | (BaseSSEEvent & {
      type: "draft_corrected";
      draftSession: DraftSessionDTO;
      picks: DraftPickDTO[];
      availablePool: PlayerDTO[];
      teams: TeamDTO[];
      tournamentStatus: TournamentStatus;
      matches: MatchDTO[];
    })
  | (BaseSSEEvent & {
      type: "match_updated";
      updatedMatches: MatchDTO[];
      standings: GroupStandingRowDTO[];
      hasUnresolvedTie: boolean;
      tournamentStatus: TournamentStatus;
    })
  | (BaseSSEEvent & {
      /** Spec 09 — mudança de estado/agenda de um jogo da série (bot ou admin). */
      type: "match_game_updated";
      game: MatchGamePublicDTO;
      /** Série com `scheduledAt`, placar parcial, `games` e `nextGame`. */
      match: MatchDTO;
    })
  | (BaseSSEEvent & {
      type: "tournament_phase_changed";
      tournamentStatus: TournamentStatus;
      teams: TeamDTO[];
      matches: MatchDTO[];
    })
  | (BaseSSEEvent & {
      type: "roster_updated";
      teams: TeamDTO[];
      availablePool: PlayerDTO[];
    })
  | (BaseSSEEvent & {
      type: "DRAFT_CHAT_MESSAGE";
      message: DraftChatMessageDTO;
    })
  | (BaseSSEEvent & {
      type: "heartbeat";
    });

/** Jogador sem Steam pronta para o bot (`STEAM_PENDING`). */
export interface SteamPendingPlayerDTO {
  playerId: string;
  nickname: string;
  teamId: string;
}

/** Prontidão de Steam dos dois times de uma série (aviso ao agendar com bot). */
export interface MatchSteamReadinessDTO {
  matchId: string;
  teams: {
    teamId: string;
    teamName: string;
    teamTag: string;
    players: {
      playerId: string;
      nickname: string;
      isCaptain: boolean;
      botLobbyReady: boolean;
    }[];
  }[];
  pendingPlayers: SteamPendingPlayerDTO[];
}
