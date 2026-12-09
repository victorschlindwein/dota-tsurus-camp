/**
 * Motor puro de resultado de séries (Spec 09 §6.2 / §6.3 / §7).
 *
 * Toda a regra de domínio fica aqui, sem banco: recebe o estado (campeonato,
 * partidas e jogos da série) e devolve o que deve mudar. O adaptador
 * `match-result-core.ts` carrega o estado numa transação, chama estas funções e
 * persiste o resultado. Assim as regras são testáveis com `node --test`.
 */
import { validateMatchScore } from "../tournament/standings-engine.ts";
import { applyPlayoffMatchMutation } from "../tournament/bracket-engine.ts";
import type {
  MatchBestOf,
  MatchGameScheduleMode,
  MatchGameStatus,
  MatchStage,
  TournamentStatus,
} from "../../types/domain.ts";
import type { MatchDTO } from "../../types/realtime.ts";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface MatchMutationFailure {
  ok: false;
  code: string;
  error: string;
  impactedBracketSlots?: string[];
}

export interface MatchMutationSuccess {
  ok: true;
  /** Partidas alteradas (a própria e, nos playoffs, as da cascata). */
  updatedMatches: MatchDTO[];
  /** Status do campeonato após a mutação (inalterado na fase de grupos). */
  tournamentStatus: TournamentStatus;
  /** `true` quando o status do campeonato deve ser gravado (playoffs). */
  writesTournamentStatus: boolean;
}

export type MatchMutationOutcome = MatchMutationSuccess | MatchMutationFailure;

/** Projeção de uma linha de `match_games` usada pelas regras (datas em epoch ms). */
export interface SeriesGame {
  id: string;
  matchId: string;
  gameNumber: number;
  status: MatchGameStatus;
  statusReason: string | null;
  scheduleMode: MatchGameScheduleMode;
  scheduledAt: number | null;
  lobbyRequestedAt: number | null;
  botEnabled: boolean;
  /** Há sala (lobby) registrada pelo bot nesta linha. */
  hasLobby: boolean;
  winnerTeamId: string | null;
  isWalkover: boolean;
  killsTeamA: number | null;
  killsTeamB: number | null;
  endedAt: number | null;
  seriesAppliedAt: number | null;
  /** Lock otimista (`match_games.version`); usado pelo adaptador ao persistir. */
  version?: number;
}

/** Alteração a aplicar numa linha de `match_games`. */
export interface SeriesGamePatch {
  gameId: string;
  status?: MatchGameStatus;
  statusReason?: string | null;
  scheduledAt?: number | null;
  scheduleMode?: MatchGameScheduleMode;
  botEnabled?: boolean;
  lobbyRequestedAt?: number | null;
  seriesAppliedAt?: number;
  /** Zera os campos da sala (lobby, senha, membros, PDGs, prazo, observação). */
  resetLobby?: boolean;
  /** Zera o resultado do jogo (vencedor, W.O., kills, fim, fonte, duração). */
  clearResult?: boolean;
}

export interface SeriesBotCommand {
  gameId: string;
  command: "CANCEL" | "FORCE_START" | "REINVITE";
}

export interface SeriesState {
  tournamentStatus: TournamentStatus;
  /** Todas as partidas do campeonato (necessário para a cascata dos playoffs). */
  matches: MatchDTO[];
  /** Jogos da série alvo. */
  games: SeriesGame[];
}

// Códigos de `status_reason` usados pelo site.
export const GAME_REASON_NOT_NEEDED = "NOT_NEEDED";
export const GAME_REASON_SUPERSEDED = "SUPERSEDED";
export const GAME_REASON_SCHEDULE_PASSED = "SCHEDULE_PASSED";
export const GAME_REASON_WALKOVER_REVERTED = "WALKOVER_REVERTED";
export const GAME_REASON_MANUAL_RESULT = "MANUAL_RESULT";

export const LOBBY_OPEN_STATUSES: ReadonlySet<MatchGameStatus> = new Set([
  "CREATING_LOBBY",
  "WAITING_PLAYERS",
  "WAITING_PDG",
  "COUNTDOWN",
]);

export const STARTED_STATUSES: ReadonlySet<MatchGameStatus> = new Set([
  "IN_PROGRESS",
  "RESULT_PENDING",
  "FINISHED",
]);

const REOPENABLE_REASONS: ReadonlySet<string> = new Set([
  GAME_REASON_NOT_NEEDED,
  GAME_REASON_SUPERSEDED,
]);

// ---------------------------------------------------------------------------
// Resultado da série (extração sem mudança de comportamento)
// ---------------------------------------------------------------------------

