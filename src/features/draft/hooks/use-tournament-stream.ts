"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDraftTimeoutFallback } from "./use-draft-timeout-fallback";
import type { PlayerDTO, TeamDTO } from "@/types/domain";
import type {
  DraftChatMessageDTO,
  DraftPickDTO,
  MatchDTO,
  MatchGamePublicDTO,
  TournamentLiveEvent,
  TournamentSnapshotDTO,
} from "@/types/realtime";

export type StreamConnectionStatus = "connecting" | "open" | "reconnecting";

function mergeMatches(existing: MatchDTO[], incoming: MatchDTO[]): MatchDTO[] {
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) {
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.stage !== b.stage) return a.stage.localeCompare(b.stage);
    if (a.roundNumber !== b.roundNumber) return a.roundNumber - b.roundNumber;
    return a.matchOrder - b.matchOrder;
  });
}

function applyCommittedPickToTeams(
  teams: TeamDTO[],
  availablePool: PlayerDTO[],
  pick: DraftPickDTO,
): { teams: TeamDTO[]; availablePool: PlayerDTO[] } {
  const poolPlayer = availablePool.find((p) => p.id === pick.playerId);
  const nextPool = availablePool.filter((p) => p.id !== pick.playerId);

  const draftedPlayer: PlayerDTO = poolPlayer
    ? {
        ...poolPlayer,
        status: "DRAFTED",
        teamId: pick.teamId,
        isCaptain: false,
        draftSlot: pick.roundNumber + 1,
      }
    : {
        id: pick.playerId,
        tournamentId: teams[0]?.tournamentId ?? "",
        nickname: pick.playerNickname,
        mmr: pick.playerMmr,
        rankLabel: pick.playerRankLabel,
        roles: pick.playerRoles,
        status: "DRAFTED",
        teamId: pick.teamId,
        isCaptain: false,
        draftSlot: pick.roundNumber + 1,
      };

  const nextTeams = teams.map((team) => {
    if (team.id !== pick.teamId) return team;
    const withoutDup = team.roster.filter((p) => p.id !== pick.playerId);
    const nextRoster = [...withoutDup, draftedPlayer].sort(
      (a, b) => (a.draftSlot ?? 99) - (b.draftSlot ?? 99),
    );
    return { ...team, roster: nextRoster };
  });

  return { teams: nextTeams, availablePool: nextPool };
}

function reduceSnapshotEvent(
  prev: TournamentSnapshotDTO,
  payload: TournamentLiveEvent,
): TournamentSnapshotDTO {
  switch (payload.type) {
    case "sync_snapshot":
      return payload.snapshot;

    case "draft_state_changed":
      return {
        ...prev,
        tournament: {
          ...prev.tournament,
          status: payload.tournamentStatus,
        },
        draftSession: payload.draftSession,
      };

    case "draft_pick_committed": {
      const hasPick = prev.picks.some(
        (p) =>
          p.id === payload.pick.id || p.pickIndex === payload.pick.pickIndex,
      );
      const nextPicks = hasPick
        ? prev.picks
        : [...prev.picks, payload.pick].sort(
            (a, b) => a.pickIndex - b.pickIndex,
          );

      const { teams, availablePool } = applyCommittedPickToTeams(
        prev.teams,
        prev.availablePool,
        payload.pick,
      );

      return {
        ...prev,
        tournament: {
          ...prev.tournament,
          status: payload.tournamentStatus,
        },
        draftSession: payload.draftSession,
        picks: nextPicks,
        teams,
        availablePool,
        matches: payload.generatedMatches ?? prev.matches,
      };
    }

    case "draft_corrected":
      return {
        ...prev,
        tournament: {
          ...prev.tournament,
          status: payload.tournamentStatus,
        },
        draftSession: payload.draftSession,
        picks: payload.picks,
        availablePool: payload.availablePool,
        teams: payload.teams,
        matches: payload.matches,
      };

    case "match_updated":
      return {
        ...prev,
        tournament: {
          ...prev.tournament,
          status: payload.tournamentStatus,
        },
        matches: mergeMatches(prev.matches, payload.updatedMatches),
        standings: payload.standings,
        hasUnresolvedTie: payload.hasUnresolvedTie,
      };

    case "match_game_updated":
      return {
        ...prev,
        matches: mergeMatches(prev.matches, [payload.match]),
      };

    case "tournament_phase_changed":
      return {
        ...prev,
        tournament: {
          ...prev.tournament,
          status: payload.tournamentStatus,
        },
        teams: payload.teams,
        matches: payload.matches,
      };

    case "roster_updated":
      return {
        ...prev,
        teams: payload.teams,
        availablePool: payload.availablePool,
      };

    case "DRAFT_CHAT_MESSAGE":
    case "heartbeat":
      return prev;

    default:
      // Tipo de evento desconhecido (servidor mais novo que o cliente):
      // mantém o estado atual em vez de devolver `undefined`.
      return prev;
  }
}

