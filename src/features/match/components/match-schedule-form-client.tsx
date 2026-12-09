"use client";

import Link from "next/link";
import { useEffect, useId, useState, useTransition } from "react";
import { AlertTriangle, CalendarClock, Save, X } from "lucide-react";
import {
  fetchMatchSteamReadinessAction,
  scheduleMatchAction,
} from "@/features/match/match-actions";
import { BotLobbyReadyBadge } from "@/features/steam/components/steam-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BRASILIA_TIME_SUFFIX, formatSaoPaulo } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import type { MatchGameScheduleMode, TeamDTO } from "@/types/domain";
import type {
  MatchDTO,
  MatchGamePublicDTO,
  MatchSteamReadinessDTO,
  SteamPendingPlayerDTO,
} from "@/types/realtime";
import {
  LOBBY_OPEN_GAME_STATUSES,
  describeGameSchedule,
  friendlyActionError,
  gameStatusBadge,
} from "./match-game-display";

interface ScheduleRow {
  gameNumber: number;
  mode: MatchGameScheduleMode;
  local: string;
}

/** Jogo que ainda pode ter modo/horário alterado (regra de `checkGameReschedulable`). */
export function isGameReschedulable(game: MatchGamePublicDTO): boolean {
  if (LOBBY_OPEN_GAME_STATUSES.has(game.status)) return false;
  if (
    game.status === "IN_PROGRESS" ||
    game.status === "RESULT_PENDING" ||
    game.status === "FINISHED"
  ) {
    return false;
  }
  if (game.status === "CANCELLED" && game.statusReason === "NOT_NEEDED") {
    return false;
  }
  return true;
}

function initialLocal(game: MatchGamePublicDTO | undefined): string {
  if (!game || game.scheduleMode !== "AT_TIME" || game.scheduledAt === null) {
    return "";
  }
  return formatSaoPaulo(game.scheduledAt, "input");
}

function buildInitialRows(
  bestOf: number,
  games: ReadonlyArray<MatchGamePublicDTO>,
): ScheduleRow[] {
  const count = Math.max(1, Math.trunc(bestOf));
  const rows: ScheduleRow[] = [];
  for (let n = 1; n <= count; n++) {
    const game = games.find((g) => g.gameNumber === n);
    rows.push({
      gameNumber: n,
      mode: n === 1 ? "AT_TIME" : (game?.scheduleMode ?? "AFTER_PREVIOUS"),
      local: initialLocal(game),
    });
  }
  return rows;
}

/**
 * Validação no cliente (o servidor valida de novo): jogo 1 com data; jogos em
 * "data específica" com data; datas em ordem crescente pelo número do jogo.
 */
function validateRows(
  rows: ReadonlyArray<ScheduleRow>,
): { gameNumber: number; message: string } | null {
  let last: { gameNumber: number; local: string } | null = null;
  for (const row of rows) {
    if (row.mode !== "AT_TIME") continue;
    if (!row.local) {
      return {
        gameNumber: row.gameNumber,
        message: `Informe a data e o horário do jogo ${row.gameNumber}.`,
      };
    }
    if (last && row.local <= last.local) {
      return {
        gameNumber: row.gameNumber,
        message: `O jogo ${row.gameNumber} precisa ser depois do jogo ${last.gameNumber}.`,
      };
    }
    last = { gameNumber: row.gameNumber, local: row.local };
  }
  return null;
}

