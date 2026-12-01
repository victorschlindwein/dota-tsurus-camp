"use client";

import { useId, useState } from "react";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Lock,
  LogIn,
  Users,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  canPredictMatch,
  type MatchPredictionSummaryDTO,
} from "@/features/predictions/prediction-utils";
import { cn } from "@/lib/utils";
import type { TeamDTO } from "@/types/domain";
import type { MatchDTO } from "@/types/realtime";

export interface MatchPredictionWidgetProps {
  slug: string;
  match: MatchDTO;
  teamA: TeamDTO | undefined;
  teamB: TeamDTO | undefined;
  summary: MatchPredictionSummaryDTO | undefined;
  isAuthenticated: boolean;
  onPredictionSaved: (
    matchId: string,
    summary: MatchPredictionSummaryDTO,
  ) => void;
  loginNextPath?: string;
}

interface PredictApiResponse {
  ok: boolean;
  summary?: MatchPredictionSummaryDTO;
  error?: string;
}

export function MatchPredictionWidget({
  slug,
  match,
  teamA,
  teamB,
  summary,
  isAuthenticated,
  onPredictionSaved,
  loginNextPath,
}: MatchPredictionWidgetProps) {
  const votersPanelId = useId();
  const [showVoters, setShowVoters] = useState(false);
  const [submittingTeamId, setSubmittingTeamId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!teamA || !teamB || !match.teamAId || !match.teamBId) {
    return (
      <div className="border-t border-slate-800/80 pt-2">
        <p className="text-[11px] italic text-slate-500">
          Aguardando definição dos times
        </p>
      </div>
    );
  }

  const eligibility = canPredictMatch(match);
  const totalVotes = summary?.totalVotes ?? 0;
  const teamACount = summary?.teamA.count ?? 0;
  const teamAPct = summary?.teamA.percentage ?? 0;
  const teamAVoters = summary?.teamA.voters ?? [];
  const teamBCount = summary?.teamB.count ?? 0;
  const teamBPct = summary?.teamB.percentage ?? 0;
  const teamBVoters = summary?.teamB.voters ?? [];
  const userPredictedTeamId = summary?.userPredictedTeamId ?? null;

  const isFinishedWithWinner =
    match.status === "FINISHED" && match.winnerTeamId !== null;
  const userDidPredict = userPredictedTeamId !== null;
  const userGuessedCorrectly =
    isFinishedWithWinner &&
    userDidPredict &&
    userPredictedTeamId === match.winnerTeamId;
  const userGuessedWrong =
    isFinishedWithWinner &&
    userDidPredict &&
    userPredictedTeamId !== match.winnerTeamId;

  const predictedTeam =
    userPredictedTeamId === teamA.id
      ? teamA
      : userPredictedTeamId === teamB.id
        ? teamB
        : null;

  const targetNextPath = loginNextPath ?? `/t/${slug}/bracket`;
  const loginHref = `/login?next=${targetNextPath}`;

  async function handlePredict(teamId: string) {
    if (
      !eligibility.ok ||
      submittingTeamId !== null ||
      userPredictedTeamId === teamId
    ) {
      return;
    }

    setSubmittingTeamId(teamId);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/tournaments/${encodeURIComponent(slug)}/matches/${encodeURIComponent(match.id)}/predict`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ predictedWinnerTeamId: teamId }),
        },
      );

      let payload: PredictApiResponse | null = null;
      try {
        payload = (await response.json()) as PredictApiResponse;
      } catch {
        payload = null;
      }

      if (!response.ok || !payload?.ok || !payload.summary) {
        setErrorMessage(
          payload?.error ??
            "Não foi possível registrar seu palpite. Tente novamente.",
        );
        return;
      }

      onPredictionSaved(match.id, payload.summary);
    } catch {
      setErrorMessage(
        "Falha de conexão ao registrar palpite. Tente novamente.",
      );
    } finally {
      setSubmittingTeamId(null);
    }
  }

  return (
    <div className="@container border-t border-slate-800/80 pt-2.5 space-y-2">
      {/* Cabeçalho + status */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <span className="font-medium text-slate-400 tabular-nums">
          Bolão • {totalVotes} {totalVotes === 1 ? "palpite" : "palpites"}
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {!eligibility.ok ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900/90 px-2 py-0.5 text-[10px] font-medium text-slate-300">
              <Lock className="h-2.5 w-2.5 text-slate-400" aria-hidden="true" />
              Palpites encerrados
            </span>
          ) : null}

          {userGuessedCorrectly ? (
            <Badge variant="radiant" className="px-2 py-0.5 text-[10px]">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Acertou!
            </Badge>
          ) : userGuessedWrong ? (
            <Badge variant="dire" className="px-2 py-0.5 text-[10px]">
              <XCircle className="h-3 w-3" aria-hidden="true" />
              Errou
            </Badge>
          ) : null}
        </div>
      </div>

      {/* Percentuais e barra proporcional */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
          <span className="font-medium text-sky-300 truncate">
            <span className="font-mono">[{teamA.tag}]</span> {teamAPct}%{" "}
            <span className="text-slate-500">({teamACount})</span>
          </span>
          <span className="font-medium text-amber-300 truncate text-right">
            <span className="text-slate-500">({teamBCount})</span> {teamBPct}%{" "}
            <span className="font-mono">[{teamB.tag}]</span>
          </span>
        </div>

        <div
          aria-hidden="true"
          className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
        >
          {totalVotes > 0 ? (
            <>
              <div
                className="h-full bg-sky-400 transition-[width] duration-300"
                style={{ width: `${teamAPct}%` }}
              />
              <div
                className="h-full bg-amber-400 transition-[width] duration-300"
                style={{ width: `${teamBPct}%` }}
              />
            </>
          ) : null}
        </div>
      </div>

      {/* Controles de palpite */}
      {eligibility.ok ? (
        isAuthenticated ? (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { team: teamA, side: "A" as const },
                { team: teamB, side: "B" as const },
              ].map(({ team, side }) => {
                const isSelected = userPredictedTeamId === team.id;
                const isLoadingThis = submittingTeamId === team.id;
                const isDisabled = submittingTeamId !== null;

                return (
                  <button
                    key={team.id}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={isDisabled}
                    onClick={() => void handlePredict(team.id)}
                    className={cn(
                      "min-h-7 min-w-0 flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-60",
                      isSelected
                        ? side === "A"
                          ? "border-sky-400/70 bg-sky-500/20 text-sky-100 font-semibold"
                          : "border-amber-400/70 bg-amber-500/20 text-amber-100 font-semibold"
                        : "border-slate-700/80 bg-[#090e18] text-slate-200 hover:border-slate-600 hover:bg-slate-800/70",
                    )}
                  >
                    {isLoadingThis ? (
                      <span
                        aria-hidden="true"
                        className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
                      />
                    ) : isSelected ? (
                      <Check
                        className="h-3 w-3 shrink-0 text-emerald-300"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="font-mono font-bold shrink-0">
                      [{team.tag}]
                    </span>
                    <span className="truncate">{team.name}</span>
                  </button>
                );
              })}
            </div>

            {errorMessage ? (
              <p
                role="alert"
                className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200"
              >
                {errorMessage}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090e18] px-2.5 py-1.5">
            <span className="text-[11px] text-slate-400">
              Palpite no vencedor
            </span>
            <Link
              href={loginHref}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 rounded"
            >
              <LogIn className="h-3 w-3" aria-hidden="true" />
              Entre para palpitar
            </Link>
          </div>
        )
      ) : predictedTeam ? (
        <p className="text-[11px] text-slate-400 truncate">
          Seu palpite:{" "}
          <span className="font-mono font-semibold text-slate-200">
            [{predictedTeam.tag}] {predictedTeam.name}
          </span>
        </p>
      ) : null}

      {/* Transparência de votos (lista de votantes) */}
      <div>
        <button
          type="button"
          aria-expanded={showVoters}
          aria-controls={votersPanelId}
          onClick={() => setShowVoters((open) => !open)}
          className="inline-flex min-h-6 items-center gap-1.5 rounded px-1 py-0.5 text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
        >
          <Users className="h-3 w-3 text-slate-400" aria-hidden="true" />
          <span>Ver votantes ({totalVotes})</span>
          <ChevronDown
            className={cn(
              "h-3 w-3 transition-transform duration-150",
              showVoters ? "rotate-180" : "",
            )}
            aria-hidden="true"
          />
        </button>

        {showVoters ? (
          <div
            id={votersPanelId}
            className="mt-1.5 grid grid-cols-1 @[230px]:grid-cols-2 gap-2 rounded-lg border border-slate-800/90 bg-[#090e18] p-2.5 text-[11px]"
          >
            <div className="min-w-0 space-y-1">
              <p className="flex items-center justify-between gap-1 font-semibold text-sky-300 border-b border-slate-800/80 pb-1">
                <span className="truncate font-mono">[{teamA.tag}]</span>
                <span className="shrink-0 tabular-nums text-[10px] text-slate-400">
                  {teamACount} ({teamAPct}%)
                </span>
              </p>
              {teamAVoters.length === 0 ? (
                <p className="italic text-slate-500">Nenhum voto</p>
              ) : (
                <ul className="space-y-0.5 text-slate-200">
                  {teamAVoters.map((voter) => (
                    <li key={voter.userId} className="truncate">
                      {voter.displayName}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <p className="flex items-center justify-between gap-1 font-semibold text-amber-300 border-b border-slate-800/80 pb-1">
                <span className="truncate font-mono">[{teamB.tag}]</span>
                <span className="shrink-0 tabular-nums text-[10px] text-slate-400">
                  {teamBCount} ({teamBPct}%)
                </span>
              </p>
              {teamBVoters.length === 0 ? (
                <p className="italic text-slate-500">Nenhum voto</p>
              ) : (
                <ul className="space-y-0.5 text-slate-200">
                  {teamBVoters.map((voter) => (
                    <li key={voter.userId} className="truncate">
                      {voter.displayName}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