export interface MatchResultInput {
  matchId: string;
  scoreTeamA: number;
  scoreTeamB: number;
  killsTeamA: number;
  killsTeamB: number;
  isWalkover: boolean;
  confirmCascade: boolean;
}

/**
 * Regra do antigo corpo de `recordMatchResultAction` (sem auth): valida o placar
 * e calcula as partidas alteradas (grupos: update direto; playoffs: cascata).
 */
export function computeMatchResultMutation(
  tournamentStatus: TournamentStatus,
  allMatches: ReadonlyArray<MatchDTO>,
  input: MatchResultInput,
  now: number,
): MatchMutationOutcome {
  const target = allMatches.find((m) => m.id === input.matchId);
  if (!target) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Partida não encontrada.",
    };
  }

  if (!target.teamAId || !target.teamBId) {
    return {
      ok: false,
      code: "TEAMS_NOT_DEFINED",
      error: "A partida ainda não possui ambos os times definidos.",
    };
  }

  if (target.stage === "GROUP_STAGE" && tournamentStatus !== "GROUP_STAGE") {
    return {
      ok: false,
      code: "INVALID_TOURNAMENT_PHASE",
      error:
        "Reverta os playoffs para a fase de grupos antes de editar partidas de grupo.",
    };
  }

  const killsTeamA = input.isWalkover ? 0 : input.killsTeamA;
  const killsTeamB = input.isWalkover ? 0 : input.killsTeamB;

  const scoreCheck = validateMatchScore({
    bestOf: target.bestOf as MatchBestOf,
    stage: target.stage as MatchStage,
    scoreTeamA: input.scoreTeamA,
    scoreTeamB: input.scoreTeamB,
    killsTeamA,
    killsTeamB,
    isWalkover: input.isWalkover,
    teamAId: target.teamAId,
    teamBId: target.teamBId,
  });

  if (!scoreCheck.ok) {
    return scoreCheck;
  }

  if (target.stage === "GROUP_STAGE") {
    return {
      ok: true,
      updatedMatches: [
        {
          ...target,
          scoreTeamA: input.scoreTeamA,
          scoreTeamB: input.scoreTeamB,
          killsTeamA,
          killsTeamB,
          isWalkover: input.isWalkover,
          winnerTeamId: scoreCheck.winnerTeamId,
          loserTeamId: scoreCheck.loserTeamId,
          status: "FINISHED",
          finishedAt: now,
        },
      ],
      tournamentStatus,
      writesTournamentStatus: false,
    };
  }

  if (!scoreCheck.winnerTeamId || !scoreCheck.loserTeamId) {
    return {
      ok: false,
      code: "INVALID_SCORE",
      error: "Partidas de playoffs exigem um vencedor definido.",
    };
  }

  const cascade = applyPlayoffMatchMutation(allMatches, {
    type: "SET_RESULT",
    matchId: target.id,
    scoreTeamA: input.scoreTeamA,
    scoreTeamB: input.scoreTeamB,
    killsTeamA,
    killsTeamB,
    isWalkover: input.isWalkover,
    winnerTeamId: scoreCheck.winnerTeamId,
    loserTeamId: scoreCheck.loserTeamId,
    finishedAt: now,
    confirmCascade: input.confirmCascade,
  });

  if (!cascade.ok) {
    return cascade;
  }

  return {
    ok: true,
    updatedMatches: cascade.updatedMatches,
    tournamentStatus: cascade.tournamentStatus,
    writesTournamentStatus: true,
  };
}

/**
 * Regra do antigo corpo de `adminRevertMatchAction` (sem auth):
 * grupos zeram a partida; playoffs aplicam `REVERT` com cascata.
 */
export function computeMatchRevertMutation(
  tournamentStatus: TournamentStatus,
  allMatches: ReadonlyArray<MatchDTO>,
  input: { matchId: string; confirmCascade: boolean },
): MatchMutationOutcome {
  const target = allMatches.find((m) => m.id === input.matchId);
  if (!target) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Partida não encontrada.",
    };
  }

  if (target.stage === "GROUP_STAGE") {
    if (tournamentStatus !== "GROUP_STAGE") {
      return {
        ok: false,
        code: "INVALID_TOURNAMENT_PHASE",
        error:
          "Reverta os playoffs para a fase de grupos antes de reverter partidas de grupo.",
      };
    }

    return {
      ok: true,
      updatedMatches: [
        {
          ...target,
          scoreTeamA: 0,
          scoreTeamB: 0,
          killsTeamA: 0,
          killsTeamB: 0,
          isWalkover: false,
          winnerTeamId: null,
          loserTeamId: null,
          finishedAt: null,
          status: target.teamAId && target.teamBId ? "READY" : "PENDING",
        },
      ],
      tournamentStatus,
      writesTournamentStatus: false,
    };
  }

  const cascade = applyPlayoffMatchMutation(allMatches, {
    type: "REVERT",
    matchId: target.id,
    confirmCascade: input.confirmCascade,
  });

  if (!cascade.ok) {
    return cascade;
  }

  return {
    ok: true,
    updatedMatches: cascade.updatedMatches,
    tournamentStatus: cascade.tournamentStatus,
    writesTournamentStatus: true,
  };
}

