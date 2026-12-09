"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Bot,
  CalendarClock,
  CheckCircle2,
  Pencil,
} from "lucide-react";
import { fetchMatchGamesAdminAction } from "@/features/match/match-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { TeamDTO } from "@/types/domain";
import type { MatchDTO, MatchGameAdminDTO } from "@/types/realtime";
import {
  ACTIVE_GAME_STATUSES,
  describeGameSchedule,
  describeSeriesLiveState,
  isSeriesManualResult,
} from "./match-game-display";
import {
  MatchGameAdminCardClient,
  type GameFeedback,
} from "./match-game-admin-card-client";
import { MatchScheduleFormClient } from "./match-schedule-form-client";

const ACTIVE_REFRESH_MS = 30_000;

/**
 * Agenda e sala automática de uma série no painel do admin (Spec 09 F1/F2).
 * Os dados públicos de cada jogo chegam pelo SSE (`match.games`); senha da
 * sala, observação, erros e histórico vêm de uma leitura de admin refeita a
 * cada mudança do jogo (e a cada 30s enquanto houver jogo ativo).
 */
export function MatchSeriesAdminPanelClient({
  tournamentId,
  match,
  teamA,
  teamB,
  leadMinutes,
  botOnline,
  clockOffsetMs,
  locked,
}: {
  tournamentId: string;
  match: MatchDTO;
  teamA: TeamDTO;
  teamB: TeamDTO;
  leadMinutes: number;
  botOnline: boolean;
  clockOffsetMs: number;
  locked: boolean;
}) {
  const games = useMemo(() => match.games ?? [], [match.games]);
  const hasGames = games.length > 0;
  const hasActiveGame = games.some((g) => ACTIVE_GAME_STATUSES.has(g.status));
  const seriesBotEnabled = match.botEnabled ?? false;
  const seriesFinished = match.status === "FINISHED";

  const [open, setOpen] = useState(hasActiveGame);
  const [editing, setEditing] = useState(false);
  const [feedback, setFeedback] = useState<GameFeedback | null>(null);
  const [adminGames, setAdminGames] = useState<MatchGameAdminDTO[] | null>(
    null,
  );
  const [reloadKey, setReloadKey] = useState(0);

  // Muda quando qualquer jogo da série muda (evento `match_game_updated`).
  const gamesSignature = useMemo(
    () => games.map((g) => `${g.id}:${g.status}:${g.updatedAt}`).join("|"),
    [games],
  );

  useEffect(() => {
    if (!open || !hasGames) return;
    let cancelled = false;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetchMatchGamesAdminAction({ matchId: match.id });
        if (!cancelled && res.ok) setAdminGames(res.data);
      } catch {
        // Falha transitória: mantém os dados anteriores.
      }
    };
    void load();
    const timer = hasActiveGame
      ? setInterval(() => void load(), ACTIVE_REFRESH_MS)
      : null;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [open, hasGames, hasActiveGame, match.id, gamesSignature, reloadKey]);

  const adminById = useMemo(
    () => new Map((adminGames ?? []).map((g) => [g.id, g])),
    [adminGames],
  );

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const handleSaved = (message: string) => {
    setEditing(false);
    setFeedback({ type: "ok", text: message });
    reload();
  };

  if (isSeriesManualResult(match) && seriesFinished) {
    // D13: série com resultado manual — sem lista de jogos.
    return null;
  }

  const liveState = describeSeriesLiveState(games);
  const nextGame = seriesFinished ? null : (match.nextGame ?? null);
  const canSchedule = !seriesFinished && !locked;

  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="rounded-lg border border-slate-800 bg-[#0b111c]"
    >
      <summary className="flex cursor-pointer select-none flex-wrap items-center gap-2 px-3 py-2 text-xs text-slate-300 hover:text-white">
        <CalendarClock className="h-3.5 w-3.5 text-sky-400" aria-hidden />
        <span className="font-semibold">Agenda e sala automática</span>
        {seriesBotEnabled ? (
          <Badge variant="sky">
            <Bot className="h-3 w-3" />
            Bot ligado
          </Badge>
        ) : null}
        {liveState ? (
          <Badge variant={liveState.variant}>{liveState.label}</Badge>
        ) : nextGame ? (
          <span className="text-[11px] text-slate-400" suppressHydrationWarning>
            Próximo: Jogo {nextGame.gameNumber} —{" "}
            {describeGameSchedule(nextGame)}
          </span>
        ) : !hasGames ? (
          <span className="text-[11px] text-slate-500">Sem agenda</span>
        ) : null}
        {games.some((g) => g.adminAlert) ? (
          <Badge variant="gold">
            <AlertCircle className="h-3 w-3" />
            Atenção
          </Badge>
        ) : null}
      </summary>

      <div className="space-y-3 border-t border-slate-800 p-3">
        {feedback ? (
          <p
            role={feedback.type === "error" ? "alert" : "status"}
            className={
              feedback.type === "error"
                ? "flex items-center gap-2 rounded-md border border-rose-500/50 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
                : "flex items-center gap-2 rounded-md border border-emerald-500/50 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200"
            }
          >
            {feedback.type === "error" ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            {feedback.text}
          </p>
        ) : null}

        {canSchedule && (!hasGames || editing) ? (
          <MatchScheduleFormClient
            key={editing ? "edit" : "new"}
            tournamentId={tournamentId}
            match={match}
            teamA={teamA}
            teamB={teamB}
            leadMinutes={leadMinutes}
            onSaved={handleSaved}
            onCancel={hasGames ? () => setEditing(false) : undefined}
          />
        ) : null}

        {!hasGames && !canSchedule ? (
          <p className="text-xs text-slate-400">
            {seriesFinished
              ? "Série encerrada sem agenda."
              : "Partida bloqueada para edição."}
          </p>
        ) : null}

        {hasGames && !editing ? (
          <>
            {canSchedule ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-400">
                  {seriesBotEnabled
                    ? `O bot cria a sala ${leadMinutes} min antes de cada jogo.`
                    : "Bot de sala desligado: os horários servem só para exibição."}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setFeedback(null);
                    setEditing(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar agenda e bot
                </Button>
              </div>
            ) : null}
            <ol className="space-y-2">
              {games.map((game) => {
                const admin = adminById.get(game.id) ?? null;
                // O SSE pode estar mais novo que a última leitura de admin.
                const merged =
                  admin && admin.updatedAt >= game.updatedAt
                    ? admin
                    : admin
                      ? { ...admin, ...game }
                      : game;
                return (
                  <MatchGameAdminCardClient
                    key={game.id}
                    game={merged}
                    admin={admin}
                    match={match}
                    teamA={teamA}
                    teamB={teamB}
                    seriesBotEnabled={seriesBotEnabled}
                    botOnline={botOnline}
                    clockOffsetMs={clockOffsetMs}
                    disabled={locked}
                    onFeedback={setFeedback}
                    onChanged={reload}
                  />
                );
              })}
            </ol>
          </>
        ) : null}
      </div>
    </details>
  );
}
