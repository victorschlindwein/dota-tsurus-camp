import { CalendarClock, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { MatchDTO, MatchGamePublicDTO } from "@/types/realtime";
import {
  describeGameSchedule,
  describeSeriesLiveState,
  formatDuration,
  gameStatusBadge,
  isSeriesManualResult,
  openDotaMatchUrl,
} from "./match-game-display";

function gameResultText(
  game: MatchGamePublicDTO,
  match: Pick<MatchDTO, "teamAId" | "teamBId">,
  tagA: string | undefined,
  tagB: string | undefined,
): string | null {
  if (game.status !== "FINISHED" || !game.winnerTeamId) return null;
  const winnerTag =
    game.winnerTeamId === match.teamAId
      ? (tagA ?? "Time A")
      : game.winnerTeamId === match.teamBId
        ? (tagB ?? "Time B")
        : "—";
  if (game.isWalkover) return `W.O. para ${winnerTag}`;
  const parts = [`Vitória ${winnerTag}`];
  if (game.killsTeamA !== null && game.killsTeamB !== null) {
    parts.push(`kills ${game.killsTeamA} x ${game.killsTeamB}`);
  }
  const duration = formatDuration(game.durationSeconds);
  if (duration) parts.push(duration);
  return parts.join(" • ");
}

/**
 * Agenda pública de uma série (Spec 09 §10.2): horário do jogo 1, "próximo
 * jogo" em destaque, estado ao vivo, W.O. por jogo e a lista expansível dos
 * jogos. Série com resultado lançado manualmente (D13) não mostra jogos.
 */
export function MatchSeriesSchedule({
  match,
  tagA,
  tagB,
  className,
}: {
  match: MatchDTO;
  tagA: string | undefined;
  tagB: string | undefined;
  className?: string;
}) {
  const games = match.games ?? [];
  const scheduledAt = match.scheduledAt ?? null;
  if (isSeriesManualResult(match)) return null;
  if (scheduledAt === null && games.length === 0) return null;

  const isFinished = match.status === "FINISHED";
  const liveState = isFinished ? null : describeSeriesLiveState(games);
  const nextGame = isFinished ? null : (match.nextGame ?? null);
  const walkoverGames = games.filter(
    (g) => g.status === "FINISHED" && g.isWalkover,
  );
  const showFirstGameLine =
    scheduledAt !== null && (nextGame === null || nextGame.gameNumber !== 1);

  return (
    <div
      className={cn(
        "space-y-1.5 rounded-lg border border-slate-800 bg-[#090e18] px-2.5 py-2 text-[11px] text-slate-300",
        className,
      )}
    >
      {liveState ? (
        <Badge variant={liveState.variant}>{liveState.label}</Badge>
      ) : null}

      {nextGame && !liveState ? (
        <p className="flex items-start gap-1.5 font-semibold text-amber-200">
          <CalendarClock
            className="mt-px h-3.5 w-3.5 shrink-0 text-amber-400"
            aria-hidden="true"
          />
          <span suppressHydrationWarning>
            Próximo jogo: Jogo {nextGame.gameNumber} —{" "}
            {describeGameSchedule(nextGame)}
          </span>
        </p>
      ) : null}

      {showFirstGameLine ? (
        <p className="flex items-start gap-1.5 text-slate-400">
          <CalendarClock
            className="mt-px h-3.5 w-3.5 shrink-0 text-slate-500"
            aria-hidden="true"
          />
          <span suppressHydrationWarning>
            Jogo 1:{" "}
            {describeGameSchedule({
              gameNumber: 1,
              scheduleMode: "AT_TIME",
              scheduledAt,
            })}
          </span>
        </p>
      ) : null}

      {walkoverGames.length > 0 ? (
        <ul className="space-y-0.5">
          {walkoverGames.map((g) => (
            <li key={g.id} className="font-medium text-rose-300">
              Jogo {g.gameNumber}: {gameResultText(g, match, tagA, tagB)}
            </li>
          ))}
        </ul>
      ) : null}

      {games.length > 0 ? (
        <details className="group">
          <summary className="cursor-pointer select-none text-slate-400 hover:text-slate-200">
            Jogos da série ({games.length})
          </summary>
          <ol className="mt-1.5 space-y-1">
            {games.map((g) => {
              const notNeeded =
                g.status === "CANCELLED" && g.statusReason === "NOT_NEEDED";
              const badge = gameStatusBadge(g);
              const result = gameResultText(g, match, tagA, tagB);
              return (
                <li
                  key={g.id}
                  className={cn(
                    "flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded border border-slate-800/80 px-2 py-1",
                    notNeeded && "opacity-60",
                  )}
                >
                  <span
                    className={cn(
                      "font-semibold text-slate-200",
                      notNeeded && "line-through",
                    )}
                  >
                    Jogo {g.gameNumber}
                  </span>
                  <span
                    className={cn(
                      "text-slate-400",
                      notNeeded && "line-through",
                    )}
                    suppressHydrationWarning
                  >
                    {describeGameSchedule(g)}
                  </span>
                  {result ? (
                    <span
                      className={
                        g.isWalkover ? "text-rose-300" : "text-emerald-300"
                      }
                    >
                      {result}
                    </span>
                  ) : (
                    <span className="text-slate-500">
                      {badge.label.toLowerCase()}
                    </span>
                  )}
                  {g.status === "FINISHED" && g.dotaMatchId ? (
                    <a
                      href={openDotaMatchUrl(g.dotaMatchId)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-sky-300 hover:text-sky-200"
                    >
                      Ver no OpenDota
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