/** Regra do antigo corpo de `setMatchLiveAction` (sem auth). */
export function computeSetMatchLive(
  match: MatchDTO | undefined,
  isLive: boolean,
): { ok: true; match: MatchDTO } | MatchMutationFailure {
  if (!match) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Partida não encontrada.",
    };
  }

  if (!match.teamAId || !match.teamBId) {
    return {
      ok: false,
      code: "TEAMS_NOT_DEFINED",
      error: "Ambos os times precisam estar definidos para iniciar a partida.",
    };
  }

  if (match.status === "FINISHED") {
    return {
      ok: false,
      code: "MATCH_ALREADY_FINISHED",
      error: "Reverta a partida antes de marcá-la como ao vivo novamente.",
    };
  }

  return { ok: true, match: { ...match, status: isLive ? "LIVE" : "READY" } };
}

// ---------------------------------------------------------------------------
// Placar da série a partir dos jogos
// ---------------------------------------------------------------------------

export interface SeriesScoreFromGames {
  scoreTeamA: number;
  scoreTeamB: number;
  killsTeamA: number;
  killsTeamB: number;
  winsNeeded: number;
  decided: boolean;
  /** `null` em série indefinida ou empate (Md2 1–1). */
  winnerTeamId: string | null;
  seriesIsWalkover: boolean;
  finishedGameIds: string[];
}

export function isGameFinished(game: SeriesGame): boolean {
  return game.status === "FINISHED" && game.winnerTeamId !== null;
}

/**
 * §6.2 passos 1–5: placar, kills e flag de W.O. da série a partir dos jogos
 * `FINISHED` (jogos `CANCELLED`, `ERROR` e não finais são ignorados).
 */
export function computeSeriesScoreFromGames(params: {
  bestOf: number;
  teamAId: string;
  teamBId: string;
  games: ReadonlyArray<SeriesGame>;
}): SeriesScoreFromGames {
  const finished = params.games.filter(isGameFinished);
  let scoreTeamA = 0;
  let scoreTeamB = 0;
  let killsTeamA = 0;
  let killsTeamB = 0;

  for (const g of finished) {
    if (g.winnerTeamId === params.teamAId) scoreTeamA += 1;
    else if (g.winnerTeamId === params.teamBId) scoreTeamB += 1;
    if (!g.isWalkover) {
      killsTeamA += g.killsTeamA ?? 0;
      killsTeamB += g.killsTeamB ?? 0;
    }
  }

  const winsNeeded =
    params.bestOf === 2 ? 2 : Math.ceil(Math.max(1, params.bestOf) / 2);
  const decided =
    params.bestOf === 2
      ? finished.length >= 2
      : scoreTeamA >= winsNeeded || scoreTeamB >= winsNeeded;

  const winnerTeamId = !decided
    ? null
    : scoreTeamA > scoreTeamB
      ? params.teamAId
      : scoreTeamB > scoreTeamA
        ? params.teamBId
        : null;

  const seriesIsWalkover =
    decided &&
    finished.length > 0 &&
    finished.every((g) => g.isWalkover) &&
    ((scoreTeamA === winsNeeded && scoreTeamB === 0) ||
      (scoreTeamB === winsNeeded && scoreTeamA === 0));

  return {
    scoreTeamA,
    scoreTeamB,
    // Série W.O.: todos os jogos foram W.O., kills já são 0 por construção.
    killsTeamA: seriesIsWalkover ? 0 : killsTeamA,
    killsTeamB: seriesIsWalkover ? 0 : killsTeamB,
    winsNeeded,
    decided,
    winnerTeamId,
    seriesIsWalkover,
    finishedGameIds: finished.map((g) => g.id),
  };
}

// ---------------------------------------------------------------------------
// applySeriesFromGames (§6.2 passos 6–9 + ativação do próximo jogo §7)
// ---------------------------------------------------------------------------

