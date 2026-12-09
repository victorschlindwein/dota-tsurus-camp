"use client";

import { useMemo, useState, useTransition } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Gavel,
  Play,
  RotateCcw,
  Save,
  Square,
} from "lucide-react";
import {
  adminForceMatchWinnerAction,
  adminRevertMatchAction,
  recordMatchResultAction,
  setMatchLiveAction,
} from "@/features/match/match-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { useBotAccountsStatus } from "@/features/match/hooks/use-bot-accounts-status";
import { BotStatusIndicator } from "./bot-status-indicator";
import { MatchSeriesAdminPanelClient } from "./match-series-admin-panel-client";
import type { MatchStage, TeamDTO, TournamentStatus } from "@/types/domain";
import type { MatchDTO } from "@/types/realtime";

interface MatchDraftInput {
  scoreTeamA: string;
  scoreTeamB: string;
  killsTeamA: string;
  killsTeamB: string;
  isWalkover: boolean;
}

type PendingCascadeAction =
  | {
      kind: "RECORD";
      matchLabel: string;
      impactedBracketSlots: string[];
      payload: {
        tournamentId: string;
        matchId: string;
        scoreTeamA: number;
        scoreTeamB: number;
        killsTeamA: number;
        killsTeamB: number;
        isWalkover: boolean;
      };
    }
  | {
      kind: "FORCE_WINNER";
      matchLabel: string;
      impactedBracketSlots: string[];
      payload: {
        tournamentId: string;
        matchId: string;
        winnerTeamId: string | null;
        isWalkover: boolean;
      };
    }
  | {
      kind: "REVERT";
      matchLabel: string;
      impactedBracketSlots: string[];
      payload: {
        tournamentId: string;
        matchId: string;
      };
    };

const STAGE_TITLES: Record<MatchStage, string> = {
  GROUP_STAGE: "Fase de Grupos (Round Robin)",
  UPPER_BRACKET: "Playoffs — Upper Bracket",
  LOWER_BRACKET: "Playoffs — Lower Bracket",
  GRAND_FINAL: "Grand Final",
};

function validateScoreClientSide(params: {
  bestOf: number;
  stage: MatchStage;
  scoreTeamA: number;
  scoreTeamB: number;
  isWalkover: boolean;
}): string | null {
  const { bestOf, stage, scoreTeamA, scoreTeamB, isWalkover } = params;
  if (!Number.isInteger(scoreTeamA) || !Number.isInteger(scoreTeamB)) {
    return "Os placares devem ser números inteiros.";
  }

  if (bestOf === 2) {
    if (stage !== "GROUP_STAGE") {
      return "Md2 só é permitido na fase de grupos.";
    }
    const valid =
      (scoreTeamA === 2 && scoreTeamB === 0) ||
      (scoreTeamA === 0 && scoreTeamB === 2) ||
      (!isWalkover && scoreTeamA === 1 && scoreTeamB === 1);
    if (!valid) {
      return isWalkover
        ? "Em Md2 por W.O., use 2-0 ou 0-2."
        : "Placar inválido para Md2 (use 2-0, 1-1 ou 0-2).";
    }
    return null;
  }

  const winsNeeded = Math.ceil(bestOf / 2);
  if (isWalkover) {
    const validWo =
      (scoreTeamA === winsNeeded && scoreTeamB === 0) ||
      (scoreTeamB === winsNeeded && scoreTeamA === 0);
    if (!validWo) {
      return `W.O. em Md${bestOf} exige placar ${winsNeeded}-0 ou 0-${winsNeeded}.`;
    }
    return null;
  }

  const aWon =
    scoreTeamA === winsNeeded && scoreTeamB >= 0 && scoreTeamB < winsNeeded;
  const bWon =
    scoreTeamB === winsNeeded && scoreTeamA >= 0 && scoreTeamA < winsNeeded;
  if (!aWon && !bWon) {
    return `Placar inválido para Md${bestOf} (vencedor precisa de ${winsNeeded} mapas).`;
  }
  return null;
}

