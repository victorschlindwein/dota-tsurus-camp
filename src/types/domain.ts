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