export type SeriesApplyKind =
  /** Série decidida e resultado aplicado (com cascata nos playoffs). */
  | "RESULT_APPLIED"
  /** Série já finalizada com o mesmo resultado: só as kills foram atualizadas. */
  | "KILLS_UPDATED"
  /** Série em andamento: placar parcial gravado. */
  | "IN_PROGRESS"
  /** Série finalizada por fora dos jogos (resultado manual) e jogos indefinidos: nada muda. */
  | "MATCH_FINISHED_EXTERNALLY"
  /** Série encerrada pelos jogos, correção a deixou indefinida e foi confirmada: reaberta. */
  | "SERIES_REOPENED";

export interface SeriesApplySuccess {
  ok: true;
  kind: SeriesApplyKind;
  score: SeriesScoreFromGames;
  /** `true` quando alguma linha de `matches` mudou (emitir `match_updated`). */
  seriesChanged: boolean;
  updatedMatches: MatchDTO[];
  tournamentStatus: TournamentStatus;
  writesTournamentStatus: boolean;
  gamePatches: SeriesGamePatch[];
  commands: SeriesBotCommand[];
  /** Jogo ativado para sala imediata (resposta `nextGameId` do game-sync). */
  nextGameId: string | null;
  /** Algum jogo foi criado/reaberto/antecipado para o bot (gravar wake no Redis). */
  wakeBot: boolean;
  /** Jogo ativado com horário já vencido (`SCHEDULE_PASSED`). */
  schedulePassedGameId: string | null;
}

export type SeriesApplyOutcome = SeriesApplySuccess | MatchMutationFailure;

/**
 * A série foi encerrada pelos jogos (e não por resultado manual): algum jogo
 * finalizado já foi aplicado na série (`series_applied_at`) e nenhum jogo foi
 * cancelado por resultado manual (`MANUAL_RESULT`).
 */
export function isSeriesFinishedByGames(
  games: ReadonlyArray<SeriesGame>,
): boolean {
  if (games.some((g) => g.statusReason === GAME_REASON_MANUAL_RESULT)) {
    return false;
  }
  return games.some((g) => isGameFinished(g) && g.seriesAppliedAt !== null);
}

function sortGames(games: ReadonlyArray<SeriesGame>): SeriesGame[] {
  return [...games].sort((a, b) => a.gameNumber - b.gameNumber);
}

function matchRowChanged(before: MatchDTO, after: MatchDTO): boolean {
  return (
    before.scoreTeamA !== after.scoreTeamA ||
    before.scoreTeamB !== after.scoreTeamB ||
    before.killsTeamA !== after.killsTeamA ||
    before.killsTeamB !== after.killsTeamB ||
    before.isWalkover !== after.isWalkover ||
    before.winnerTeamId !== after.winnerTeamId ||
    before.loserTeamId !== after.loserTeamId ||
    before.status !== after.status ||
    before.finishedAt !== after.finishedAt ||
    before.teamAId !== after.teamAId ||
    before.teamBId !== after.teamBId
  );
}

/** Mescla patches por jogo (o último valor de cada campo vence). */
export function mergeGamePatches(
  patches: ReadonlyArray<SeriesGamePatch>,
): SeriesGamePatch[] {
  const byId = new Map<string, SeriesGamePatch>();
  for (const p of patches) {
    const prev = byId.get(p.gameId);
    if (!prev) {
      byId.set(p.gameId, { ...p });
      continue;
    }
    const merged: SeriesGamePatch = { ...prev, ...p };
    merged.resetLobby = Boolean(prev.resetLobby || p.resetLobby) || undefined;
    merged.clearResult =
      Boolean(prev.clearResult || p.clearResult) || undefined;
    byId.set(p.gameId, merged);
  }
  return Array.from(byId.values());
}

/** Aplica patches em memória (usado pelos testes e para encadear regras). */
export function applyGamePatches(
  games: ReadonlyArray<SeriesGame>,
  patches: ReadonlyArray<SeriesGamePatch>,
): SeriesGame[] {
  const byId = new Map(mergeGamePatches(patches).map((p) => [p.gameId, p]));
  return games.map((g) => {
    const p = byId.get(g.id);
    if (!p) return g;
    const next: SeriesGame = { ...g };
    if (p.status !== undefined) next.status = p.status;
    if (p.statusReason !== undefined) next.statusReason = p.statusReason;
    if (p.scheduledAt !== undefined) next.scheduledAt = p.scheduledAt;
    if (p.scheduleMode !== undefined) next.scheduleMode = p.scheduleMode;
    if (p.botEnabled !== undefined) next.botEnabled = p.botEnabled;
    if (p.lobbyRequestedAt !== undefined)
      next.lobbyRequestedAt = p.lobbyRequestedAt;
    if (p.seriesAppliedAt !== undefined)
      next.seriesAppliedAt = p.seriesAppliedAt;
    if (p.resetLobby) next.hasLobby = false;
    if (p.clearResult) {
      next.winnerTeamId = null;
      next.isWalkover = false;
      next.killsTeamA = null;
      next.killsTeamB = null;
      next.endedAt = null;
    }
    return next;
  });
}

