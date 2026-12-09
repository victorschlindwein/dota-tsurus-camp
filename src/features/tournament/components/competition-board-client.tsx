"use client";

import { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  RefreshCw,
  Trophy,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useTournamentStream } from "@/features/draft/hooks/use-tournament-stream";
import { MatchSeriesSchedule } from "@/features/match/components/match-series-schedule";
import { MatchPredictionWidget } from "@/features/predictions/components/match-prediction-widget";
import { PredictionLeaderboard } from "@/features/predictions/components/prediction-leaderboard";
import type {
  MatchPredictionSummaryDTO,
  PredictionLeaderboardRowDTO,
} from "@/features/predictions/prediction-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TeamDTO } from "@/types/domain";
import type {
  MatchDTO,
  TiebreakerNote,
  TournamentSnapshotDTO,
} from "@/types/realtime";

const TIEBREAKER_LABELS: Record<TiebreakerNote, string> = {
  POINTS: "Pontos",
  HEAD_TO_HEAD: "Confronto Direto",
  MINI_TABLE: "Mini-Tabela",
  TOTAL_KILLS: "Total de Kills",
  UNRESOLVED_TIE: "Empate Absoluto",
};

function teamDisplay(team: TeamDTO | undefined, fallback: string): string {
  if (!team) return fallback;
  return `[${team.tag}] ${team.name}`;
}

function MatchCard({
  slug,
  match,
  teamMap,
  slotSourceA,
  slotSourceB,
  predictionSummary,
  isAuthenticated,
  onPredictionSaved,
}: {
  slug: string;
  match: MatchDTO;
  teamMap: Map<string, TeamDTO>;
  slotSourceA: string;
  slotSourceB: string;
  predictionSummary: MatchPredictionSummaryDTO | undefined;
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
        "rounded-xl border bg-[#0e1522] p-3 space-y-2 transition-colors",
        isLive
          ? "border-emerald-400/70 ring-1 ring-emerald-400/30"
          : isFinished
            ? "border-slate-700"
            : "border-slate-800",
      )}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-mono font-semibold text-slate-400">
          {match.bracketSlot ?? `R${match.roundNumber} M${match.matchOrder}`} •
          Md{match.bestOf}
        </span>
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
            "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs",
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
                {teamA.seed !== null ? (
                  <span className="ml-1.5 text-[10px] text-slate-400 tabular-nums">
                    (#{teamA.seed})
                  </span>
                ) : null}
              </>
            ) : (
              <span className="italic text-slate-500">{slotSourceA}</span>
            )}
          </span>
          <span className="font-mono text-sm font-bold tabular-nums pl-2">
            {isFinished || isLive ? match.scoreTeamA : "-"}
          </span>
        </div>

        <div
          className={cn(
            "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs",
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
                {teamB.seed !== null ? (
                  <span className="ml-1.5 text-[10px] text-slate-400 tabular-nums">
                    (#{teamB.seed})
                  </span>
                ) : null}
              </>
            ) : (
              <span className="italic text-slate-500">{slotSourceB}</span>
            )}
          </span>
          <span className="font-mono text-sm font-bold tabular-nums pl-2">
            {isFinished || isLive ? match.scoreTeamB : "-"}
          </span>
        </div>
      </div>

      {!match.isWalkover &&
      (isFinished || isLive) &&
      (match.killsTeamA > 0 || match.killsTeamB > 0) ? (
        <p className="text-[11px] text-slate-400 text-right tabular-nums">
          Kills: {match.killsTeamA} – {match.killsTeamB}
        </p>
      ) : null}

      <MatchSeriesSchedule match={match} tagA={teamA?.tag} tagB={teamB?.tag} />

      <MatchPredictionWidget
        slug={slug}
        match={match}
        teamA={teamA}
        teamB={teamB}
        summary={predictionSummary}
        isAuthenticated={isAuthenticated}
        onPredictionSaved={onPredictionSaved}
      />
    </div>
  );
}

type CompetitionBoardView = "ALL" | "COMPETITION" | "RANKING";

