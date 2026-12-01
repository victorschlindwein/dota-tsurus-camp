"use client";

import { useId } from "react";
import { Award, Clock, Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { UserRoleBadge } from "@/features/auth/components/user-role-badge";
import type { PredictionLeaderboardRowDTO } from "@/features/predictions/prediction-utils";
import { cn } from "@/lib/utils";

const LEADERBOARD_DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "America/Sao_Paulo",
});

function formatLastCorrectVote(timestampMs: number | null): string {
  if (timestampMs === null) return "—";
  return LEADERBOARD_DATE_FORMATTER.format(new Date(timestampMs));
}

function getAccuracyPercentage(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct / total) * 100);
}

export function PredictionLeaderboard({
  ranking,
  currentUserId = null,
}: {
  ranking: PredictionLeaderboardRowDTO[];
  currentUserId?: string | null;
}) {
  const headingId = useId();

  const rankCounts = new Map<number, number>();
  for (const row of ranking) {
    rankCounts.set(row.rank, (rankCounts.get(row.rank) ?? 0) + 1);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-xl border border-slate-800 bg-[#0e1522] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2
            id={headingId}
            className="text-lg font-bold text-white flex items-center gap-2"
          >
            <Trophy className="h-5 w-5 text-amber-400" aria-hidden="true" />
            Ranking de Acertadores (Bolão)
          </h2>
          <p className="text-xs text-slate-400">
            Desempate: maior nº de acertos → quem registrou o último voto
            certeiro mais cedo (
            <code className="font-mono text-slate-300">
              lastCorrectVoteAt ASC
            </code>
            ). Empates exatos mantêm a mesma posição.
          </p>
        </div>

        {ranking.length > 0 ? (
          <Badge variant="muted" className="self-start tabular-nums">
            <Award className="h-3 w-3 text-amber-400" aria-hidden="true" />
            {ranking.length}{" "}
            {ranking.length === 1 ? "participante" : "participantes"}
          </Badge>
        ) : null}
      </div>

      {ranking.length === 0 ? (
        <div className="rounded-lg border border-slate-800/90 bg-[#090e18] p-6 text-center space-y-1.5">
          <p className="text-sm font-medium text-slate-200">
            Nenhum acerto contabilizado ainda
          </p>
          <p className="text-xs text-slate-400">
            O ranking será atualizado automaticamente assim que partidas com
            palpites registrados forem finalizadas com vencedor definido.
          </p>
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={headingId}
          className="overflow-x-auto rounded-lg border border-slate-800/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
        >
          <table className="w-full text-left text-sm border-collapse">
            <caption className="sr-only">
              Ranking de acertadores do bolão com posição, participante,
              acertos, total de palpites, aproveitamento e último acerto.
            </caption>
            <thead>
              <tr className="border-b border-slate-800 bg-[#0b111c] text-xs uppercase tracking-wider text-slate-400">
                <th scope="col" className="py-2.5 pl-3 pr-2">
                  Posição
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Participante
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  Acertos
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  Palpites
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  % Aproveitamento
                </th>
                <th scope="col" className="py-2.5 pl-3 pr-3 text-right">
                  Último Acerto
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 tabular-nums">
              {ranking.map((row) => {
                const isTied = (rankCounts.get(row.rank) ?? 0) > 1;
                const isCurrentUser =
                  currentUserId !== null && row.userId === currentUserId;
                const accuracyPct = getAccuracyPercentage(
                  row.correctPredictions,
                  row.totalPredictions,
                );

                return (
                  <tr
                    key={row.userId}
                    className={cn(
                      "transition-colors",
                      isCurrentUser
                        ? "bg-amber-500/10 hover:bg-amber-500/15"
                        : "hover:bg-slate-800/30",
                    )}
                  >
                    <td className="py-2.5 pl-3 pr-2 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span
                          className={cn(
                            "inline-flex h-6 min-w-7 items-center justify-center rounded-md px-1.5 font-mono text-xs font-bold border",
                            row.rank === 1
                              ? "border-amber-400/60 bg-amber-500/20 text-amber-300"
                              : row.rank === 2
                                ? "border-slate-400/50 bg-slate-500/20 text-slate-200"
                                : row.rank === 3
                                  ? "border-orange-500/50 bg-orange-500/15 text-orange-300"
                                  : "border-slate-800 bg-slate-900 text-slate-300",
                          )}
                        >
                          #{row.rank}
                        </span>
                        {isTied ? (
                          <span className="text-[10px] font-medium text-slate-400">
                            Empate
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <th scope="row" className="py-2.5 px-3 font-normal">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-white">
                          {row.displayName}
                        </span>
                        <span className="font-mono text-xs text-slate-400">
                          @{row.username}
                        </span>
                        <UserRoleBadge role={row.role} />
                        {isCurrentUser ? (
                          <Badge
                            variant="gold"
                            className="px-2 py-0 text-[10px]"
                          >
                            Você
                          </Badge>
                        ) : null}
                      </div>
                    </th>

                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-300">
                      {row.correctPredictions}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                      {row.totalPredictions}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-sky-300">
                      {accuracyPct}%
                    </td>

                    <td className="py-2.5 pl-3 pr-3 text-right font-mono text-xs text-slate-300 whitespace-nowrap">
                      {row.lastCorrectVoteAt !== null ? (
                        <span className="inline-flex items-center justify-end gap-1">
                          <Clock
                            className="h-3 w-3 text-slate-500"
                            aria-hidden="true"
                          />
                          <time
                            dateTime={new Date(
                              row.lastCorrectVoteAt,
                            ).toISOString()}
                            suppressHydrationWarning
                          >
                            {formatLastCorrectVote(row.lastCorrectVoteAt)}
                          </time>
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