/** Aplica partidas alteradas sobre a lista completa (em memória). */
export function mergeUpdatedMatches(
  matches: ReadonlyArray<MatchDTO>,
  updated: ReadonlyArray<MatchDTO>,
): MatchDTO[] {
  const byId = new Map(updated.map((m) => [m.id, m]));
  return matches.map((m) => byId.get(m.id) ?? m);
}

/**
 * §7 — Ativação do próximo jogo após o fim do anterior, com a série indefinida.
 * Alvo: o primeiro jogo não finalizado, desde que todos os anteriores estejam
 * `FINISHED` e ele esteja `SCHEDULED` sem ativação prévia (idempotente).
 */
export function planNextGameActivation(
  games: ReadonlyArray<SeriesGame>,
  now: number,
  seriesBotEnabled: boolean,
): {
  patch: SeriesGamePatch | null;
  nextGameId: string | null;
  schedulePassed: boolean;
} {
  const none = { patch: null, nextGameId: null, schedulePassed: false };
  const sorted = sortGames(games);
  const idx = sorted.findIndex((g) => !isGameFinished(g));
  if (idx <= 0) return none; // jogo 1 nunca é "ativado" (sempre AT_TIME)
  const target = sorted[idx]!;
  const previous = sorted[idx - 1]!;
  if (target.status !== "SCHEDULED" || target.lobbyRequestedAt !== null) {
    return none;
  }

  const usesBot = seriesBotEnabled && target.botEnabled;

  if (target.scheduleMode === "AFTER_PREVIOUS") {
    return {
      patch: {
        gameId: target.id,
        scheduledAt: previous.endedAt ?? now,
        lobbyRequestedAt: now,
        statusReason: null,
      },
      nextGameId: usesBot ? target.id : null,
      schedulePassed: false,
    };
  }

  if (target.scheduledAt !== null && target.scheduledAt <= now) {
    return {
      patch: {
        gameId: target.id,
        lobbyRequestedAt: now,
        statusReason: GAME_REASON_SCHEDULE_PASSED,
      },
      nextGameId: usesBot ? target.id : null,
      schedulePassed: true,
    };
  }

  // AT_TIME no futuro: nada muda (sala `leadMinutes` antes do horário).
  return none;
}

/** Linha reaberta para `SCHEDULED`, preservando modo e horário `AT_TIME`. */
function reopenPatch(game: SeriesGame): SeriesGamePatch {
  return {
    gameId: game.id,
    status: "SCHEDULED",
    statusReason: null,
    lobbyRequestedAt: null,
    resetLobby: true,
    // `AFTER_PREVIOUS`: o horário é derivado do fim do anterior; volta a null.
    ...(game.scheduleMode === "AFTER_PREVIOUS" ? { scheduledAt: null } : {}),
  };
}

/**
 * §6.2 — Recalcula a série a partir dos jogos. Idempotente: chamar N vezes com o
 * mesmo estado produz o mesmo resultado.
 */
