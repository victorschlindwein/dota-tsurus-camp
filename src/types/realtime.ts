import type {
  DraftSessionState,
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