export interface UseTournamentStreamOptions {
  onMatchUpdated?: () => void;
  /** Spec 09 — um jogo da série mudou (estado da sala, agenda, resultado). */
  onMatchGameUpdated?: (game: MatchGamePublicDTO, match: MatchDTO) => void;
  onDraftUpdated?: () => void;
}

export interface UseTournamentStreamResult {
  snapshot: TournamentSnapshotDTO;
  connectionStatus: StreamConnectionStatus;
  clockOffsetMs: number;
  lastCommittedPick: DraftPickDTO | null;
  lastChatMessage: DraftChatMessageDTO | null;
  resync: () => void;
}

export function useTournamentStream(
  slug: string,
  initialSnapshot: TournamentSnapshotDTO,
  options?: UseTournamentStreamOptions,
): UseTournamentStreamResult {
  const [snapshot, setSnapshot] =
    useState<TournamentSnapshotDTO>(initialSnapshot);
  const [connectionStatus, setConnectionStatus] =
    useState<StreamConnectionStatus>("connecting");
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [lastCommittedPick, setLastCommittedPick] =
    useState<DraftPickDTO | null>(null);
  const [lastChatMessage, setLastChatMessage] =
    useState<DraftChatMessageDTO | null>(null);
  const [streamGeneration, setStreamGeneration] = useState(0);

  const lastSeqRef = useRef<number>(0);
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const onMatchUpdatedRef = useRef(options?.onMatchUpdated);
  const onDraftUpdatedRef = useRef(options?.onDraftUpdated);
  const onMatchGameUpdatedRef = useRef(options?.onMatchGameUpdated);

  useEffect(() => {
    onMatchUpdatedRef.current = options?.onMatchUpdated;
  }, [options?.onMatchUpdated]);

  useEffect(() => {
    onDraftUpdatedRef.current = options?.onDraftUpdated;
  }, [options?.onDraftUpdated]);

  useEffect(() => {
    onMatchGameUpdatedRef.current = options?.onMatchGameUpdated;
  }, [options?.onMatchGameUpdated]);

  const resync = useCallback(() => {
    lastSeqRef.current = 0;
    setConnectionStatus("reconnecting");
    setStreamGeneration((g) => g + 1);
  }, []);

  useEffect(() => {
    const query =
      lastSeqRef.current > 0 ? `?lastEventId=${lastSeqRef.current}` : "";
    const url = `/api/tournaments/${encodeURIComponent(slug)}/events${query}`;
    const eventSource = new EventSource(url);

    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    eventSource.onopen = () => {
      if (disposed) return;
      setConnectionStatus("open");
    };

    eventSource.onmessage = (event: MessageEvent<string>) => {
      if (disposed) return;
      let payload: TournamentLiveEvent;
      try {
        payload = JSON.parse(event.data) as TournamentLiveEvent;
      } catch {
        return;
      }

      setConnectionStatus("open");
      setClockOffsetMs(payload.serverTime - Date.now());

      if (payload.seq > lastSeqRef.current) {
        lastSeqRef.current = payload.seq;
      }

      if (payload.type === "draft_pick_committed") {
        setLastCommittedPick(payload.pick);
        if (highlightTimeoutRef.current) {
          clearTimeout(highlightTimeoutRef.current);
        }
        highlightTimeoutRef.current = setTimeout(() => {
          setLastCommittedPick((current) =>
            current?.id === payload.pick.id ? null : current,
          );
        }, 5000);
        onDraftUpdatedRef.current?.();
      } else if (payload.type === "draft_corrected") {
        setLastCommittedPick(null);
        onDraftUpdatedRef.current?.();
      } else if (
        payload.type === "draft_state_changed" ||
        payload.type === "tournament_phase_changed" ||
        payload.type === "roster_updated"
      ) {
        onDraftUpdatedRef.current?.();
      } else if (payload.type === "DRAFT_CHAT_MESSAGE") {
        setLastChatMessage(payload.message);
      } else if (payload.type === "match_updated") {
        onMatchUpdatedRef.current?.();
      } else if (payload.type === "match_game_updated") {
        // Eventos frequentes (presença na sala etc.): callback próprio para
        // não disparar recargas pesadas (ex.: ranking do bolão) a cada um.
        onMatchGameUpdatedRef.current?.(payload.game, payload.match);
      }

      setSnapshot((prev) => reduceSnapshotEvent(prev, payload));
    };

    eventSource.onerror = () => {
      if (disposed) return;
      setConnectionStatus("reconnecting");

      // Se o EventSource fechou permanentemente, força reconexão controlada
      if (eventSource.readyState === EventSource.CLOSED && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          if (!disposed) {
            setStreamGeneration((g) => g + 1);
          }
        }, 1500);
      }
    };

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      eventSource.close();
    };
  }, [slug, streamGeneration]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  useDraftTimeoutFallback({
    slug,
    draftSession: snapshot.draftSession,
    clockOffsetMs,
    connectionStatus,
    onReconciled: resync,
  });

  return {
    snapshot,
    connectionStatus,
    clockOffsetMs,
    lastCommittedPick,
    lastChatMessage,
    resync,
  };
}