export function MatchResultFormClient({
  tournamentId,
  tournamentStatus,
  teams,
  matches,
  leadMinutes = 10,
  clockOffsetMs = 0,
}: {
  tournamentId: string;
  tournamentStatus: TournamentStatus;
  teams: TeamDTO[];
  matches: MatchDTO[];
  /** Spec 09 — antecedência da sala (`BotLobbyConfig.leadMinutes`). */
  leadMinutes?: number;
  /** Offset do relógio do servidor (SSE) para os cronômetros do W.O. */
  clockOffsetMs?: number;
}) {
  const [isPending, startTransition] = useTransition();
  const botStatus = useBotAccountsStatus();
  const [edits, setEdits] = useState<Record<string, MatchDraftInput>>({});
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [cascadeDialog, setCascadeDialog] =
    useState<PendingCascadeAction | null>(null);

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const groupedStages = useMemo(() => {
    const order: MatchStage[] = [
      "UPPER_BRACKET",
      "LOWER_BRACKET",
      "GRAND_FINAL",
      "GROUP_STAGE",
    ];
    return order
      .map((stage) => ({
        stage,
        items: matches
          .filter((m) => m.stage === stage)
          .sort((a, b) =>
            a.roundNumber !== b.roundNumber
              ? a.roundNumber - b.roundNumber
              : a.matchOrder - b.matchOrder,
          ),
      }))
      .filter((g) => g.items.length > 0);
  }, [matches]);

  const getInputForMatch = (m: MatchDTO): MatchDraftInput => {
    return (
      edits[m.id] ?? {
        scoreTeamA: String(m.scoreTeamA),
        scoreTeamB: String(m.scoreTeamB),
        killsTeamA: m.isWalkover ? "0" : String(m.killsTeamA),
        killsTeamB: m.isWalkover ? "0" : String(m.killsTeamB),
        isWalkover: m.isWalkover,
      }
    );
  };

  const patchInput = (match: MatchDTO, patch: Partial<MatchDraftInput>) => {
    setEdits((prev) => {
      const current = prev[match.id] ?? {
        scoreTeamA: String(match.scoreTeamA),
        scoreTeamB: String(match.scoreTeamB),
        killsTeamA: match.isWalkover ? "0" : String(match.killsTeamA),
        killsTeamB: match.isWalkover ? "0" : String(match.killsTeamB),
        isWalkover: match.isWalkover,
      };
      const merged = { ...current, ...patch };
      if (merged.isWalkover) {
        merged.killsTeamA = "0";
        merged.killsTeamB = "0";
      }
      return { ...prev, [match.id]: merged };
    });
  };

  const handleToggleLive = (match: MatchDTO) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await setMatchLiveAction({
        tournamentId,
        matchId: match.id,
        isLive: match.status !== "LIVE",
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "ok",
        text:
          match.status !== "LIVE"
            ? `Partida ${match.bracketSlot ?? match.id} marcada como AO VIVO.`
            : `Partida ${match.bracketSlot ?? match.id} retornada para PRONTA.`,
      });
    });
  };

  const handleSaveScore = (match: MatchDTO) => {
    setFeedback(null);
    const input = getInputForMatch(match);
    const scoreTeamA = Number(input.scoreTeamA);
    const scoreTeamB = Number(input.scoreTeamB);
    const killsTeamA = input.isWalkover ? 0 : Number(input.killsTeamA);
    const killsTeamB = input.isWalkover ? 0 : Number(input.killsTeamB);

    const validationError = validateScoreClientSide({
      bestOf: match.bestOf,
      stage: match.stage,
      scoreTeamA,
      scoreTeamB,
      isWalkover: input.isWalkover,
    });
    if (validationError) {
      setFeedback({ type: "error", text: validationError });
      return;
    }

    const payload = {
      tournamentId,
      matchId: match.id,
      scoreTeamA,
      scoreTeamB,
      killsTeamA,
      killsTeamB,
      isWalkover: input.isWalkover,
    };

    startTransition(async () => {
      const res = await recordMatchResultAction({
        ...payload,
        confirmCascade: false,
      });
      if (!res.ok) {
        if (
          res.code === "CASCADE_CONFIRMATION_REQUIRED" &&
          res.impactedBracketSlots
        ) {
          setCascadeDialog({
            kind: "RECORD",
            matchLabel: match.bracketSlot ?? match.id,
            impactedBracketSlots: res.impactedBracketSlots,
            payload,
          });
          return;
        }
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setEdits((prev) => {
        const next = { ...prev };
        delete next[match.id];
        return next;
      });
      setFeedback({
        type: "ok",
        text: `Placar salvo para ${match.bracketSlot ?? match.id}.`,
      });
    });
  };

  const handleForceWinner = (match: MatchDTO, winnerTeamId: string | null) => {
    setFeedback(null);
    const input = getInputForMatch(match);
    const payload = {
      tournamentId,
      matchId: match.id,
      winnerTeamId,
      isWalkover: input.isWalkover,
    };

    startTransition(async () => {
      const res = await adminForceMatchWinnerAction({
        ...payload,
        killsTeamA: 0,
        killsTeamB: 0,
        confirmCascade: false,
      });
      if (!res.ok) {
        if (
          res.code === "CASCADE_CONFIRMATION_REQUIRED" &&
          res.impactedBracketSlots
        ) {
          setCascadeDialog({
            kind: "FORCE_WINNER",
            matchLabel: match.bracketSlot ?? match.id,
            impactedBracketSlots: res.impactedBracketSlots,
            payload,
          });
          return;
        }
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setEdits((prev) => {
        const next = { ...prev };
        delete next[match.id];
        return next;
      });
      setFeedback({
        type: "ok",
        text: `Vencedor forçado em ${match.bracketSlot ?? match.id}.`,
      });
    });
  };

  const handleRevertMatch = (match: MatchDTO) => {
    setFeedback(null);
    const payload = {
      tournamentId,
      matchId: match.id,
    };

    startTransition(async () => {
      const res = await adminRevertMatchAction({
        ...payload,
        confirmCascade: false,
      });
      if (!res.ok) {
        if (
          res.code === "CASCADE_CONFIRMATION_REQUIRED" &&
          res.impactedBracketSlots
        ) {
          setCascadeDialog({
            kind: "REVERT",
            matchLabel: match.bracketSlot ?? match.id,
            impactedBracketSlots: res.impactedBracketSlots,
            payload,
          });
          return;
        }
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setEdits((prev) => {
        const next = { ...prev };
        delete next[match.id];
        return next;
      });
      setFeedback({
        type: "ok",
        text: `Partida ${match.bracketSlot ?? match.id} revertida para READY.`,
      });
    });
  };

  const confirmCascadeExecution = () => {
    if (!cascadeDialog) return;
    const action = cascadeDialog;

    startTransition(async () => {
      let res;
      if (action.kind === "RECORD") {
        res = await recordMatchResultAction({
          ...action.payload,
          confirmCascade: true,
        });
      } else if (action.kind === "FORCE_WINNER") {
        res = await adminForceMatchWinnerAction({
          ...action.payload,
          killsTeamA: 0,
          killsTeamB: 0,
          confirmCascade: true,
        });
      } else {
        res = await adminRevertMatchAction({
          ...action.payload,
          confirmCascade: true,
        });
      }

      setCascadeDialog(null);
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setEdits((prev) => {
        const next = { ...prev };
        delete next[action.payload.matchId];
        return next;
      });
      setFeedback({
        type: "ok",
        text: `Operação God Mode aplicada em ${action.matchLabel} com cascata DAG atualizada.`,
      });
    });
  };

  if (matches.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-8 text-center text-sm text-slate-400">
        Nenhuma partida gerada ainda. Conclua o Snake Draft para gerar
        automaticamente as partidas da Fase de Grupos.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "error"
              ? "flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-4 py-2.5 text-sm text-rose-200"
              : "flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-200"
          }
        >
          {feedback.type === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      <BotStatusIndicator
        accounts={botStatus.accounts}
        error={botStatus.error}
        matches={matches}
        onRefresh={botStatus.refresh}
      />

      <div className="rounded-lg border border-sky-500/30 bg-sky-950/20 px-4 py-2.5 text-xs text-sky-200">
        <strong>Execução Fora de Ordem (God Mode):</strong> Qualquer partida com
        ambos os times definidos (<code>READY</code>, <code>LIVE</code> ou{" "}
        <code>FINISHED</code>) pode ser iniciada, editada ou revertida a
        qualquer momento.
      </div>

      {groupedStages.map(({ stage, items }) => {
        const groupLockedByPlayoffs =
          stage === "GROUP_STAGE" &&
          (tournamentStatus === "PLAYOFFS" || tournamentStatus === "FINISHED");

        return (
          <section key={stage} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-white">
                {STAGE_TITLES[stage]} ({items.length})
              </h3>
              {groupLockedByPlayoffs ? (
                <Badge variant="muted">
                  Reverta os Playoffs para editar partidas de grupo
                </Badge>
              ) : null}
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              {items.map((match) => {
                const teamA = match.teamAId
                  ? teamMap.get(match.teamAId)
                  : undefined;
                const teamB = match.teamBId
                  ? teamMap.get(match.teamBId)
                  : undefined;
                const hasBothTeams = Boolean(teamA && teamB);
                const input = getInputForMatch(match);
                const disabled =
                  !hasBothTeams || groupLockedByPlayoffs || isPending;

                return (
                  <div
                    key={match.id}
                    className={cn(
                      "rounded-xl border bg-[#0e1522] p-4 space-y-3",
                      match.status === "LIVE"
                        ? "border-emerald-400/60"
                        : match.status === "FINISHED"
                          ? "border-slate-700"
                          : "border-slate-800",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-amber-300">
                          {match.bracketSlot ??
                            `R${match.roundNumber} M${match.matchOrder}`}
                        </span>
                        <Badge variant="muted">Md{match.bestOf}</Badge>
                        {match.status === "LIVE" ? (
                          <Badge variant="live">AO VIVO</Badge>
                        ) : match.status === "FINISHED" ? (
                          <Badge variant="radiant">FINALIZADA</Badge>
                        ) : match.status === "READY" ? (
                          <Badge variant="sky">PRONTA</Badge>
                        ) : (
                          <Badge variant="muted">AGUARDANDO TIMES</Badge>
                        )}
                      </div>

                      {hasBothTeams &&
                      match.status !== "FINISHED" &&
                      !groupLockedByPlayoffs ? (
                        <Button
                          size="sm"
                          variant={
                            match.status === "LIVE" ? "outline" : "primary"
                          }
                          disabled={isPending}
                          onClick={() => handleToggleLive(match)}
                        >
                          {match.status === "LIVE" ? (
                            <>
                              <Square className="h-3 w-3" />
                              Tirar Ao Vivo
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3" />
                              Marcar Ao Vivo
                            </>
                          )}
                        </Button>
                      ) : null}
                    </div>

                    {/* Placar & Kills */}
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg border border-slate-800 bg-[#090e18] p-3">
                      <div className="space-y-1.5 min-w-0">
                        <p className="truncate text-xs font-bold text-white">
                          {teamA ? `[${teamA.tag}] ${teamA.name}` : "A definir"}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <label className="text-[10px] text-slate-400">
                            Pts
                            <input
                              type="number"
                              min={0}
                              max={5}
                              disabled={disabled}
                              value={input.scoreTeamA}
                              onChange={(e) =>
                                patchInput(match, {
                                  scoreTeamA: e.target.value,
                                })
                              }
                              className="mt-0.5 block h-8 w-14 rounded border border-slate-700 bg-[#0e1522] px-2 font-mono text-sm text-white tabular-nums disabled:opacity-50"
                            />
                          </label>
                          <label className="text-[10px] text-slate-400">
                            Kills
                            <input
                              type="number"
                              min={0}
                              max={500}
                              disabled={disabled || input.isWalkover}
                              value={input.isWalkover ? "0" : input.killsTeamA}
                              onChange={(e) =>
                                patchInput(match, {
                                  killsTeamA: e.target.value,
                                })
                              }
                              className="mt-0.5 block h-8 w-16 rounded border border-slate-700 bg-[#0e1522] px-2 font-mono text-sm text-white tabular-nums disabled:opacity-40"
                            />
                          </label>
                        </div>
                      </div>

                      <span className="text-xs font-bold text-slate-500 px-1">
                        VS
                      </span>

                      <div className="space-y-1.5 min-w-0">
                        <p className="truncate text-xs font-bold text-white text-right">
                          {teamB ? `[${teamB.tag}] ${teamB.name}` : "A definir"}
                        </p>
                        <div className="flex items-center justify-end gap-1.5">
                          <label className="text-[10px] text-slate-400">
                            Pts
                            <input
                              type="number"
                              min={0}
                              max={5}
                              disabled={disabled}
                              value={input.scoreTeamB}
                              onChange={(e) =>
                                patchInput(match, {
                                  scoreTeamB: e.target.value,
                                })
                              }
                              className="mt-0.5 block h-8 w-14 rounded border border-slate-700 bg-[#0e1522] px-2 font-mono text-sm text-white tabular-nums disabled:opacity-50"
                            />
                          </label>
                          <label className="text-[10px] text-slate-400">
                            Kills
                            <input
                              type="number"
                              min={0}
                              max={500}
                              disabled={disabled || input.isWalkover}
                              value={input.isWalkover ? "0" : input.killsTeamB}
                              onChange={(e) =>
                                patchInput(match, {
                                  killsTeamB: e.target.value,
                                })
                              }
                              className="mt-0.5 block h-8 w-16 rounded border border-slate-700 bg-[#0e1522] px-2 font-mono text-sm text-white tabular-nums disabled:opacity-40"
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* W.O. + Ações */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={input.isWalkover}
                          onChange={(e) =>
                            patchInput(match, {
                              isWalkover: e.target.checked,
                              ...(e.target.checked
                                ? { killsTeamA: "0", killsTeamB: "0" }
                                : {}),
                            })
                          }
                          className="h-4 w-4 rounded border-slate-600 bg-[#090d16] accent-amber-500"
                        />
                        <span>Vitória por W.O. (zera kills)</span>
                      </label>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="gold"
                          disabled={disabled}
                          onClick={() => handleSaveScore(match)}
                        >
                          <Save className="h-3.5 w-3.5" />
                          Salvar Placar
                        </Button>

                        {match.status === "FINISHED" &&
                        !groupLockedByPlayoffs ? (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={isPending}
                            onClick={() => handleRevertMatch(match)}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reverter
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {/* God Mode: Forçar Vencedor */}
                    {hasBothTeams && !groupLockedByPlayoffs ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80 text-[11px]">
                        <span className="flex items-center gap-1 text-slate-400 mr-1">
                          <Gavel className="h-3 w-3 text-amber-400" />
                          Forçar Vencedor:
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => handleForceWinner(match, teamA!.id)}
                        >
                          {teamA!.tag}
                        </Button>
                        {match.stage === "GROUP_STAGE" && match.bestOf === 2 ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isPending}
                            onClick={() => handleForceWinner(match, null)}
                          >
                            Empate (1-1)
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => handleForceWinner(match, teamB!.id)}
                        >
                          {teamB!.tag}
                        </Button>
                      </div>
                    ) : null}

                    {/* Spec 09: agenda por jogo, sala automática e status ao vivo */}
                    {teamA && teamB ? (
                      <MatchSeriesAdminPanelClient
                        tournamentId={tournamentId}
                        match={match}
                        teamA={teamA}
                        teamB={teamB}
                        leadMinutes={leadMinutes}
                        botOnline={botStatus.anyOnline}
                        clockOffsetMs={clockOffsetMs}
                        locked={groupLockedByPlayoffs}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {/* Modal de Confirmação de Cascata DAG */}
      <ConfirmDialog
        open={cascadeDialog !== null}
        title="Confirmar Cascata no Chaveamento (God Mode)"
        description={
          cascadeDialog
            ? `Alterar ou reverter a partida ${cascadeDialog.matchLabel} afetará partidas posteriores já iniciadas ou finalizadas no grafo de playoffs. Os seguintes slots serão resetados:`
            : undefined
        }
        confirmLabel="Confirmar Cascata"
        confirmVariant="danger"
        loading={isPending}
        onCancel={() => setCascadeDialog(null)}
        onConfirm={confirmCascadeExecution}
      >
        {cascadeDialog ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 p-3 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Slots impactados ({cascadeDialog.impactedBracketSlots.length}):
            </div>
            <ul className="flex flex-wrap gap-1.5">
              {cascadeDialog.impactedBracketSlots.map((slot) => (
                <li
                  key={slot}
                  className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-xs text-amber-200"
                >
                  {slot}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