export function CompetitionBoardClient({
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
  const [activeView, setActiveView] = useState<CompetitionBoardView>("ALL");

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
      // Ignora falhas transitórias de rede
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

  const teamMap = useMemo(
    () => new Map(snapshot.teams.map((t) => [t.id, t])),
    [snapshot.teams],
  );

  const groupMatches = useMemo(
    () =>
      snapshot.matches
        .filter((m) => m.stage === "GROUP_STAGE")
        .sort((a, b) =>
          a.roundNumber !== b.roundNumber
            ? a.roundNumber - b.roundNumber
            : a.matchOrder - b.matchOrder,
        ),
    [snapshot.matches],
  );

  const groupRounds = useMemo(() => {
    const byRound = new Map<number, MatchDTO[]>();
    for (const m of groupMatches) {
      const list = byRound.get(m.roundNumber);
      if (list) list.push(m);
      else byRound.set(m.roundNumber, [m]);
    }
    return Array.from(byRound.entries()).sort(([a], [b]) => a - b);
  }, [groupMatches]);

  const upperMatches = useMemo(
    () =>
      snapshot.matches
        .filter((m) => m.stage === "UPPER_BRACKET")
        .sort((a, b) =>
          a.roundNumber !== b.roundNumber
            ? a.roundNumber - b.roundNumber
            : a.matchOrder - b.matchOrder,
        ),
    [snapshot.matches],
  );

  const lowerMatches = useMemo(
    () =>
      snapshot.matches
        .filter((m) => m.stage === "LOWER_BRACKET")
        .sort((a, b) =>
          a.roundNumber !== b.roundNumber
            ? a.roundNumber - b.roundNumber
            : a.matchOrder - b.matchOrder,
        ),
    [snapshot.matches],
  );

  const grandFinalMatch = useMemo(
    () => snapshot.matches.find((m) => m.stage === "GRAND_FINAL") ?? null,
    [snapshot.matches],
  );

  // Mapa de origem de cada slot (matchId:A/B -> descrição de quem alimenta aquele slot)
  const slotOriginMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of snapshot.matches) {
      if (m.stage === "GROUP_STAGE") continue;
      const label = m.bracketSlot ?? m.id;
      if (m.nextWinnerMatchId && m.nextWinnerSlot) {
        map.set(
          `${m.nextWinnerMatchId}:${m.nextWinnerSlot}`,
          `Vencedor ${label}`,
        );
      }
      if (m.nextLoserMatchId && m.nextLoserSlot) {
        map.set(
          `${m.nextLoserMatchId}:${m.nextLoserSlot}`,
          `Perdedor ${label}`,
        );
      }
    }
    return map;
  }, [snapshot.matches]);

  // Identifica times Seeds 5..N que receberam BYE automático direto para rodadas posteriores da Lower Bracket
  const lowerByeTeams = useMemo(() => {
    if (lowerMatches.length === 0) return [];
    const firstLowerRound = Math.min(...lowerMatches.map((m) => m.roundNumber));
    const byeReceivers: Array<{ team: TeamDTO; targetSlot: string }> = [];

    for (const m of lowerMatches) {
      if (m.roundNumber <= firstLowerRound) continue;
      for (const side of ["A", "B"] as const) {
        const teamId = side === "A" ? m.teamAId : m.teamBId;
        if (!teamId) continue;
        const hasFeeder = slotOriginMap.has(`${m.id}:${side}`);
        if (!hasFeeder) {
          const team = teamMap.get(teamId);
          if (team) {
            byeReceivers.push({
              team,
              targetSlot: m.bracketSlot ?? `R${m.roundNumber}`,
            });
          }
        }
      }
    }
    return byeReceivers;
  }, [lowerMatches, slotOriginMap, teamMap]);

  const upperRounds = useMemo(() => {
    const map = new Map<number, MatchDTO[]>();
    for (const m of upperMatches) {
      const list = map.get(m.roundNumber);
      if (list) list.push(m);
      else map.set(m.roundNumber, [m]);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a - b);
  }, [upperMatches]);

  const lowerRounds = useMemo(() => {
    const map = new Map<number, MatchDTO[]>();
    for (const m of lowerMatches) {
      const list = map.get(m.roundNumber);
      if (list) list.push(m);
      else map.set(m.roundNumber, [m]);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a - b);
  }, [lowerMatches]);

  const champion =
    grandFinalMatch?.status === "FINISHED" && grandFinalMatch.winnerTeamId
      ? (teamMap.get(grandFinalMatch.winnerTeamId) ?? null)
      : null;

  return (
    <div className="space-y-6">
      {/* Status SSE + Campeão */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0e1522] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {connectionStatus === "open" ? (
            <Badge variant="live">
              <Wifi className="h-3 w-3" />
              Placar ao Vivo
            </Badge>
          ) : connectionStatus === "connecting" ? (
            <Badge variant="sky">Conectando...</Badge>
          ) : (
            <Badge variant="dire">
              <WifiOff className="h-3 w-3" />
              Reconectando...
            </Badge>
          )}
          <span className="text-xs text-slate-400 tabular-nums">
            {snapshot.teams.length} times • Grupos Md
            {snapshot.tournament.groupBestOf} • Playoffs Md
            {snapshot.tournament.playoffBestOf} • Final Md
            {snapshot.tournament.grandFinalBestOf}
          </span>
        </div>

        <Button variant="ghost" size="sm" onClick={handleManualResync}>
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </Button>
      </div>

      {/* Barra de visualização rápida */}
      <div
        role="group"
        aria-label="Visualização da competição"
        className="flex flex-wrap items-center gap-2"
      >
        {(
          [
            { id: "ALL", label: "Visão Completa" },
            { id: "COMPETITION", label: "Playoffs & Grupos" },
            {
              id: "RANKING",
              label: `Ranking de Palpites (${predictionRanking.length})`,
            },
          ] as const
        ).map((tab) => {
          const isActive = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveView(tab.id)}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400",
                isActive
                  ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                  : "border-slate-800 bg-[#0e1522] text-slate-300 hover:bg-slate-800/70 hover:text-white",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeView !== "COMPETITION" && activeView === "RANKING" ? (
        <PredictionLeaderboard
          ranking={predictionRanking}
          currentUserId={currentUserId}
        />
      ) : null}

      {activeView !== "RANKING" ? (
        <>
          {champion ? (
            <section className="rounded-xl border border-amber-400/60 bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-transparent p-5 flex items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-amber-400/50 bg-amber-500/20 text-amber-300">
                <Trophy className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">
                  Campeão do Torneio
                </p>
                <h2 className="text-xl font-extrabold text-white">
                  [{champion.tag}] {champion.name}
                </h2>
              </div>
            </section>
          ) : null}

          {/* Fase 2: Chaveamento Playoffs (exibido primeiro quando já gerado) */}
          {upperMatches.length > 0 ||
          lowerMatches.length > 0 ||
          grandFinalMatch ? (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <GitBranch className="h-5 w-5 text-amber-400" />
                  Playoffs — Asymmetric Double Elimination (
                  {snapshot.teams.length} Times)
                </h2>
                <p className="text-xs text-slate-400">
                  Seeds 1–4 iniciam na Upper • Seeds 5+ iniciam na Lower
                </p>
              </div>

              {lowerByeTeams.length > 0 ? (
                <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 px-4 py-3 flex flex-wrap items-center gap-2 text-xs text-sky-200">
                  <span className="font-semibold">
                    Byes Automáticos na Lower Bracket:
                  </span>
                  {lowerByeTeams.map(({ team, targetSlot }) => (
                    <Badge key={team.id} variant="sky" className="tabular-nums">
                      [{team.tag}] {team.name} (#{team.seed}) → BYE direto para{" "}
                      {targetSlot}
                    </Badge>
                  ))}
                </div>
              ) : null}

              <div className="space-y-5">
                {/* Upper Bracket */}
                <div className="rounded-xl border border-slate-800 bg-[#0b111c] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold uppercase tracking-wider text-sky-300">
                      Upper Bracket (Seeds 1–4)
                    </h3>
                  </div>
                  <div className="overflow-x-auto pb-1">
                    <div className="flex gap-4 min-w-max">
                      {upperRounds.map(([roundNum, roundMatches]) => (
                        <div
                          key={roundNum}
                          className="w-[290px] shrink-0 space-y-3"
                        >
                          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                            {roundNum === 1
                              ? "Upper Semifinais"
                              : "Upper Final"}
                          </p>
                          <div className="space-y-3">
                            {roundMatches.map((m) => (
                              <MatchCard
                                key={m.id}
                                slug={slug}
                                match={m}
                                teamMap={teamMap}
                                slotSourceA={
                                  slotOriginMap.get(`${m.id}:A`) ?? "A definir"
                                }
                                slotSourceB={
                                  slotOriginMap.get(`${m.id}:B`) ?? "A definir"
                                }
                                predictionSummary={predictionsByMatch[m.id]}
                                isAuthenticated={isAuthenticated}
                                onPredictionSaved={handlePredictionSaved}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Lower Bracket */}
                <div className="rounded-xl border border-slate-800 bg-[#0b111c] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold uppercase tracking-wider text-rose-300">
                      Lower Bracket (Eliminação Direta)
                    </h3>
                  </div>
                  <div className="overflow-x-auto pb-1">
                    <div className="flex gap-4 min-w-max">
                      {lowerRounds.map(([roundNum, roundMatches]) => (
                        <div
                          key={roundNum}
                          className="w-[290px] shrink-0 space-y-3"
                        >
                          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                            Lower Rodada {roundNum}
                          </p>
                          <div className="space-y-3">
                            {roundMatches.map((m) => (
                              <MatchCard
                                key={m.id}
                                slug={slug}
                                match={m}
                                teamMap={teamMap}
                                slotSourceA={
                                  slotOriginMap.get(`${m.id}:A`) ??
                                  "BYE / A definir"
                                }
                                slotSourceB={
                                  slotOriginMap.get(`${m.id}:B`) ??
                                  "BYE / A definir"
                                }
                                predictionSummary={predictionsByMatch[m.id]}
                                isAuthenticated={isAuthenticated}
                                onPredictionSaved={handlePredictionSaved}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Grand Final */}
                {grandFinalMatch ? (
                  <div className="rounded-xl border border-amber-500/40 bg-[#0e1522] p-4 space-y-3 max-w-md">
                    <h3 className="text-sm font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
                      <Trophy className="h-4 w-4" />
                      Grand Final (Sem Bracket Reset)
                    </h3>
                    <MatchCard
                      slug={slug}
                      match={grandFinalMatch}
                      teamMap={teamMap}
                      slotSourceA={
                        slotOriginMap.get(`${grandFinalMatch.id}:A`) ??
                        "Campeão Upper"
                      }
                      slotSourceB={
                        slotOriginMap.get(`${grandFinalMatch.id}:B`) ??
                        "Campeão Lower"
                      }
                      predictionSummary={predictionsByMatch[grandFinalMatch.id]}
                      isAuthenticated={isAuthenticated}
                      onPredictionSaved={handlePredictionSaved}
                    />
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Fase 1: Classificação Round Robin */}
          <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-white">
                  Classificação — Fase de Grupos (Round Robin)
                </h2>
                <p className="text-xs text-slate-400">
                  Critérios: Pontos → Confronto Direto / Mini-Tabela → Total de
                  Kills (W.O. = 0 kills) → Desempate Manual.
                </p>
              </div>
            </div>

            {snapshot.hasUnresolvedTie ? (
              <div
                role="alert"
                className="flex items-center gap-2.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-4 py-3 text-xs sm:text-sm text-amber-200"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Empate absoluto detectado após Total de Kills. O Administrador
                  deve definir a ordem manual dos seeds antes de avançar aos
                  Playoffs.
                </span>
              </div>
            ) : null}

            {snapshot.standings.length === 0 ? (
              <p className="text-sm text-slate-400">
                Nenhum time cadastrado para classificação.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 pr-3">#</th>
                      <th className="py-2.5 px-3">Time</th>
                      <th className="py-2.5 px-3 text-right">Pts</th>
                      <th className="py-2.5 px-3 text-right">J</th>
                      <th className="py-2.5 px-3 text-right">V</th>
                      <th className="py-2.5 px-3 text-right">E</th>
                      <th className="py-2.5 px-3 text-right">D</th>
                      <th className="py-2.5 px-3 text-right">Kills</th>
                      <th className="py-2.5 pl-3">Desempate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 tabular-nums">
                    {snapshot.standings.map((row) => {
                      const isUpper = row.rank <= 4;
                      const team = teamMap.get(row.teamId);
                      return (
                        <tr
                          key={row.teamId}
                          className="hover:bg-slate-800/30 transition-colors"
                        >
                          <td className="py-2.5 pr-3 font-mono font-bold">
                            <span
                              className={cn(
                                "inline-flex h-6 w-6 items-center justify-center rounded-md text-xs",
                                isUpper
                                  ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                                  : "bg-slate-800 text-slate-300",
                              )}
                            >
                              {row.rank}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-300">
                                {row.teamTag}
                              </span>
                              <span className="font-semibold text-white">
                                {row.teamName}
                              </span>
                              <span className="hidden sm:inline text-[11px] text-slate-400">
                                {isUpper ? "• Upper" : "• Lower"}
                              </span>
                              {team?.seed ? (
                                <Badge variant="gold">Seed #{team.seed}</Badge>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-white">
                            {row.points}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-300">
                            {row.played}
                          </td>
                          <td className="py-2.5 px-3 text-right text-emerald-300">
                            {row.wins}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-400">
                            {row.draws}
                          </td>
                          <td className="py-2.5 px-3 text-right text-rose-300">
                            {row.losses}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-200">
                            {row.totalKills}
                          </td>
                          <td className="py-2.5 pl-3">
                            <Badge
                              variant={
                                row.tiebreakerNote === "UNRESOLVED_TIE"
                                  ? "dire"
                                  : row.tiebreakerNote === "POINTS"
                                    ? "muted"
                                    : "sky"
                              }
                            >
                              {TIEBREAKER_LABELS[row.tiebreakerNote]}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Rodadas da Fase de Grupos (com folga / BYE explícito quando N ímpar) */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">
                Partidas da Fase de Grupos ({groupMatches.length})
              </h2>
              {groupMatches.length > 0 &&
              groupMatches.every((m) => m.status === "FINISHED") ? (
                <Badge variant="radiant">
                  <CheckCircle2 className="h-3 w-3" />
                  Grupos Concluídos
                </Badge>
              ) : null}
            </div>

            {groupRounds.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-6 text-sm text-slate-400">
                As partidas da fase de grupos serão geradas automaticamente após
                a conclusão do Snake Draft.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {groupRounds.map(([roundNum, roundMatches]) => {
                  const playingIds = new Set<string>();
                  for (const m of roundMatches) {
                    if (m.teamAId) playingIds.add(m.teamAId);
                    if (m.teamBId) playingIds.add(m.teamBId);
                  }
                  const byeTeams = snapshot.teams.filter(
                    (t) => !playingIds.has(t.id),
                  );

                  return (
                    <div
                      key={roundNum}
                      className="rounded-xl border border-slate-800 bg-[#0b111c] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold uppercase tracking-wider text-slate-200 tabular-nums">
                          Rodada {roundNum}
                        </h3>
                        {byeTeams.map((byeTeam) => (
                          <Badge key={byeTeam.id} variant="muted">
                            Folga (BYE): {teamDisplay(byeTeam, byeTeam.name)}
                          </Badge>
                        ))}
                      </div>

                      <div className="space-y-2.5">
                        {roundMatches.map((m) => (
                          <MatchCard
                            key={m.id}
                            slug={slug}
                            match={m}
                            teamMap={teamMap}
                            slotSourceA="A definir"
                            slotSourceB="A definir"
                            predictionSummary={predictionsByMatch[m.id]}
                            isAuthenticated={isAuthenticated}
                            onPredictionSaved={handlePredictionSaved}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}

      {activeView === "ALL" ? (
        <PredictionLeaderboard
          ranking={predictionRanking}
          currentUserId={currentUserId}
        />
      ) : null}
    </div>
  );
}
