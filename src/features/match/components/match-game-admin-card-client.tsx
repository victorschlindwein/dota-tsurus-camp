"use client";

import { useId, useState, useTransition } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Circle,
  DoorOpen,
  ExternalLink,
  Hash,
  KeyRound,
  Play,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Trophy,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import {
  createLobbyNowAction,
  recordGameResultAction,
  revertGameWalkoverAction,
  scheduleMatchGameAction,
  sendBotCommandAction,
  setGameDotaMatchIdAction,
} from "@/features/match/match-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { BRASILIA_TIME_SUFFIX, formatSaoPaulo } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import type { MatchGameScheduleMode, TeamDTO } from "@/types/domain";
import type {
  MatchDTO,
  MatchGameAdminDTO,
  MatchGamePublicDTO,
} from "@/types/realtime";
import { useServerNow } from "@/features/match/hooks/use-server-now";
import {
  ADMIN_ALERT_LABEL,
  LOBBY_MEMBER_STATE_LABEL,
  LOBBY_OPEN_GAME_STATUSES,
  LOBBY_SIDE_LABEL,
  describeGameSchedule,
  describeStatusReason,
  dotabuffMatchUrl,
  formatDuration,
  formatRemaining,
  friendlyActionError,
  gameStatusBadge,
  lobbySideForTeam,
  needsCascadeConfirmation,
  openDotaMatchUrl,
  woBlockedReasonLabel,
} from "./match-game-display";
import { isGameReschedulable } from "./match-schedule-form-client";

export type GameFeedback = { type: "ok" | "error"; text: string };

type CascadeRetry =
  | {
      kind: "RESULT";
      message: string;
      impactedBracketSlots: string[];
      payload: {
        gameId: string;
        winnerTeamId: string;
        isWalkover: boolean;
        killsTeamA: number;
        killsTeamB: number;
        durationSeconds: number | null;
      };
    }
  | {
      kind: "REVERT_WO";
      message: string;
      impactedBracketSlots: string[];
      payload: { gameId: string; mode: "REPLAY" | "VOID" };
    };

type ResultPayload = Extract<CascadeRetry, { kind: "RESULT" }>["payload"];

const WO_CLOCK_STATUSES = new Set([
  "CREATING_LOBBY",
  "WAITING_PLAYERS",
  "WAITING_PDG",
  "COUNTDOWN",
]);

function isTeamComplete(
  game: MatchGamePublicDTO,
  team: TeamDTO,
  rosterSize: number,
): boolean {
  const members = game.lobbyMembers ?? [];
  const ok = members.filter((m) => m.teamId === team.id && m.state === "OK");
  return ok.length >= Math.max(1, rosterSize);
}