export function planSeriesFromGames(
  state: SeriesState,
  matchId: string,
  now: number,
  options: { confirmCascade?: boolean; seriesBotEnabled?: boolean } = {},
): SeriesApplyOutcome {
  const confirmCascade = options.confirmCascade ?? false;
  const match = state.matches.find((m) => m.id === matchId);
  if (!match) {
    return { ok: false, code: "NOT_FOUND", error: "Partida não encontrada." };
  }
  if (!match.teamAId || !match.teamBId) {
    return {
      ok: false,
      code: "TEAMS_NOT_DEFINED",
      error: "A partida ainda não possui ambos os times definidos.",
    };
  }
  if (
    match.stage === "GROUP_STAGE" &&
    state.tournamentStatus !== "GROUP_STAGE"
  ) {
    return {
      ok: false,
      code: "INVALID_TOURNAMENT_PHASE",
      error:
        "Reverta os playoffs para a fase de grupos antes de editar partidas de grupo.",
    };
  }

  const seriesBotEnabled =
    options.seriesBotEnabled ?? match.botEnabled ?? false;
  const games = sortGames(state.games.filter((g) => g.matchId === matchId));
  const score = computeSeriesScoreFromGames({
    bestOf: match.bestOf,
    teamAId: match.teamAId,
    teamBId: match.teamBId,
    games,
  });

  const gamePatches: SeriesGamePatch[] = [];
  const commands: SeriesBotCommand[] = [];
  let nextGameId: string | null = null;
  let schedulePassedGameId: string | null = null;
  let wakeBot = false;

  // Passo 9: marca os jogos considerados.
  for (const id of score.finishedGameIds) {
    gamePatches.push({ gameId: id, seriesAppliedAt: now });
  }

  const base = {
    ok: true as const,
    score,
    tournamentStatus: state.tournamentStatus,
    writesTournamentStatus: false,
  };

  if (score.decided) {
    // Passo 8: jogos que deixaram de ser necessários.
    for (const g of games) {
      if (isGameFinished(g)) continue;
      if (LOBBY_OPEN_STATUSES.has(g.status)) {
        gamePatches.push({
          gameId: g.id,
          status: "CANCELLED",
          statusReason: GAME_REASON_NOT_NEEDED,
        });
        commands.push({ gameId: g.id, command: "CANCEL" });
        continue;
      }
      const cancellable =
        g.status === "SCHEDULED" ||
        g.status === "ERROR" ||
        (g.status === "CANCELLED" && g.statusReason === GAME_REASON_SUPERSEDED);
      if (cancellable) {
        gamePatches.push({
          gameId: g.id,
          status: "CANCELLED",
          statusReason: GAME_REASON_NOT_NEEDED,
          lobbyRequestedAt: null,
        });
      }
    }

    const finishedResult =
      match.status === "FINISHED"
        ? {
            same:
              match.scoreTeamA === score.scoreTeamA &&
              match.scoreTeamB === score.scoreTeamB &&
              match.winnerTeamId === score.winnerTeamId &&
              match.isWalkover === score.seriesIsWalkover,
          }
        : null;

    if (finishedResult?.same) {
      // Passo 6b: mesmo resultado — só as kills (sem cascata).
      const updated: MatchDTO = {
        ...match,
        killsTeamA: score.killsTeamA,
        killsTeamB: score.killsTeamB,
      };
      const changed = matchRowChanged(match, updated);
      return {
        ...base,
        kind: "KILLS_UPDATED",
        seriesChanged: changed,
        updatedMatches: changed ? [updated] : [],
        gamePatches: mergeGamePatches(gamePatches),
        commands,
        nextGameId: null,
        wakeBot: false,
        schedulePassedGameId: null,
      };
    }

    if (finishedResult && !confirmCascade) {
      // Passo 6c: placar/vencedor mudou numa série já encerrada.
      return {
        ok: false,
        code: "CASCADE_CONFLICT",
        error:
          "O resultado dos jogos difere do placar já registrado na série. Confirme a correção para aplicar a cascata.",
      };
    }

    // Passo 6a (ou correção confirmada): aplica o resultado da série.
    const applied = computeMatchResultMutation(
      state.tournamentStatus,
      state.matches,
      {
        matchId,
        scoreTeamA: score.scoreTeamA,
        scoreTeamB: score.scoreTeamB,
        killsTeamA: score.killsTeamA,
        killsTeamB: score.killsTeamB,
        isWalkover: score.seriesIsWalkover,
        confirmCascade,
      },
      now,
    );
    if (!applied.ok) return applied;

    return {
      ok: true,
      kind: "RESULT_APPLIED",
      score,
      seriesChanged: true,
      updatedMatches: applied.updatedMatches,
      tournamentStatus: applied.tournamentStatus,
      writesTournamentStatus: applied.writesTournamentStatus,
      gamePatches: mergeGamePatches(gamePatches),
      commands,
      nextGameId: null,
      wakeBot: false,
      schedulePassedGameId: null,
    };
  }

  // Série indefinida, mas a partida está encerrada.
  if (match.status === "FINISHED") {
    if (!isSeriesFinishedByGames(games)) {
      // Resultado lançado manualmente na série (tem precedência, §6.2): os
      // jogos não sobrescrevem a série.
      return {
        ...base,
        kind: "MATCH_FINISHED_EXTERNALLY",
        seriesChanged: false,
        updatedMatches: [],
        gamePatches: mergeGamePatches(gamePatches),
        commands,
        nextGameId: null,
        wakeBot: false,
        schedulePassedGameId: null,
      };
    }
    // Série encerrada pelos jogos e uma correção a deixou indefinida
    // (ex.: Md3 2–0 → 1–1): mesmo tratamento do passo 6c.
    if (!confirmCascade) {
      return {
        ok: false,
        code: "CASCADE_CONFLICT",
        error:
          "A correção deixa a série indefinida, mas ela já está encerrada. Confirme para reabrir a série (e desfazer a cascata).",
      };
    }
    // Confirmado: reverte a série (cascata como no "Reverter") e recalcula
    // como série em andamento (reabre `NOT_NEEDED`, ativa o próximo jogo).
    const reverted = computeMatchRevertMutation(
      state.tournamentStatus,
      state.matches,
      { matchId, confirmCascade: true },
    );
    if (!reverted.ok) return reverted;
    const reopened = planSeriesFromGames(
      {
        tournamentStatus: reverted.tournamentStatus,
        matches: mergeUpdatedMatches(state.matches, reverted.updatedMatches),
        games: state.games,
      },
      matchId,
      now,
      { ...options, confirmCascade: true },
    );
    if (!reopened.ok) return reopened;
    const allUpdated = new Map<string, MatchDTO>();
    for (const m of reverted.updatedMatches) allUpdated.set(m.id, m);
    for (const m of reopened.updatedMatches) allUpdated.set(m.id, m);
    return {
      ...reopened,
      kind: "SERIES_REOPENED",
      seriesChanged: true,
      updatedMatches: Array.from(allUpdated.values()),
      tournamentStatus: reverted.writesTournamentStatus
        ? reverted.tournamentStatus
        : reopened.tournamentStatus,
      writesTournamentStatus:
        reverted.writesTournamentStatus || reopened.writesTournamentStatus,
      gamePatches: mergeGamePatches([...gamePatches, ...reopened.gamePatches]),
      commands: [...commands, ...reopened.commands],
    };
  }

  // Passo 7: reabre linhas que voltaram a ser necessárias. `SUPERSEDED` (sala
  // cancelada ao desfazer um W.O. anterior) só reabre quando o jogo anterior
  // voltar a terminar — até lá o bot já consumiu o `CANCEL` daquela sala.
  for (const g of games) {
    if (
      g.status !== "CANCELLED" ||
      g.statusReason === null ||
      !REOPENABLE_REASONS.has(g.statusReason)
    ) {
      continue;
    }
    if (g.statusReason === GAME_REASON_SUPERSEDED) {
      const previous = games.find((p) => p.gameNumber === g.gameNumber - 1);
      if (previous && !isGameFinished(previous)) continue;
    }
    gamePatches.push(reopenPatch(g));
    wakeBot = true;
  }

  // §7: ativa o próximo jogo conforme o modo dele.
  const afterReopen = applyGamePatches(games, gamePatches);
  const activation = planNextGameActivation(afterReopen, now, seriesBotEnabled);
  if (activation.patch) {
    gamePatches.push(activation.patch);
    nextGameId = activation.nextGameId;
    if (activation.nextGameId) wakeBot = true;
    if (activation.schedulePassed)
      schedulePassedGameId = activation.patch.gameId;
  }

  const anyGameLive = games.some(
    (g) => g.status === "IN_PROGRESS" || g.status === "RESULT_PENDING",
  );
  const status: MatchDTO["status"] =
    score.finishedGameIds.length > 0 || anyGameLive
      ? "LIVE"
      : match.status === "LIVE"
        ? "READY"
        : match.status;

  const updated: MatchDTO = {
    ...match,
    scoreTeamA: score.scoreTeamA,
    scoreTeamB: score.scoreTeamB,
    killsTeamA: score.killsTeamA,
    killsTeamB: score.killsTeamB,
    isWalkover: false,
    winnerTeamId: null,
    loserTeamId: null,
    finishedAt: null,
    status,
  };
  const changed = matchRowChanged(match, updated);

  return {
    ...base,
    kind: "IN_PROGRESS",
    seriesChanged: changed,
    updatedMatches: changed ? [updated] : [],
    gamePatches: mergeGamePatches(gamePatches),
    commands,
    nextGameId,
    wakeBot,
    schedulePassedGameId,
  };
}

