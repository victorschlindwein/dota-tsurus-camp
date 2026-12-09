export type TournamentStatus =
  "DRAFT_PENDING" | "DRAFT_ACTIVE" | "GROUP_STAGE" | "PLAYOFFS" | "FINISHED";

export type TournamentStructure = "ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM";

export type PlayerRole = "POS_1" | "POS_2" | "POS_3" | "POS_4" | "POS_5";

export const PLAYER_ROLE_ORDER: readonly PlayerRole[] = [
  "POS_1",
  "POS_2",
  "POS_3",
  "POS_4",
  "POS_5",
] as const;

export type PlayerStatus = "AVAILABLE" | "DRAFTED";

export type UserRole = "ADMIN" | "CAPTAIN" | "MEMBER";

export type DraftSessionState = "PENDING" | "ACTIVE" | "PAUSED" | "COMPLETED";
export type PickSource = "CAPTAIN" | "AUTO_TIMEOUT" | "ADMIN_OVERRIDE";

export type MatchStage =
  "GROUP_STAGE" | "UPPER_BRACKET" | "LOWER_BRACKET" | "GRAND_FINAL";

export type MatchStatus = "PENDING" | "READY" | "LIVE" | "FINISHED";

export type GroupSeriesBestOf = 1 | 2 | 3;
export type PlayoffSeriesBestOf = 1 | 3 | 5;
export type MatchBestOf = 1 | 2 | 3 | 5;

export interface PlayerDTO {
  id: string;
  tournamentId: string;
  nickname: string;
  mmr: number | null;
  rankLabel: string | null;
  roles: PlayerRole[];
  status: PlayerStatus;
  teamId: string | null;
  isCaptain: boolean;
  draftSlot: number | null;
  steamId64?: string | null;
  steamAccountId32?: number | null;
  steamProfileUrl?: string | null;
  steamPersonaName?: string | null;
  steamAvatarUrl?: string | null;
  dotaRankTier?: number | null;
  steamSyncedAt?: number | null;
  botLobbyReady?: boolean;
}

export interface SteamSyncProfileDTO {
  steamId64: string;
  steamAccountId32: number;
  steamProfileUrl: string;
  steamPersonaName: string | null;
  steamAvatarUrl: string | null;
  dotaRankTier: number | null;
  steamSyncedAt: number | null;
  botLobbyReady: boolean;
}

export interface AdminPlayerDTO {
  id: string;
  tournamentId: string;
  tournamentSlug: string;
  tournamentName: string;
  tournamentStatus: TournamentStatus;
  userId: string | null;
  linkedUsername: string | null;
  linkedDisplayName: string | null;
  nickname: string;
  mmr: number | null;
  rankLabel: string | null;
  roles: PlayerRole[];
  status: PlayerStatus;
  teamId: string | null;
  teamName: string | null;
  teamTag: string | null;
  isCaptain: boolean;
  draftSlot: number | null;
  steamId64: string | null;
  steamAccountId32: number | null;
  steamProfileUrl: string | null;
  steamPersonaName: string | null;
  steamAvatarUrl: string | null;
  dotaRankTier: number | null;
  steamSyncedAt: number | null;
  botLobbyReady: boolean;
  createdAt: number;
}

export interface TeamDTO {
  id: string;
  tournamentId: string;
  name: string;
  tag: string;
  draftOrder: number | null;
  captainPlayerId: string | null;
  seed: number | null;
  roster: PlayerDTO[];
}

export interface TournamentSummaryDTO {
  id: string;
  slug: string;
  name: string;
  status: TournamentStatus;
  structure: TournamentStructure;
  draftPickSeconds: number;
  groupBestOf: GroupSeriesBestOf;
  playoffBestOf: PlayoffSeriesBestOf;
  grandFinalBestOf: PlayoffSeriesBestOf;
  teamCount: number;
  playerCount: number;
  version: number;
  createdAt: number;
  updatedAt: number;
}

// ---------------------------------------------------------------------------
// Spec 09 — Bot de sala do Dota 2
// ---------------------------------------------------------------------------

