"use client";

import { useCallback, useMemo, useState } from "react";
import { RefreshCw, Sparkles, Wifi, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTournamentStream } from "@/features/draft/hooks/use-tournament-stream";
import {
  canPredictMatch,
  type MatchPredictionSummaryDTO,
  type PredictionLeaderboardRowDTO,
} from "@/features/predictions/prediction-utils";
import { cn } from "@/lib/utils";
import type { MatchStage, TeamDTO } from "@/types/domain";
import type { MatchDTO, TournamentSnapshotDTO } from "@/types/realtime";
import { MatchSeriesSchedule } from "@/features/match/components/match-series-schedule";
import { MatchPredictionWidget } from "./match-prediction-widget";
import { PredictionLeaderboard } from "./prediction-leaderboard";

type MatchFilter = "ALL" | "OPEN" | "CLOSED";

const STAGE_LABELS: Record<MatchStage, string> = {
  GROUP_STAGE: "Fase de Grupos",
  UPPER_BRACKET: "Upper Bracket",
  LOWER_BRACKET: "Lower Bracket",
  GRAND_FINAL: "Grand Final",
};

function getMatchSortBucket(match: MatchDTO): number {
  if (match.status === "LIVE") return 0;
  if (canPredictMatch(match).ok) {
    return match.status === "READY" ? 1 : 2;
  }
  if (match.status === "FINISHED") return 3;
  return 4;
}