function SteamPendingNotice({
  readiness,
  warnings,
  loading,
}: {
  readiness: MatchSteamReadinessDTO | null;
  warnings: SteamPendingPlayerDTO[] | null;
  loading: boolean;
}) {
  const pending = warnings ?? readiness?.pendingPlayers ?? [];
  if (loading && !readiness) {
    return (
      <p className="text-xs text-slate-400">
        Conferindo a Steam dos jogadores...
      </p>
    );
  }
  if (pending.length === 0) {
    return readiness ? (
      <p className="text-xs text-emerald-300">
        Todos os jogadores dos dois times estão prontos para o bot.
      </p>
    ) : null;
  }

  const teams = readiness?.teams ?? [];
  const byTeam = new Map<string, SteamPendingPlayerDTO[]>();
  for (const p of pending) {
    const list = byTeam.get(p.teamId) ?? [];
    list.push(p);
    byTeam.set(p.teamId, list);
  }

  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-950/30 p-3 text-xs text-amber-100"
    >
      <p className="flex items-start gap-2 font-semibold">
        <AlertTriangle
          className="mt-px h-4 w-4 shrink-0 text-amber-400"
          aria-hidden="true"
        />
        O bot não criará a sala enquanto todos não estiverem &quot;Prontos para
        Lobby Bot&quot;.
      </p>
      <ul className="space-y-1.5">
        {Array.from(byTeam.entries()).map(([teamId, players]) => {
          const team = teams.find((t) => t.teamId === teamId);
          return (
            <li key={teamId} className="space-y-1">
              <p className="font-medium text-amber-200">
                {team ? `[${team.teamTag}] ${team.teamName}` : "Time"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {players.map((p) => (
                  <span
                    key={p.playerId}
                    className="inline-flex items-center gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5"
                  >
                    {p.nickname}
                    <BotLobbyReadyBadge ready={false} compact />
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <Link
        href="/admin/players"
        className="inline-flex font-semibold text-sky-300 underline-offset-2 hover:underline"
      >
        Cadastrar a Steam em Gerenciar Jogadores
      </Link>
    </div>
  );
}

/**
 * Formulário de agendamento da série jogo a jogo (Spec 09 §10.1 / F1).
 * Jogo 1: data/hora obrigatória. Jogos 2..N: "logo após o jogo anterior"
 * (padrão) ou "data/horário específico".
 */
export function MatchScheduleFormClient({
  tournamentId,
  match,
  teamA,
  teamB,
  leadMinutes,
  onSaved,
  onCancel,
}: {
  tournamentId: string;
  match: MatchDTO;
  teamA: TeamDTO;
  teamB: TeamDTO;
  leadMinutes: number;
  onSaved: (message: string) => void;
  onCancel?: () => void;
}) {
  const formId = useId();
  const games = match.games ?? [];
  const isFirstSchedule = games.length === 0;
  const [botEnabled, setBotEnabled] = useState(match.botEnabled ?? false);
  const [rows, setRows] = useState<ScheduleRow[]>(() =>
    buildInitialRows(match.bestOf, games),
  );
  const [error, setError] = useState<{
    gameNumber: number | null;
    message: string;
  } | null>(null);
  const [readiness, setReadiness] = useState<MatchSteamReadinessDTO | null>(
    null,
  );
  const [readinessLoading, setReadinessLoading] = useState(false);
  const [savedWarnings, setSavedWarnings] = useState<
    SteamPendingPlayerDTO[] | null
  >(null);
  const [isPending, startTransition] = useTransition();
  const [minLocal] = useState(() => formatSaoPaulo(Date.now(), "input"));

  useEffect(() => {
    if (!botEnabled) return;
    let cancelled = false;
    const load = async () => {
      setReadinessLoading(true);
      try {
        const res = await fetchMatchSteamReadinessAction({
          matchId: match.id,
        });
        if (!cancelled && res.ok) setReadiness(res.data);
      } finally {
        if (!cancelled) setReadinessLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [botEnabled, match.id]);

  const patchRow = (gameNumber: number, patch: Partial<ScheduleRow>) => {
    setError(null);
    setRows((prev) =>
      prev.map((r) => (r.gameNumber === gameNumber ? { ...r, ...patch } : r)),
    );
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSavedWarnings(null);

    const invalid = validateRows(rows);
    if (invalid) {
      setError(invalid);
      return;
    }

    const payloadGames = rows
      .filter((row) => {
        if (isFirstSchedule) return true;
        const existing = games.find((g) => g.gameNumber === row.gameNumber);
        if (!existing || !isGameReschedulable(existing)) return false;
        if (existing.scheduleMode !== row.mode) return true;
        return row.mode === "AT_TIME" && initialLocal(existing) !== row.local;
      })
      .map((row) => ({
        gameNumber: row.gameNumber,
        mode: row.mode,
        scheduledAtLocal: row.mode === "AT_TIME" ? row.local : null,
      }));

    const botChanged = botEnabled !== (match.botEnabled ?? false);
    if (!isFirstSchedule && payloadGames.length === 0 && !botChanged) {
      setError({ gameNumber: null, message: "Nada mudou na agenda." });
      return;
    }
    // O servidor exige ao menos um jogo no envio; o jogo 1 sem mudança é neutro.
    if (payloadGames.length === 0) {
      const first = games.find((g) => g.gameNumber === 1);
      payloadGames.push({
        gameNumber: 1,
        mode: "AT_TIME",
        scheduledAtLocal: initialLocal(first) || null,
      });
    }

    startTransition(async () => {
      const res = await scheduleMatchAction({
        tournamentId,
        matchId: match.id,
        botEnabled,
        games: payloadGames,
      });
      if (!res.ok) {
        const gameMatch = /jogo (\d)/i.exec(res.error);
        setError({
          gameNumber: gameMatch ? Number(gameMatch[1]) : null,
          message: friendlyActionError(res),
        });
        return;
      }
      if (botEnabled && res.steamWarnings.length > 0) {
        setSavedWarnings(res.steamWarnings);
        return;
      }
      onSaved(
        isFirstSchedule ? "Partida agendada." : "Agenda da partida atualizada.",
      );
    });
  };

  const errorId = `${formId}-error`;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-3 rounded-lg border border-slate-700 bg-[#090e18] p-3"
      aria-describedby={error ? errorId : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-200">
          <CalendarClock className="h-3.5 w-3.5 text-sky-400" aria-hidden />
          {isFirstSchedule ? "Agendar partida" : "Editar agenda"}
        </p>
        <span className="text-[11px] text-slate-400">
          Horários em {BRASILIA_TIME_SUFFIX.replace(/[()]/g, "")}
        </span>
      </div>

      <label className="flex items-start gap-2 rounded-md border border-slate-800 bg-[#0e1522] px-3 py-2 text-xs text-slate-200 cursor-pointer">
        <input
          type="checkbox"
          checked={botEnabled}
          onChange={(e) => {
            setBotEnabled(e.target.checked);
            setSavedWarnings(null);
            setError(null);
          }}
          className="mt-0.5 h-4 w-4 accent-amber-500"
        />
        <span className="space-y-0.5">
          <span className="block font-semibold">Usar bot de sala</span>
          <span className="block text-[11px] text-slate-400">
            O bot cria a sala no Dota 2 {leadMinutes} min antes de cada jogo e
            convida os 10 jogadores de [{teamA.tag}] e [{teamB.tag}].
          </span>
        </span>
      </label>

      {botEnabled ? (
        <SteamPendingNotice
          readiness={readiness}
          warnings={savedWarnings}
          loading={readinessLoading}
        />
      ) : null}

      <ol className="space-y-2">
        {rows.map((row) => {
          const existing = games.find((g) => g.gameNumber === row.gameNumber);
          const locked = existing ? !isGameReschedulable(existing) : false;
          const inputId = `${formId}-game-${row.gameNumber}`;
          const hasError = error?.gameNumber === row.gameNumber;

          if (locked && existing) {
            const badge = gameStatusBadge(existing);
            return (
              <li
                key={row.gameNumber}
                className="flex flex-wrap items-center gap-2 rounded-md border border-slate-800 px-3 py-2 text-xs text-slate-400"
              >
                <span className="font-semibold text-slate-200">
                  Jogo {row.gameNumber}
                </span>
                <span suppressHydrationWarning>
                  {describeGameSchedule(existing)}
                </span>
                <Badge variant={badge.variant}>{badge.label}</Badge>
              </li>
            );
          }

          return (
            <li
              key={row.gameNumber}
              className={cn(
                "space-y-2 rounded-md border px-3 py-2",
                hasError ? "border-rose-500/60" : "border-slate-800",
              )}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold text-slate-200">
                  Jogo {row.gameNumber}
                </span>
                {row.gameNumber > 1 ? (
                  <div
                    role="radiogroup"
                    aria-label={`Horário do jogo ${row.gameNumber}`}
                    className="flex flex-wrap gap-3 text-xs text-slate-300"
                  >
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name={`${inputId}-mode`}
                        checked={row.mode === "AFTER_PREVIOUS"}
                        onChange={() =>
                          patchRow(row.gameNumber, { mode: "AFTER_PREVIOUS" })
                        }
                        className="accent-amber-500"
                      />
                      Logo após o jogo anterior
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name={`${inputId}-mode`}
                        checked={row.mode === "AT_TIME"}
                        onChange={() =>
                          patchRow(row.gameNumber, { mode: "AT_TIME" })
                        }
                        className="accent-amber-500"
                      />
                      Data/horário específico
                    </label>
                  </div>
                ) : null}
              </div>

              {row.mode === "AT_TIME" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor={inputId}
                    className="text-[11px] text-slate-400"
                  >
                    Data e hora {BRASILIA_TIME_SUFFIX}
                    {row.gameNumber === 1 ? " — obrigatório" : ""}
                  </label>
                  <input
                    id={inputId}
                    type="datetime-local"
                    required
                    min={minLocal}
                    value={row.local}
                    aria-invalid={hasError || undefined}
                    aria-describedby={hasError ? errorId : undefined}
                    onChange={(e) =>
                      patchRow(row.gameNumber, { local: e.target.value })
                    }
                    className="h-8 rounded border border-slate-700 bg-[#0e1522] px-2 font-mono text-xs text-white [color-scheme:dark]"
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>

      {error ? (
        <p
          id={errorId}
          role="alert"
          className="rounded-md border border-rose-500/50 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
        >
          {error.message}
        </p>
      ) : null}

      {savedWarnings ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200">
          <span>
            Agenda salva. Cadastre a Steam dos jogadores pendentes antes do
            horário.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onSaved("Partida agendada com Steam pendente.")}
          >
            Fechar
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" variant="gold" loading={isPending}>
            <Save className="h-3.5 w-3.5" />
            Salvar agenda
          </Button>
          {onCancel ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={isPending}
              onClick={onCancel}
            >
              <X className="h-3.5 w-3.5" />
              Cancelar
            </Button>
          ) : null}
        </div>
      )}
    </form>
  );
}