function MemberChecklist({
  game,
  team,
  isTeamA,
  pdg,
}: {
  game: MatchGamePublicDTO;
  team: TeamDTO;
  isTeamA: boolean;
  pdg: boolean;
}) {
  const members = game.lobbyMembers ?? [];
  const side = lobbySideForTeam(game, isTeamA);
  const roster = team.roster;

  return (
    <div className="space-y-1.5 rounded-md border border-slate-800 bg-[#0e1522] p-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <span className="font-semibold text-white">
          [{team.tag}] • lado {LOBBY_SIDE_LABEL[side]}
        </span>
        <Badge variant={pdg ? "radiant" : "muted"}>
          {pdg ? "!pdg dado" : "aguardando !pdg"}
        </Badge>
      </div>
      <ul className="space-y-0.5 text-[11px]">
        {roster.map((player) => {
          const member = members.find((m) => m.playerId === player.id);
          const state = member?.state ?? null;
          const ok = state === "OK";
          const bad = state === "WRONG_SIDE" || state === "LEFT";
          return (
            <li
              key={player.id}
              className="flex items-center justify-between gap-2"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {ok ? (
                  <CheckCircle2
                    className="h-3 w-3 shrink-0 text-emerald-400"
                    aria-hidden="true"
                  />
                ) : bad ? (
                  <XCircle
                    className="h-3 w-3 shrink-0 text-rose-400"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className="h-3 w-3 shrink-0 text-slate-500"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate text-slate-200">
                  {player.nickname}
                  {player.isCaptain ? " (C)" : ""}
                </span>
              </span>
              <span
                className={cn(
                  "shrink-0",
                  ok
                    ? "text-emerald-300"
                    : bad
                      ? "text-rose-300"
                      : "text-slate-400",
                )}
              >
                {state ? LOBBY_MEMBER_STATE_LABEL[state] : "—"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Painel ao vivo de um jogo da série (Spec 09 §10.1 / F2): estado, checklist
 * dos 10 jogadores, PDGs, cronômetro do W.O. (a partir do prazo gravado pelo
 * servidor), alertas e ações do admin.
 */
export function MatchGameAdminCardClient({
  game,
  admin,
  match,
  teamA,
  teamB,
  seriesBotEnabled,
  botOnline,
  clockOffsetMs,
  disabled,
  onFeedback,
  onChanged,
}: {
  game: MatchGamePublicDTO;
  admin: MatchGameAdminDTO | null;
  match: MatchDTO;
  teamA: TeamDTO;
  teamB: TeamDTO;
  seriesBotEnabled: boolean;
  botOnline: boolean;
  clockOffsetMs: number;
  disabled: boolean;
  onFeedback: (feedback: GameFeedback) => void;
  onChanged: () => void;
}) {
  const formId = useId();
  const [isPending, startTransition] = useTransition();
  const [panel, setPanel] = useState<
    "none" | "reschedule" | "result" | "matchId"
  >("none");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [forceStep, setForceStep] = useState<0 | 1 | 2>(0);
  const [revertMode, setRevertMode] = useState<"REPLAY" | "VOID" | null>(null);
  const [cascade, setCascade] = useState<CascadeRetry | null>(null);

  // Formulário "Reagendar"
  const [rsMode, setRsMode] = useState<MatchGameScheduleMode>(
    game.scheduleMode,
  );
  const [rsLocal, setRsLocal] = useState(
    game.scheduleMode === "AT_TIME" && game.scheduledAt !== null
      ? formatSaoPaulo(game.scheduledAt, "input")
      : "",
  );
  // Formulário de resultado
  const [winner, setWinner] = useState<string>("");
  const [isWalkover, setIsWalkover] = useState(false);
  const [killsA, setKillsA] = useState("0");
  const [killsB, setKillsB] = useState("0");
  const [durationMin, setDurationMin] = useState("");
  // Match id
  const [matchIdInput, setMatchIdInput] = useState(game.dotaMatchId ?? "");

  const status = game.status;
  const lobbyOpen = LOBBY_OPEN_GAME_STATUSES.has(status);
  const seriesFinished = match.status === "FINISHED";
  const notNeeded =
    status === "CANCELLED" && game.statusReason === "NOT_NEEDED";

  const woClockActive =
    game.walkoverDeadlineAt !== null && WO_CLOCK_STATUSES.has(status);
  const countdownActive =
    status === "COUNTDOWN" && game.countdownEndsAt !== null;
  const now = useServerNow(clockOffsetMs, woClockActive || countdownActive);

  const busy = disabled || isPending;
  const badge = gameStatusBadge(game);
  const reasonText = describeStatusReason(game.statusReason);
  const reschedulable = isGameReschedulable(game) && !seriesFinished;

  const canCreateNow =
    seriesBotEnabled && status === "SCHEDULED" && !seriesFinished;
  const canRecreate =
    seriesBotEnabled &&
    !seriesFinished &&
    (status === "ERROR" || (status === "CANCELLED" && !notNeeded));
  // O bot só assume o jogo com todos os anteriores finalizados (§4, §7).
  const previousGamePending = (match.games ?? []).some(
    (g) => g.gameNumber < game.gameNumber && g.status !== "FINISHED",
  );
  const lobbyBlockedReason = previousGamePending
    ? "A sala só pode ser criada depois que o jogo anterior terminar"
    : !botOnline
      ? "O bot está offline"
      : undefined;
  const canCancelLobby = lobbyOpen || status === "IN_PROGRESS";
  const canLobbyCommands =
    status === "WAITING_PLAYERS" || status === "WAITING_PDG";
  const canSetMatchId =
    status === "IN_PROGRESS" ||
    status === "RESULT_PENDING" ||
    status === "ERROR" ||
    (status === "CANCELLED" && !notNeeded);
  const canRefetchResult =
    game.dotaMatchId !== null &&
    (status === "RESULT_PENDING" || status === "ERROR");
  const canRecordResult = !notNeeded;
  const canRevertWalkover = status === "FINISHED" && game.isWalkover;

  const teamAComplete = isTeamComplete(game, teamA, teamA.roster.length);
  const teamBComplete = isTeamComplete(game, teamB, teamB.roster.length);
  const woRemaining =
    game.walkoverDeadlineAt !== null ? game.walkoverDeadlineAt - now : null;
  const woBlocked =
    (admin !== null && !admin.observationContinuous) ||
    (game.statusReason?.startsWith("WO_BLOCKED") ?? false);
  const woBlockedReason = woBlockedReasonLabel(
    admin?.observationBrokenReason ?? game.statusReason,
  );

  const runResult = (
    res: { ok: true } | { ok: false; code: string; error: string },
    success: string,
  ): boolean => {
    if (!res.ok) {
      onFeedback({ type: "error", text: friendlyActionError(res) });
      return false;
    }
    onFeedback({ type: "ok", text: success });
    onChanged();
    return true;
  };

  const handleCreateNow = () => {
    startTransition(async () => {
      const res = await createLobbyNowAction({ gameId: game.id });
      runResult(
        res,
        canRecreate
          ? `Jogo ${game.gameNumber}: pedido para recriar a sala enviado ao bot.`
          : `Jogo ${game.gameNumber}: pedido para criar a sala enviado ao bot.`,
      );
    });
  };

  const handleCommand = (command: "CANCEL" | "FORCE_START" | "REINVITE") => {
    startTransition(async () => {
      const res = await sendBotCommandAction({ gameId: game.id, command });
      const messages = {
        CANCEL: `Jogo ${game.gameNumber}: sala cancelada.`,
        FORCE_START: `Jogo ${game.gameNumber}: pedido para iniciar a partida enviado ao bot.`,
        REINVITE: `Jogo ${game.gameNumber}: convites reenviados.`,
      } as const;
      runResult(res, messages[command]);
      setConfirmCancel(false);
      setForceStep(0);
    });
  };

  const handleReschedule = (event: React.FormEvent) => {
    event.preventDefault();
    const mode = game.gameNumber === 1 ? "AT_TIME" : rsMode;
    if (mode === "AT_TIME" && !rsLocal) {
      onFeedback({
        type: "error",
        text: `Informe a data e o horário do jogo ${game.gameNumber}.`,
      });
      return;
    }
    startTransition(async () => {
      const res = await scheduleMatchGameAction({
        gameId: game.id,
        mode,
        scheduledAtLocal: mode === "AT_TIME" ? rsLocal : null,
      });
      if (runResult(res, `Jogo ${game.gameNumber} reagendado.`)) {
        setPanel("none");
      }
    });
  };

  const handleSetMatchId = (event: React.FormEvent | null, id?: string) => {
    event?.preventDefault();
    const value = (id ?? matchIdInput).trim();
    if (!/^[1-9]\d{0,19}$/.test(value)) {
      onFeedback({
        type: "error",
        text: "O número da partida deve ter apenas dígitos.",
      });
      return;
    }
    startTransition(async () => {
      const res = await setGameDotaMatchIdAction({
        gameId: game.id,
        dotaMatchId: value,
      });
      if (
        runResult(
          res,
          `Jogo ${game.gameNumber}: buscando o resultado da partida ${value}.`,
        )
      ) {
        setPanel("none");
      }
    });
  };

  const submitResult = (payload: ResultPayload, confirmCascade: boolean) => {
    startTransition(async () => {
      const res = await recordGameResultAction({
        ...payload,
        confirmCascade,
      });
      if (!res.ok && needsCascadeConfirmation(res) && !confirmCascade) {
        setCascade({
          kind: "RESULT",
          message: friendlyActionError(res),
          impactedBracketSlots: res.impactedBracketSlots ?? [],
          payload,
        });
        return;
      }
      setCascade(null);
      if (runResult(res, `Resultado do jogo ${game.gameNumber} salvo.`)) {
        setPanel("none");
      }
    });
  };

  const handleRecordResult = (event: React.FormEvent) => {
    event.preventDefault();
    if (winner !== teamA.id && winner !== teamB.id) {
      onFeedback({ type: "error", text: "Escolha o time vencedor." });
      return;
    }
    const kA = isWalkover ? 0 : Number(killsA);
    const kB = isWalkover ? 0 : Number(killsB);
    if (![kA, kB].every((k) => Number.isInteger(k) && k >= 0 && k <= 500)) {
      onFeedback({
        type: "error",
        text: "As kills devem ser números inteiros entre 0 e 500.",
      });
      return;
    }
    let durationSeconds: number | null = null;
    if (!isWalkover && durationMin.trim() !== "") {
      const minutes = Number(durationMin.replace(",", "."));
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 360) {
        onFeedback({
          type: "error",
          text: "Duração inválida (em minutos, até 360).",
        });
        return;
      }
      durationSeconds = Math.round(minutes * 60);
    }
    submitResult(
      {
        gameId: game.id,
        winnerTeamId: winner,
        isWalkover,
        killsTeamA: kA,
        killsTeamB: kB,
        durationSeconds,
      },
      false,
    );
  };

  const submitRevert = (mode: "REPLAY" | "VOID", confirmCascade: boolean) => {
    startTransition(async () => {
      const res = await revertGameWalkoverAction({
        gameId: game.id,
        mode,
        confirmCascade,
      });
      setRevertMode(null);
      if (!res.ok && needsCascadeConfirmation(res) && !confirmCascade) {
        setCascade({
          kind: "REVERT_WO",
          message: friendlyActionError(res),
          impactedBracketSlots: res.impactedBracketSlots ?? [],
          payload: { gameId: game.id, mode },
        });
        return;
      }
      setCascade(null);
      runResult(
        res,
        mode === "REPLAY"
          ? `W.O. do jogo ${game.gameNumber} desfeito: a sala será criada de novo.`
          : `W.O. do jogo ${game.gameNumber} desfeito: jogo anulado.`,
      );
    });
  };

  const confirmCascadeRetry = () => {
    if (!cascade) return;
    if (cascade.kind === "RESULT") submitResult(cascade.payload, true);
    else submitRevert(cascade.payload.mode, true);
  };

  const winnerTag =
    game.winnerTeamId === teamA.id
      ? teamA.tag
      : game.winnerTeamId === teamB.id
        ? teamB.tag
        : null;

  return (
    <li
      className={cn(
        "space-y-2.5 rounded-lg border bg-[#090e18] p-3",
        status === "IN_PROGRESS" || lobbyOpen
          ? "border-emerald-500/50"
          : status === "ERROR" || game.adminAlert
            ? "border-amber-500/50"
            : "border-slate-800",
        notNeeded && "opacity-60",
      )}
    >
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "text-sm font-bold text-white",
                notNeeded && "line-through",
              )}
            >
              Jogo {game.gameNumber}
            </span>
            <Badge variant={badge.variant}>{badge.label}</Badge>
            {game.resultSource === "ADMIN_MANUAL" ? (
              <Badge variant="muted">lançado pelo admin</Badge>
            ) : null}
          </div>
          <p
            className={cn(
              "flex items-center gap-1 text-[11px] text-slate-400",
              notNeeded && "line-through",
            )}
          >
            <CalendarClock className="h-3 w-3" aria-hidden="true" />
            <span suppressHydrationWarning>{describeGameSchedule(game)}</span>
          </p>
        </div>
        {reschedulable && panel !== "reschedule" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setPanel("reschedule")}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Reagendar
          </Button>
        ) : null}
      </div>

      {reasonText ? (
        <p className="text-[11px] text-slate-300">{reasonText}</p>
      ) : null}

      {game.adminAlert ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-950/30 px-2.5 py-2 text-[11px] text-amber-100"
        >
          <AlertTriangle
            className="mt-px h-3.5 w-3.5 shrink-0 text-amber-400"
            aria-hidden="true"
          />
          {ADMIN_ALERT_LABEL[game.adminAlert]}
        </p>
      ) : null}

      {/* Resultado */}
      {status === "FINISHED" && winnerTag ? (
        <p className="flex flex-wrap items-center gap-2 text-xs">
          <Trophy className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          {game.isWalkover ? (
            <span className="font-semibold text-rose-300">
              W.O. para [{winnerTag}]
            </span>
          ) : (
            <span className="font-semibold text-emerald-300">
              Vitória [{winnerTag}]
              {game.killsTeamA !== null && game.killsTeamB !== null
                ? ` • kills ${game.killsTeamA} x ${game.killsTeamB}`
                : ""}
              {game.durationSeconds !== null
                ? ` • ${formatDuration(game.durationSeconds)}`
                : ""}
            </span>
          )}
        </p>
      ) : null}

      {/* Sala: nome e senha */}
      {admin &&
      (admin.lobbyName || admin.lobbyPassword) &&
      (lobbyOpen || status === "IN_PROGRESS") ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-slate-800 bg-[#0e1522] px-2.5 py-1.5 text-[11px]">
          <span className="flex items-center gap-1 text-slate-400">
            <DoorOpen className="h-3 w-3" aria-hidden="true" />
            Sala:{" "}
            <span className="font-mono text-white">
              {admin.lobbyName ?? "—"}
            </span>
          </span>
          <span className="flex items-center gap-1 text-slate-400">
            <KeyRound className="h-3 w-3" aria-hidden="true" />
            Senha:{" "}
            <span className="font-mono text-amber-200">
              {admin.lobbyPassword ?? "sem senha"}
            </span>
          </span>
        </div>
      ) : null}

      {/* Cronômetros */}
      {woClockActive && woRemaining !== null ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono tabular-nums",
              woRemaining > 0
                ? woRemaining < 2 * 60_000
                  ? "border-rose-500/60 bg-rose-950/40 text-rose-200"
                  : "border-amber-500/50 bg-amber-950/30 text-amber-200"
                : "border-slate-700 text-slate-300",
            )}
          >
            <Timer className="h-3 w-3" aria-hidden="true" />
            {woRemaining > 0
              ? `Prazo do W.O.: ${formatRemaining(woRemaining)}`
              : "Prazo do W.O. encerrado"}
          </span>
          {status === "WAITING_PLAYERS" && woRemaining > 0 ? (
            <span className="text-slate-300">
              Incompleto:{" "}
              {[
                !teamAComplete ? `[${teamA.tag}]` : null,
                !teamBComplete ? `[${teamB.tag}]` : null,
              ]
                .filter(Boolean)
                .map((tag) => (
                  <strong key={tag} className="mr-1 text-rose-300">
                    {tag}
                  </strong>
                ))}
            </span>
          ) : null}
          {admin ? (
            woBlocked ? (
              <Badge variant="dire">
                <ShieldAlert className="h-3 w-3" />
                W.O. automático: bloqueado ({woBlockedReason})
              </Badge>
            ) : (
              <Badge variant="radiant">
                <ShieldCheck className="h-3 w-3" />
                W.O. automático: ativo
              </Badge>
            )
          ) : null}
        </div>
      ) : null}

      {countdownActive && game.countdownEndsAt !== null ? (
        <p className="inline-flex items-center gap-1 rounded-md border border-emerald-500/50 bg-emerald-950/30 px-2 py-1 font-mono text-[11px] text-emerald-200 tabular-nums">
          <Timer className="h-3 w-3" aria-hidden="true" />
          Partida começa em {formatRemaining(game.countdownEndsAt - now)}
        </p>
      ) : null}

      {/* Checklist dos 10 */}
      {lobbyOpen && (status !== "CREATING_LOBBY" || game.lobbyMembers) ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <MemberChecklist
            game={game}
            team={teamA}
            isTeamA
            pdg={game.pdgTeamA}
          />
          <MemberChecklist
            game={game}
            team={teamB}
            isTeamA={false}
            pdg={game.pdgTeamB}
          />
        </div>
      ) : null}

      {/* Match id */}
      {game.dotaMatchId ? (
        <p className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
          <Hash className="h-3 w-3" aria-hidden="true" />
          Partida no Dota:{" "}
          <span className="font-mono text-slate-200">{game.dotaMatchId}</span>
          <a
            href={openDotaMatchUrl(game.dotaMatchId)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-sky-300 hover:text-sky-200"
          >
            OpenDota <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
          <a
            href={dotabuffMatchUrl(game.dotaMatchId)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-sky-300 hover:text-sky-200"
          >
            Dotabuff <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </p>
      ) : null}

      {/* Ações */}
      <div className="flex flex-wrap items-center gap-1.5">
        {canCreateNow ? (
          <Button
            size="sm"
            variant="primary"
            disabled={busy || lobbyBlockedReason !== undefined}
            title={lobbyBlockedReason}
            onClick={handleCreateNow}
          >
            <DoorOpen className="h-3.5 w-3.5" />
            Criar sala agora
          </Button>
        ) : null}
        {canRecreate ? (
          <Button
            size="sm"
            variant="primary"
            disabled={busy || lobbyBlockedReason !== undefined}
            title={lobbyBlockedReason}
            onClick={handleCreateNow}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Recriar sala
          </Button>
        ) : null}
        {(canCreateNow || canRecreate) && previousGamePending ? (
          <span className="text-[11px] text-slate-400">
            A sala só pode ser criada depois que o jogo anterior terminar.
          </span>
        ) : null}
        {canLobbyCommands ? (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => handleCommand("REINVITE")}
            >
              <Send className="h-3.5 w-3.5" />
              Reenviar convites
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setForceStep(1)}
            >
              <Play className="h-3.5 w-3.5" />
              Forçar início
            </Button>
          </>
        ) : null}
        {canCancelLobby ? (
          <Button
            size="sm"
            variant="danger"
            disabled={busy}
            onClick={() => setConfirmCancel(true)}
          >
            <X className="h-3.5 w-3.5" />
            Cancelar sala
          </Button>
        ) : null}
        {canSetMatchId && panel !== "matchId" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setPanel("matchId")}
          >
            <Hash className="h-3.5 w-3.5" />
            Informar match id
          </Button>
        ) : null}
        {canRefetchResult ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => handleSetMatchId(null, game.dotaMatchId ?? "")}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Buscar resultado de novo
          </Button>
        ) : null}
        {canRecordResult && panel !== "result" ? (
          <Button
            size="sm"
            variant="gold"
            disabled={busy}
            onClick={() => {
              setWinner(game.winnerTeamId ?? "");
              setIsWalkover(false);
              setKillsA(String(game.killsTeamA ?? 0));
              setKillsB(String(game.killsTeamB ?? 0));
              setDurationMin(
                game.durationSeconds !== null
                  ? String(Math.round(game.durationSeconds / 60))
                  : "",
              );
              setPanel("result");
            }}
          >
            <Trophy className="h-3.5 w-3.5" />
            {status === "FINISHED"
              ? "Corrigir resultado"
              : "Lançar resultado ou W.O."}
          </Button>
        ) : null}
        {canRevertWalkover ? (
          <Button
            size="sm"
            variant="danger"
            disabled={busy}
            onClick={() => setRevertMode("REPLAY")}
          >
            <Undo2 className="h-3.5 w-3.5" />
            Desfazer W.O.
          </Button>
        ) : null}
      </div>

      {/* Reagendar */}
      {panel === "reschedule" ? (
        <form
          onSubmit={handleReschedule}
          noValidate
          className="space-y-2 rounded-md border border-slate-700 bg-[#0e1522] p-2.5"
        >
          {game.gameNumber > 1 ? (
            <div
              role="radiogroup"
              aria-label={`Horário do jogo ${game.gameNumber}`}
              className="flex flex-wrap gap-3 text-xs text-slate-300"
            >
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name={`${formId}-rs-mode`}
                  checked={rsMode === "AFTER_PREVIOUS"}
                  onChange={() => setRsMode("AFTER_PREVIOUS")}
                  className="accent-amber-500"
                />
                Logo após o jogo anterior
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name={`${formId}-rs-mode`}
                  checked={rsMode === "AT_TIME"}
                  onChange={() => setRsMode("AT_TIME")}
                  className="accent-amber-500"
                />
                Data/horário específico
              </label>
            </div>
          ) : null}
          {game.gameNumber === 1 || rsMode === "AT_TIME" ? (
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor={`${formId}-rs-local`}
                className="text-[11px] text-slate-400"
              >
                Data e hora {BRASILIA_TIME_SUFFIX}
              </label>
              <input
                id={`${formId}-rs-local`}
                type="datetime-local"
                required
                value={rsLocal}
                onChange={(e) => setRsLocal(e.target.value)}
                className="h-8 rounded border border-slate-700 bg-[#090d16] px-2 font-mono text-xs text-white [color-scheme:dark]"
              />
            </div>
          ) : null}
          <div className="flex gap-1.5">
            <Button type="submit" size="sm" variant="gold" loading={isPending}>
              <Save className="h-3.5 w-3.5" />
              Salvar horário
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={isPending}
              onClick={() => setPanel("none")}
            >
              Cancelar
            </Button>
          </div>
        </form>
      ) : null}

      {/* Informar match id */}
      {panel === "matchId" ? (
        <form
          onSubmit={(e) => handleSetMatchId(e)}
          noValidate
          className="flex flex-wrap items-end gap-2 rounded-md border border-slate-700 bg-[#0e1522] p-2.5"
        >
          <label className="space-y-1 text-[11px] text-slate-400">
            <span className="block">Número da partida no Dota (match id)</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={matchIdInput}
              onChange={(e) => setMatchIdInput(e.target.value)}
              className="h-8 w-48 rounded border border-slate-700 bg-[#090d16] px-2 font-mono text-xs text-white"
            />
          </label>
          <Button type="submit" size="sm" variant="gold" loading={isPending}>
            Buscar resultado
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={isPending}
            onClick={() => setPanel("none")}
          >
            Cancelar
          </Button>
        </form>
      ) : null}

      {/* Lançar resultado do jogo */}
      {panel === "result" ? (
        <form
          onSubmit={handleRecordResult}
          noValidate
          className="space-y-2 rounded-md border border-slate-700 bg-[#0e1522] p-2.5"
        >
          <fieldset className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <legend className="mb-1 text-[11px] text-slate-400">
              Vencedor do jogo {game.gameNumber}
            </legend>
            {[teamA, teamB].map((team) => (
              <label
                key={team.id}
                className="inline-flex items-center gap-1.5 cursor-pointer"
              >
                <input
                  type="radio"
                  name={`${formId}-winner`}
                  checked={winner === team.id}
                  onChange={() => setWinner(team.id)}
                  className="accent-amber-500"
                />
                [{team.tag}] {team.name}
              </label>
            ))}
          </fieldset>
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isWalkover}
              onChange={(e) => setIsWalkover(e.target.checked)}
              className="h-4 w-4 accent-amber-500"
            />
            Vitória por W.O. neste jogo (kills zeradas)
          </label>
          {!isWalkover ? (
            <div className="flex flex-wrap gap-2">
              <label className="text-[11px] text-slate-400">
                Kills [{teamA.tag}]
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={killsA}
                  onChange={(e) => setKillsA(e.target.value)}
                  className="mt-0.5 block h-8 w-20 rounded border border-slate-700 bg-[#090d16] px-2 font-mono text-xs text-white tabular-nums"
                />
              </label>
              <label className="text-[11px] text-slate-400">
                Kills [{teamB.tag}]
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={killsB}
                  onChange={(e) => setKillsB(e.target.value)}
                  className="mt-0.5 block h-8 w-20 rounded border border-slate-700 bg-[#090d16] px-2 font-mono text-xs text-white tabular-nums"
                />
              </label>
              <label className="text-[11px] text-slate-400">
                Duração (min, opcional)
                <input
                  type="number"
                  min={0}
                  max={360}
                  value={durationMin}
                  onChange={(e) => setDurationMin(e.target.value)}
                  className="mt-0.5 block h-8 w-24 rounded border border-slate-700 bg-[#090d16] px-2 font-mono text-xs text-white tabular-nums"
                />
              </label>
            </div>
          ) : null}
          {lobbyOpen || status === "IN_PROGRESS" ? (
            <p className="text-[11px] text-amber-200">
              A sala aberta deste jogo será fechada pelo bot.
            </p>
          ) : null}
          <div className="flex gap-1.5">
            <Button type="submit" size="sm" variant="gold" loading={isPending}>
              <Save className="h-3.5 w-3.5" />
              Salvar resultado
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={isPending}
              onClick={() => setPanel("none")}
            >
              Cancelar
            </Button>
          </div>
        </form>
      ) : null}

      {/* Detalhes técnicos */}
      {admin &&
      (admin.logs.length > 0 ||
        admin.lastErrorMessage ||
        admin.pendingCommands.length > 0) ? (
        <details className="text-[11px] text-slate-400">
          <summary className="cursor-pointer select-none hover:text-slate-200">
            Histórico do jogo ({admin.logs.length})
          </summary>
          <div className="mt-1.5 space-y-1.5">
            {admin.lastErrorMessage ? (
              <p className="rounded border border-rose-500/40 bg-rose-950/30 px-2 py-1 text-rose-200">
                Último erro: {admin.lastErrorMessage}
              </p>
            ) : null}
            {admin.pendingCommands.length > 0 ? (
              <p>
                Pedidos aguardando o bot:{" "}
                {admin.pendingCommands
                  .map(
                    (c) =>
                      ({
                        CANCEL: "cancelar sala",
                        FORCE_START: "forçar início",
                        REINVITE: "reenviar convites",
                        FETCH_RESULT: "buscar resultado",
                      })[c.command],
                  )
                  .join(", ")}
              </p>
            ) : null}
            {admin.claimAttempt > 0 ? (
              <p>Tentativas de criar a sala: {admin.claimAttempt}</p>
            ) : null}
            <ol className="max-h-48 space-y-0.5 overflow-y-auto rounded border border-slate-800 bg-[#0e1522] p-2">
              {admin.logs.map((log) => (
                <li key={log.id} className="flex gap-2">
                  <span className="shrink-0 font-mono text-slate-500 tabular-nums">
                    {formatSaoPaulo(log.createdAt, "short-seconds")}
                  </span>
                  <span
                    className={
                      log.level === "ERROR"
                        ? "text-rose-300"
                        : log.level === "WARN"
                          ? "text-amber-200"
                          : "text-slate-300"
                    }
                  >
                    {log.message}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </details>
      ) : null}

      {/* Diálogos */}
      <ConfirmDialog
        open={confirmCancel}
        title={`Cancelar a sala do jogo ${game.gameNumber}?`}
        description={
          status === "IN_PROGRESS"
            ? "A partida já começou no Dota. Cancelar aqui fecha a sala e o jogo fica sem resultado: você poderá recriar a sala ou lançar o resultado manualmente."
            : "O bot fecha a sala no Dota. Depois você pode recriar a sala, reagendar ou lançar o resultado."
        }
        confirmLabel="Cancelar sala"
        cancelLabel="Voltar"
        loading={isPending}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => handleCommand("CANCEL")}
      />
      <ConfirmDialog
        open={forceStep === 1}
        title={`Forçar o início do jogo ${game.gameNumber}?`}
        description="O bot vai iniciar a partida sem esperar os 10 jogadores nos lados certos nem o !pdg dos capitães."
        confirmLabel="Continuar"
        cancelLabel="Voltar"
        confirmVariant="gold"
        loading={isPending}
        onCancel={() => setForceStep(0)}
        onConfirm={() => setForceStep(2)}
      />
      <ConfirmDialog
        open={forceStep === 2}
        title="Tem certeza mesmo?"
        description="Depois de iniciada, a partida não pode ser desfeita pelo site. Confirme só se os times combinaram começar assim."
        confirmLabel="Sim, iniciar agora"
        cancelLabel="Voltar"
        loading={isPending}
        onCancel={() => setForceStep(0)}
        onConfirm={() => handleCommand("FORCE_START")}
      />
      <ConfirmDialog
        open={revertMode !== null}
        title={`Desfazer o W.O. do jogo ${game.gameNumber}?`}
        description="O placar da série será recalculado. Escolha o que fazer com o jogo:"
        confirmLabel="Desfazer W.O."
        cancelLabel="Voltar"
        loading={isPending}
        onCancel={() => setRevertMode(null)}
        onConfirm={() => submitRevert(revertMode ?? "REPLAY", false)}
      >
        <fieldset className="space-y-2">
          <legend className="sr-only">O que fazer com o jogo</legend>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="radio"
              name={`${formId}-revert`}
              checked={revertMode === "REPLAY"}
              onChange={() => setRevertMode("REPLAY")}
              className="mt-1 accent-amber-500"
            />
            <span>
              <strong className="block text-white">Rejogar agora</strong>
              <span className="text-xs text-slate-400">
                O bot cria uma sala nova na hora, com novo prazo de 10 min.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="radio"
              name={`${formId}-revert`}
              checked={revertMode === "VOID"}
              onChange={() => setRevertMode("VOID")}
              className="mt-1 accent-amber-500"
            />
            <span>
              <strong className="block text-white">Anular jogo</strong>
              <span className="text-xs text-slate-400">
                O jogo fica cancelado; você reagenda ou lança o resultado
                depois.
              </span>
            </span>
          </label>
        </fieldset>
      </ConfirmDialog>
      <ConfirmDialog
        open={cascade !== null}
        title="Confirmar mudança no chaveamento"
        description={
          cascade
            ? `${cascade.message} ${
                cascade.impactedBracketSlots.length > 0
                  ? "As partidas abaixo serão reabertas:"
                  : "Confirme para aplicar a correção na série."
              }`
            : undefined
        }
        confirmLabel="Confirmar"
        loading={isPending}
        onCancel={() => setCascade(null)}
        onConfirm={confirmCascadeRetry}
      >
        {cascade && cascade.impactedBracketSlots.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/25 p-3">
            {cascade.impactedBracketSlots.map((slot) => (
              <li
                key={slot}
                className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-xs text-amber-200"
              >
                {slot}
              </li>
            ))}
          </ul>
        ) : null}
      </ConfirmDialog>
    </li>
  );
}