export function TournamentPredictionsBoardClient({
  initialSnapshot,
  initialPredictionsByMatch,
  initialPredictionRanking,
  isAuthenticated,
  currentUserId = null,
}: {
  initialSnapshot: TournamentSnapshotDTO;
  initialPredictionsByMatch: Record<string, MatchPredictionSummaryDTO>;
  initialPredictionRanking: PredictionLeaderboardRowDTO[];
  isAuthenticated: boolean;
  currentUserId?: string | null;
}) {
  const slug = initialSnapshot.tournament.slug;

  const [predictionsByMatch, setPredictionsByMatch] = useState<
    Record<string, MatchPredictionSummaryDTO>
  >(initialPredictionsByMatch);
  const [predictionRanking, setPredictionRanking] = useState<
    PredictionLeaderboardRowDTO[]
  >(initialPredictionRanking);
  const [filter, setFilter] = useState<MatchFilter>("ALL");

  const refreshPredictionRanking = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/tournaments/${encodeURIComponent(slug)}/predictions/ranking`,
        { cache: "no-store" },
      );
      if (!response.ok) return;
      const payload = (await response.json()) as {
        ok: boolean;
        ranking?: PredictionLeaderboardRowDTO[];
      };
      if (payload.ok && Array.isArray(payload.ranking)) {
        setPredictionRanking(payload.ranking);
      }
    } catch {
      // Ignora falhas transitórias
    }
  }, [slug]);

  const handleMatchUpdated = useCallback(() => {
    void refreshPredictionRanking();
  }, [refreshPredictionRanking]);

  const { snapshot, connectionStatus, resync } = useTournamentStream(
    slug,
    initialSnapshot,
    { onMatchUpdated: handleMatchUpdated },
  );

  const teamMap = useMemo(
    () => new Map(snapshot.teams.map((t) => [t.id, t])),
    [snapshot.teams],
  );

  const handlePredictionSaved = useCallback(
    (matchId: string, summary: MatchPredictionSummaryDTO) => {
      setPredictionsByMatch((prev) => ({
        ...prev,
        [matchId]: summary,
      }));
      void refreshPredictionRanking();
    },
    [refreshPredictionRanking],
  );

  const handleManualResync = useCallback(() => {
    resync();
    void refreshPredictionRanking();
    void (async () => {
      try {
        const response = await fetch(
          `/api/tournaments/${encodeURIComponent(slug)}/predictions`,
          { cache: "no-store" },
        );
        if (!response.ok) return;
        const payload = (await response.json()) as {
          ok: boolean;
          predictionsByMatch?: Record<string, MatchPredictionSummaryDTO>;
        };
        if (payload.ok && payload.predictionsByMatch) {
          setPredictionsByMatch(payload.predictionsByMatch);
        }
      } catch {
        // Ignora falhas transitórias
      }
    })();
  }, [resync, refreshPredictionRanking, slug]);

  const sortedMatches = useMemo(() => {
    return [...snapshot.matches].sort((a, b) => {
      const bucketDiff = getMatchSortBucket(a) - getMatchSortBucket(b);
      if (bucketDiff !== 0) return bucketDiff;

      if (a.status === "FINISHED" && b.status === "FINISHED") {
        const finishDiff = (b.finishedAt ?? 0) - (a.finishedAt ?? 0);
        if (finishDiff !== 0) return finishDiff;
      }

      if (a.roundNumber !== b.roundNumber) {
        return a.roundNumber - b.roundNumber;
      }
      return a.matchOrder - b.matchOrder;
    });
  }, [snapshot.matches]);

  const { openCount, closedCount } = useMemo(() => {
    let open = 0;
    let closed = 0;
    for (const m of sortedMatches) {
      if (canPredictMatch(m).ok) {
        open += 1;
      } else if (m.teamAId && m.teamBId) {
        closed += 1;
      }
    }
    return { openCount: open, closedCount: closed };
  }, [sortedMatches]);

  const visibleMatches = useMemo(() => {
    if (filter === "OPEN") {
      return sortedMatches.filter((m) => canPredictMatch(m).ok);
    }
    if (filter === "CLOSED") {
      return sortedMatches.filter(
        (m) => !canPredictMatch(m).ok && Boolean(m.teamAId && m.teamBId),
      );
    }
    return sortedMatches.filter((m) => Boolean(m.teamAId && m.teamBId));
  }, [sortedMatches, filter]);

  return (
    <div className="space-y-6">
      {/* Barra de status SSE */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0e1522] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {connectionStatus === "open" ? (
            <Badge variant="live">
              <Wifi className="h-3 w-3" aria-hidden="true" />
              Bolão ao Vivo
            </Badge>
          ) : connectionStatus === "connecting" ? (
            <Badge variant="sky">Conectando...</Badge>
          ) : (
            <Badge variant="dire">
              <WifiOff className="h-3 w-3" aria-hidden="true" />
              Reconectando...
            </Badge>
          )}
          <span className="text-xs text-slate-400 tabular-nums">
            {openCount}{" "}
            {openCount === 1 ? "partida aberta" : "partidas abertas"} •{" "}
            {closedCount}{" "}
            {closedCount === 1
              ? "encerrada/em andamento"
              : "encerradas/em andamento"}
          </span>
        </div>

        <Button variant="ghost" size="sm" onClick={handleManualResync}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Atualizar
        </Button>
      </div>

      {/* Ranking de Acertadores */}
      <PredictionLeaderboard
        ranking={predictionRanking}
        currentUserId={currentUserId}
      />

      {/* Partidas abertas e recentes para palpitar */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-amber-400" aria-hidden="true" />
              Partidas para Palpitar & Recentes
            </h2>
            <p className="text-xs text-slate-400">
              Registre ou altere seu palpite antes de a partida iniciar.
            </p>
          </div>

          <div
            role="group"
            aria-label="Filtrar partidas do bolão"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                {
                  id: "ALL",
                  label: `Todas (${openCount + closedCount})`,
                },
                { id: "OPEN", label: `Abertas (${openCount})` },
                {
                  id: "CLOSED",
                  label: `Ao Vivo & Encerradas (${closedCount})`,
                },
              ] as const
            ).map((option) => {
              const active = filter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(option.id)}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400",
                    active
                      ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                      : "border-slate-800 bg-[#0e1522] text-slate-300 hover:bg-slate-800/70 hover:text-white",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {visibleMatches.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-6 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-200">
              {snapshot.matches.length === 0
                ? "Nenhuma partida gerada ainda"
                : "Nenhuma partida encontrada para este filtro"}
            </p>
            <p className="text-xs text-slate-400">
              {snapshot.matches.length === 0
                ? "As partidas ficarão disponíveis para palpites assim que forem geradas após o Snake Draft."
                : "Alterne o filtro acima para visualizar outras partidas do campeonato."}
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleMatches.map((match) => (
              <PredictionMatchCard
                key={match.id}
                slug={slug}
                match={match}
                teamMap={teamMap}
                summary={predictionsByMatch[match.id]}
                isAuthenticated={isAuthenticated}
                onPredictionSaved={handlePredictionSaved}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function PredictionMatchCard({
  slug,
  match,
  teamMap,
  summary,
  isAuthenticated,
  onPredictionSaved,
}: {
  slug: string;
  match: MatchDTO;
  teamMap: Map<string, TeamDTO>;
  summary: MatchPredictionSummaryDTO | undefined;
  isAuthenticated: boolean;
  onPredictionSaved: (
    matchId: string,
    summary: MatchPredictionSummaryDTO,
  ) => void;
}) {
  const teamA = match.teamAId ? teamMap.get(match.teamAId) : undefined;
  const teamB = match.teamBId ? teamMap.get(match.teamBId) : undefined;

  const isLive = match.status === "LIVE";
  const isFinished = match.status === "FINISHED";
  const isAWinner =
    isFinished &&
    match.winnerTeamId === match.teamAId &&
    match.teamAId !== null;
  const isBWinner =
    isFinished &&
    match.winnerTeamId === match.teamBId &&
    match.teamBId !== null;

  return (
    <div
      className={cn(
        "rounded-xl border bg-[#0e1522] p-4 space-y-3 transition-colors",
        isLive
          ? "border-emerald-400/70 ring-1 ring-emerald-400/30"
          : isFinished
            ? "border-slate-700"
            : "border-slate-800",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="muted" className="text-[11px]">
            {STAGE_LABELS[match.stage]}
          </Badge>
          <span className="font-mono font-semibold text-slate-400">
            {match.bracketSlot ?? `Rodada ${match.roundNumber}`} • Md
            {match.bestOf}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {match.isWalkover ? <Badge variant="dire">W.O.</Badge> : null}
          {isLive ? (
            <Badge variant="live">AO VIVO</Badge>
          ) : isFinished ? (
            <Badge variant="radiant">Finalizada</Badge>
          ) : match.status === "READY" ? (
            <Badge variant="sky">Pronta</Badge>
          ) : (
            <Badge variant="muted">Pendente</Badge>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div
          className={cn(
            "flex items-center justify-between rounded-lg border px-3 py-2 text-xs sm:text-sm",
            isAWinner
              ? "border-emerald-500/40 bg-emerald-500/10 text-white font-semibold"
              : "border-slate-800 bg-[#090e18] text-slate-200",
          )}
        >
          <span className="truncate">
            {teamA ? (
              <>
                <span className="font-mono text-amber-300 mr-1.5">
                  [{teamA.tag}]
                </span>
                {teamA.name}
              </>
            ) : (
              <span className="italic text-slate-500">A definir</span>
            )}
          </span>
          <span className="font-mono text-sm font-bold tabular-nums pl-2">
            {isFinished || isLive ? match.scoreTeamA : "-"}
          </span>
        </div>

        <div
          className={cn(
            "flex items-center justify-between rounded-lg border px-3 py-2 text-xs sm:text-sm",
            isBWinner
              ? "border-emerald-500/40 bg-emerald-500/10 text-white font-semibold"
              : "border-slate-800 bg-[#090e18] text-slate-200",
          )}
        >
          <span className="truncate">
            {teamB ? (
              <>
                <span className="font-mono text-amber-300 mr-1.5">
                  [{teamB.tag}]
                </span>
                {teamB.name}
              </>
            ) : (
              <span className="italic text-slate-500">A definir</span>
            )}
          </span>
          <span className="font-mono text-sm font-bold tabular-nums pl-2">
            {isFinished || isLive ? match.scoreTeamB : "-"}
          </span>
        </div>
      </div>

      <MatchSeriesSchedule match={match} tagA={teamA?.tag} tagB={teamB?.tag} />

      <MatchPredictionWidget
        slug={slug}
        match={match}
        teamA={teamA}
        teamB={teamB}
        summary={summary}
        isAuthenticated={isAuthenticated}
        onPredictionSaved={onPredictionSaved}
        loginNextPath={`/t/${slug}/predictions`}
      />
    </div>
  );
}