// ---------------------------------------------------------------------------
// Desfazer W.O. de um jogo (§6.3 revertGameWalkoverAction)
// ---------------------------------------------------------------------------

export type RevertGameWalkoverMode = "REPLAY" | "VOID";

export interface RevertGameWalkoverSuccess {
  ok: true;
  matchId: string;
  /** Partidas alteradas (reversão da série + placar parcial). */
  updatedMatches: MatchDTO[];
  tournamentStatus: TournamentStatus;
  writesTournamentStatus: boolean;
  gamePatches: SeriesGamePatch[];
  commands: SeriesBotCommand[];
  wakeBot: boolean;
  /** Série estava finalizada e foi revertida. */
  seriesReverted: boolean;
}

export type RevertGameWalkoverOutcome =
  RevertGameWalkoverSuccess | MatchMutationFailure;

export function planRevertGameWalkover(
  state: SeriesState,
  input: {
    gameId: string;
    mode: RevertGameWalkoverMode;
    confirmCascade: boolean;
  },
  now: number,
): RevertGameWalkoverOutcome {
  const game = state.games.find((g) => g.id === input.gameId);
  if (!game) {
    return { ok: false, code: "NOT_FOUND", error: "Jogo não encontrado." };
  }
  // 1. Só jogos FINISHED com W.O.
  if (!isGameFinished(game) || !game.isWalkover) {
    return {
      ok: false,
      code: "GAME_NOT_WALKOVER",
      error: "Só é possível desfazer o W.O. de um jogo finalizado por W.O.",
    };
  }

  const match = state.matches.find((m) => m.id === game.matchId);
  if (!match) {
    return { ok: false, code: "NOT_FOUND", error: "Partida não encontrada." };
  }

  const seriesGames = state.games.filter((g) => g.matchId === game.matchId);
  const later = seriesGames.filter((g) => g.gameNumber > game.gameNumber);

  // 2. Jogos posteriores já iniciados bloqueiam.
  if (later.some((g) => STARTED_STATUSES.has(g.status))) {
    return {
      ok: false,
      code: "LATER_GAMES_STARTED",
      error: "Desfaça ou corrija primeiro os jogos seguintes da série.",
    };
  }

  const gamePatches: SeriesGamePatch[] = [];
  const commands: SeriesBotCommand[] = [];

  for (const g of later) {
    if (LOBBY_OPEN_STATUSES.has(g.status)) {
      gamePatches.push({
        gameId: g.id,
        status: "CANCELLED",
        statusReason: GAME_REASON_SUPERSEDED,
      });
      commands.push({ gameId: g.id, command: "CANCEL" });
    } else if (g.status === "SCHEDULED" && g.lobbyRequestedAt !== null) {
      // Ativação feita pelo fim do jogo revertido: desfaz para reativar quando
      // o jogo voltar a terminar (modo e horário AT_TIME preservados).
      if (g.scheduleMode === "AFTER_PREVIOUS") {
        gamePatches.push({
          gameId: g.id,
          scheduledAt: null,
          lobbyRequestedAt: null,
          statusReason: null,
        });
      } else if (g.statusReason === GAME_REASON_SCHEDULE_PASSED) {
        gamePatches.push({
          gameId: g.id,
          lobbyRequestedAt: null,
          statusReason: null,
        });
      }
    }
  }

  // 3. Série já finalizada → mesmo fluxo do botão "Reverter".
  let matches = state.matches;
  let tournamentStatus = state.tournamentStatus;
  let writesTournamentStatus = false;
  const revertedMatches: MatchDTO[] = [];
  const seriesReverted = match.status === "FINISHED";
  if (seriesReverted) {
    const reverted = computeMatchRevertMutation(tournamentStatus, matches, {
      matchId: match.id,
      confirmCascade: input.confirmCascade,
    });
    if (!reverted.ok) return reverted;
    matches = mergeUpdatedMatches(matches, reverted.updatedMatches);
    tournamentStatus = reverted.tournamentStatus;
    writesTournamentStatus = reverted.writesTournamentStatus;
    revertedMatches.push(...reverted.updatedMatches);
  }

  // 4–5. Limpa o resultado do jogo e aplica o modo.
  gamePatches.push(
    input.mode === "REPLAY"
      ? {
          gameId: game.id,
          clearResult: true,
          resetLobby: true,
          status: "SCHEDULED",
          statusReason: null,
          lobbyRequestedAt: now,
        }
      : {
          gameId: game.id,
          clearResult: true,
          resetLobby: true,
          status: "CANCELLED",
          statusReason: GAME_REASON_WALKOVER_REVERTED,
          lobbyRequestedAt: null,
        },
  );

  // 6. Recalcula a série com os jogos atualizados.
  const nextGames = applyGamePatches(state.games, gamePatches);
  const series = planSeriesFromGames(
    { tournamentStatus, matches, games: nextGames },
    match.id,
    now,
    { confirmCascade: input.confirmCascade },
  );
  if (!series.ok) return series;

  const allUpdated = new Map<string, MatchDTO>();
  for (const m of revertedMatches) allUpdated.set(m.id, m);
  for (const m of series.updatedMatches) allUpdated.set(m.id, m);

  return {
    ok: true,
    matchId: match.id,
    updatedMatches: Array.from(allUpdated.values()),
    tournamentStatus: series.writesTournamentStatus
      ? series.tournamentStatus
      : tournamentStatus,
    writesTournamentStatus:
      writesTournamentStatus || series.writesTournamentStatus,
    gamePatches: mergeGamePatches([...gamePatches, ...series.gamePatches]),
    commands: [...commands, ...series.commands],
    wakeBot: input.mode === "REPLAY" || series.wakeBot,
    seriesReverted,
  };
}