export type MatchGameStatus =
  | "SCHEDULED"
  | "CREATING_LOBBY"
  | "WAITING_PLAYERS"
  | "WAITING_PDG"
  | "COUNTDOWN"
  | "IN_PROGRESS"
  | "RESULT_PENDING"
  | "FINISHED"
  | "CANCELLED"
  | "ERROR";

/** Estados em que o bot mantém uma sala aberta (1 conta = 1 sala por vez). */
export const MATCH_GAME_ACTIVE_LOBBY_STATUSES: readonly MatchGameStatus[] = [
  "CREATING_LOBBY",
  "WAITING_PLAYERS",
  "WAITING_PDG",
  "COUNTDOWN",
  "IN_PROGRESS",
] as const;

export type MatchGameStatsStatus =
  "NONE" | "PENDING" | "OK" | "PARTIAL" | "FAILED";

export type MatchGameResultSource =
  | "BOT_LOBBY"
  | "BOT_WALKOVER"
  | "OPENDOTA"
  | "STEAM_GC"
  | "STEAM_WEB_API"
  | "ADMIN_MANUAL";

export type LobbySide = "RADIANT" | "DIRE";

export type MatchGameScheduleMode = "AT_TIME" | "AFTER_PREVIOUS";

export type BotCommand = "CANCEL" | "FORCE_START" | "REINVITE" | "FETCH_RESULT";

export type BotAccountState =
  "OFFLINE" | "CONNECTING" | "IDLE" | "BUSY" | "GC_UNAVAILABLE";

export type MatchGameLogLevel = "INFO" | "WARN" | "ERROR";

/** Padrões da sala do campeonato (`tournaments.bot_lobby_config`, §3.2). */
export interface BotLobbyConfig {
  /** Enum `ServerRegion` do Dota; padrão Brasil (valor confirmado na Fase 0). */
  serverRegion?: number;
  /** Padrão `UNLISTED` (sala com senha, fora da lista pública). */
  visibility?: "PUBLIC" | "FRIENDS" | "UNLISTED";
  /** Padrão `true`. */
  allowSpectating?: boolean;
  /** Padrão `UNLIMITED`. */
  pauseSetting?: "UNLIMITED" | "LIMITED" | "DISABLED";
  /** Padrão 120 (2 min). */
  dotaTvDelay?: 10 | 120 | 300;
  /** Padrão `true` (senha aleatória por jogo). */
  usePassword?: boolean;
  /** Padrão 10: criar a sala X min antes do horário; 0..60. */
  leadMinutes?: number;
  /** Padrão 10: prazo para W.O. automático (§8.1); 5..60. */
  noShowWalkoverMinutes?: number;
  /** Padrão 5: aviso no chat X min antes do prazo; 0 = sem aviso. */
  noShowWarningMinutes?: number;
}

export const BOT_LOBBY_CONFIG_DEFAULTS: Required<
  Omit<BotLobbyConfig, "serverRegion">
> = {
  visibility: "UNLISTED",
  allowSpectating: true,
  pauseSetting: "UNLIMITED",
  dotaTvDelay: 120,
  usePassword: true,
  leadMinutes: 10,
  noShowWalkoverMinutes: 10,
  noShowWarningMinutes: 5,
};

/** Jogador congelado no claim do bot (`match_games.roster_snapshot`, §5.4). */
export interface RosterSnapshotPlayer {
  playerId: string;
  teamId: string;
  nickname: string;
  isCaptain: boolean;
  steamId64: string;
  steamAccountId32: number;
}

export interface RosterSnapshot {
  teamA: RosterSnapshotPlayer[];
  teamB: RosterSnapshotPlayer[];
  /** ISO-8601 (UTC). */
  takenAt: string;
}

export type LobbyMemberState =
  | "NOT_INVITED"
  | "INVITED"
  | "IN_LOBBY_UNASSIGNED"
  | "WRONG_SIDE"
  | "OK"
  | "LEFT";

export interface LobbyMemberStatus {
  playerId: string;
  teamId: string;
  state: LobbyMemberState;
  slot: number | null;
}
