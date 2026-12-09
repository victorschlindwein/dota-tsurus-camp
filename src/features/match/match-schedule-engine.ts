/**
 * Motor puro de agenda das séries (Spec 09 §6.3 / §7).
 *
 * Decide criação e reagendamento dos jogos (`match_games`) sem banco. As Server
 * Actions convertem a entrada `datetime-local` (horário de Brasília) para epoch
 * ms, chamam estas funções e persistem o plano.
 */
import {
  LOBBY_OPEN_STATUSES,
  isGameFinished,
  type MatchMutationFailure,
  type SeriesGame,
  type SeriesGamePatch,
} from "./match-series-engine.ts";
import type {
  MatchGameScheduleMode,
  MatchGameStatus,
  MatchStatus,
} from "../../types/domain.ts";
import type {
  MatchGameAdminAlert,
  MatchNextGameDTO,
} from "../../types/realtime.ts";

const MINUTE_MS = 60_000;

export interface ScheduleContext {
  now: number;
  /** A série usa o bot depois desta alteração. */
  botEnabled: boolean;
  /**
   * Antecedência mínima (min) para horários `AT_TIME` com bot: `leadMinutes`,
   * ou `leadMinutes + 10` quando não há Redis (poll ocioso de 10 min, §5.2).
   */
  minLeadMinutes: number;
  /** Bot online (heartbeat recente). Exigido para ativar sala imediata. */
  botOnline: boolean;
}

export interface ScheduleGameInput {
  gameNumber: number;
  mode: MatchGameScheduleMode;
  /** Epoch ms (já convertido de São Paulo para UTC); `null` em `AFTER_PREVIOUS`. */
  scheduledAt: number | null;
}

export interface NewMatchGame {
  gameNumber: number;
  scheduleMode: MatchGameScheduleMode;
  scheduledAt: number | null;
  botEnabled: boolean;
}

export interface SchedulePlan {
  ok: true;
  creates: NewMatchGame[];
  patches: SeriesGamePatch[];
  /** Novo `matches.scheduled_at` (horário do jogo 1). */
  matchScheduledAt: number | null;
  /** Gravar wake no Redis (há trabalho novo/antecipado para o bot). */
  wakeBot: boolean;
  /** Jogos ativados para sala imediata (`AFTER_PREVIOUS` com anterior finalizado). */
  activatedGameIds: string[];
}

export type ScheduleOutcome = SchedulePlan | MatchMutationFailure;

interface ScheduleShapeGame {
  gameNumber: number;
  scheduleMode: MatchGameScheduleMode;
  scheduledAt: number | null;
}

function fail(code: string, error: string): MatchMutationFailure {
  return { ok: false, code, error };
}

/** Número de linhas de jogo de uma série (Md1 = 1, Md2 = 2, Md3 = 3, Md5 = 5). */
export function gameCountForBestOf(bestOf: number): number {
  return Math.max(1, Math.trunc(bestOf));
}

/** Estados em que um jogo pode ser (re)agendado. */
export function checkGameReschedulable(
  game: Pick<SeriesGame, "status" | "statusReason" | "gameNumber">,
): MatchMutationFailure | null {
  if (LOBBY_OPEN_STATUSES.has(game.status) || game.status === "IN_PROGRESS") {
    return fail(
      "LOBBY_ACTIVE",
      `O jogo ${game.gameNumber} está com a sala aberta. Cancele a sala antes de reagendar.`,
    );
  }
  if (game.status === "RESULT_PENDING" || game.status === "FINISHED") {
    return fail(
      "GAME_ALREADY_STARTED",
      `O jogo ${game.gameNumber} já foi disputado e não pode ser reagendado.`,
    );
  }
  if (game.status === "CANCELLED" && game.statusReason === "NOT_NEEDED") {
    return fail(
      "GAME_NOT_NEEDED",
      `O jogo ${game.gameNumber} não é mais necessário nesta série.`,
    );
  }
  return null;
}

/**
 * "Criar sala agora" / "Recriar sala": todos os jogos anteriores da série
 * precisam estar `FINISHED` (com vencedor) — senão `PREVIOUS_GAME_PENDING`.
 */
export function checkPreviousGamesFinished(
  games: ReadonlyArray<SeriesGame>,
  gameNumber: number,
): MatchMutationFailure | null {
  const pending = games.some(
    (g) => g.gameNumber < gameNumber && !isGameFinished(g),
  );
  return pending
    ? fail(
        "PREVIOUS_GAME_PENDING",
        "A sala só pode ser criada depois que o jogo anterior terminar.",
      )
    : null;
}

/**
 * Regras de forma da agenda: jogo 1 `AT_TIME` com data; todo `AT_TIME` com data;
 * datas `AT_TIME` em ordem estritamente crescente pelo número do jogo.
 */
export function validateScheduleShape(
  games: ReadonlyArray<ScheduleShapeGame>,
): MatchMutationFailure | null {
  const sorted = [...games].sort((a, b) => a.gameNumber - b.gameNumber);
  let last: { gameNumber: number; at: number } | null = null;
  for (const g of sorted) {
    if (g.gameNumber === 1 && g.scheduleMode !== "AT_TIME") {
      return fail(
        "FIRST_GAME_REQUIRES_TIME",
        "O jogo 1 precisa de data e horário.",
      );
    }
    if (g.scheduleMode !== "AT_TIME") continue;
    if (g.scheduledAt === null) {
      return fail(
        g.gameNumber === 1 ? "FIRST_GAME_REQUIRES_TIME" : "GAME_TIME_REQUIRED",
        `Informe a data e o horário do jogo ${g.gameNumber}.`,
      );
    }
    if (last && g.scheduledAt <= last.at) {
      return fail(
        "SCHEDULE_ORDER",
        `O jogo ${g.gameNumber} precisa ser depois do jogo ${last.gameNumber}.`,
      );
    }
    last = { gameNumber: g.gameNumber, at: g.scheduledAt };
  }
  return null;
}

function checkLead(
  gameNumber: number,
  scheduledAt: number | null,
  ctx: ScheduleContext,
): MatchMutationFailure | null {
  if (!ctx.botEnabled || scheduledAt === null) return null;
  if (scheduledAt < ctx.now + ctx.minLeadMinutes * MINUTE_MS) {
    return fail(
      "SCHEDULE_TOO_SOON",
      `Com o bot de sala, o jogo ${gameNumber} precisa ser marcado com pelo menos ${ctx.minLeadMinutes} min de antecedência. Use "Criar sala agora" para jogar já.`,
    );
  }
  return null;
}

/**
 * Patch de (re)agendamento: grava modo/horário, limpa a sala e volta a
 * `SCHEDULED`. `AFTER_PREVIOUS` com o anterior já finalizado ativa na hora.
 */
function buildReschedulePatch(
  games: ReadonlyArray<SeriesGame>,
  game: SeriesGame,
  mode: MatchGameScheduleMode,
  scheduledAt: number | null,
  ctx: ScheduleContext,
  usesBot: boolean,
):
  | { ok: true; patch: SeriesGamePatch; activated: boolean }
  | MatchMutationFailure {
  const patch: SeriesGamePatch = {
    gameId: game.id,
    scheduleMode: mode,
    scheduledAt: mode === "AT_TIME" ? scheduledAt : null,
    lobbyRequestedAt: null,
    status: "SCHEDULED",
    statusReason: null,
    resetLobby: true,
  };

  if (mode === "AFTER_PREVIOUS") {
    const previous = games.find((g) => g.gameNumber === game.gameNumber - 1);
    if (previous && isGameFinished(previous)) {
      if (usesBot && !ctx.botOnline) {
        return fail(
          "BOT_OFFLINE",
          "O bot está offline: não dá para criar a sala do próximo jogo agora.",
        );
      }
      patch.scheduledAt = ctx.now;
      patch.lobbyRequestedAt = usesBot ? ctx.now : null;
      return { ok: true, patch, activated: usesBot };
    }
  }
  return { ok: true, patch, activated: false };
}

/**
 * `scheduleMatchAction`: na primeira vez cria todas as linhas possíveis da série;
 * depois aplica as regras de reagendamento a cada jogo alterado e liga/desliga o bot.
 */
export function planScheduleMatch(params: {
  bestOf: number;
  matchStatus: MatchStatus;
  teamsDefined: boolean;
  currentBotEnabled: boolean;
  existingGames: ReadonlyArray<SeriesGame>;
  games: ReadonlyArray<ScheduleGameInput>;
  ctx: ScheduleContext;
}): ScheduleOutcome {
  const { ctx } = params;
  if (!params.teamsDefined) {
    return fail(
      "TEAMS_NOT_DEFINED",
      "Os dois times precisam estar definidos para agendar a partida.",
    );
  }
  if (params.matchStatus === "FINISHED") {
    return fail("SERIES_FINISHED", "A série já foi encerrada.");
  }

  const count = gameCountForBestOf(params.bestOf);
  const inputByNumber = new Map<number, ScheduleGameInput>();
  for (const g of params.games) {
    if (
      !Number.isInteger(g.gameNumber) ||
      g.gameNumber < 1 ||
      g.gameNumber > count
    ) {
      return fail(
        "INVALID_GAME_NUMBER",
        `Jogo ${g.gameNumber} não existe numa série Md${params.bestOf}.`,
      );
    }
    if (inputByNumber.has(g.gameNumber)) {
      return fail(
        "INVALID_GAME_NUMBER",
        `Jogo ${g.gameNumber} informado mais de uma vez.`,
      );
    }
    inputByNumber.set(g.gameNumber, g);
  }

  // Primeira vez: cria todas as linhas possíveis.
  if (params.existingGames.length === 0) {
    const creates: NewMatchGame[] = [];
    for (let n = 1; n <= count; n++) {
      const input = inputByNumber.get(n);
      const mode: MatchGameScheduleMode = input?.mode ?? "AFTER_PREVIOUS";
      creates.push({
        gameNumber: n,
        scheduleMode: mode,
        scheduledAt: mode === "AT_TIME" ? (input?.scheduledAt ?? null) : null,
        botEnabled: ctx.botEnabled,
      });
    }
    const shapeError = validateScheduleShape(creates);
    if (shapeError) return shapeError;
    for (const c of creates) {
      const leadError = checkLead(c.gameNumber, c.scheduledAt, ctx);
      if (leadError) return leadError;
    }
    return {
      ok: true,
      creates,
      patches: [],
      matchScheduledAt: creates[0]?.scheduledAt ?? null,
      wakeBot: ctx.botEnabled,
      activatedGameIds: [],
    };
  }

  // Reagendamento / troca da chave do bot.
  const existing = [...params.existingGames].sort(
    (a, b) => a.gameNumber - b.gameNumber,
  );
  const togglingBot = ctx.botEnabled !== params.currentBotEnabled;
  if (togglingBot && !ctx.botEnabled) {
    const active = existing.find(
      (g) => LOBBY_OPEN_STATUSES.has(g.status) || g.status === "IN_PROGRESS",
    );
    if (active) {
      return fail(
        "LOBBY_ACTIVE",
        `O jogo ${active.gameNumber} está com a sala aberta. Cancele a sala antes de desligar o bot.`,
      );
    }
  }

  const patches: SeriesGamePatch[] = [];
  const activatedGameIds: string[] = [];
  const resulting: ScheduleShapeGame[] = [];
  const changedAtTime: ScheduleShapeGame[] = [];

  for (const game of existing) {
    const input = inputByNumber.get(game.gameNumber);
    const changed =
      input !== undefined &&
      (input.mode !== game.scheduleMode ||
        (input.mode === "AT_TIME" && input.scheduledAt !== game.scheduledAt));

    const editableBotFlag =
      !LOBBY_OPEN_STATUSES.has(game.status) &&
      game.status !== "IN_PROGRESS" &&
      game.status !== "RESULT_PENDING" &&
      game.status !== "FINISHED";
    const nextGameBot =
      togglingBot && editableBotFlag ? ctx.botEnabled : game.botEnabled;

    if (!changed || !input) {
      if (nextGameBot !== game.botEnabled) {
        patches.push({ gameId: game.id, botEnabled: nextGameBot });
      }
      resulting.push(game);
      continue;
    }

    const blocked = checkGameReschedulable(game);
    if (blocked) return blocked;

    const built = buildReschedulePatch(
      existing,
      game,
      input.mode,
      input.scheduledAt,
      ctx,
      ctx.botEnabled && nextGameBot,
    );
    if (!built.ok) return built;
    if (nextGameBot !== game.botEnabled) built.patch.botEnabled = nextGameBot;
    patches.push(built.patch);
    if (built.activated) activatedGameIds.push(game.id);

    const shape: ScheduleShapeGame = {
      gameNumber: game.gameNumber,
      scheduleMode: input.mode,
      scheduledAt: input.mode === "AT_TIME" ? input.scheduledAt : null,
    };
    resulting.push(shape);
    if (input.mode === "AT_TIME") changedAtTime.push(shape);
  }

  const shapeError = validateScheduleShape(resulting);
  if (shapeError) return shapeError;
  for (const g of changedAtTime) {
    const leadError = checkLead(g.gameNumber, g.scheduledAt, ctx);
    if (leadError) return leadError;
  }

  const game1 = resulting.find((g) => g.gameNumber === 1);
  return {
    ok: true,
    creates: [],
    patches,
    matchScheduledAt: game1?.scheduledAt ?? null,
    wakeBot:
      ctx.botEnabled &&
      (patches.some((p) => p.status !== undefined || p.botEnabled) ||
        activatedGameIds.length > 0),
    activatedGameIds,
  };
}

/** `scheduleMatchGameAction`: agenda/reagenda um jogo ainda não iniciado. */
export function planScheduleMatchGame(params: {
  matchStatus: MatchStatus;
  seriesBotEnabled: boolean;
  games: ReadonlyArray<SeriesGame>;
  gameId: string;
  mode: MatchGameScheduleMode;
  scheduledAt: number | null;
  ctx: ScheduleContext;
}): ScheduleOutcome {
  const { ctx } = params;
  const game = params.games.find((g) => g.id === params.gameId);
  if (!game) return fail("NOT_FOUND", "Jogo não encontrado.");
  if (params.matchStatus === "FINISHED") {
    return fail("SERIES_FINISHED", "A série já foi encerrada.");
  }
  const blocked = checkGameReschedulable(game);
  if (blocked) return blocked;

  const usesBot = params.seriesBotEnabled && game.botEnabled;
  const built = buildReschedulePatch(
    params.games,
    game,
    params.mode,
    params.scheduledAt,
    ctx,
    usesBot,
  );
  if (!built.ok) return built;

  const resulting: ScheduleShapeGame[] = params.games.map((g) =>
    g.id === game.id
      ? {
          gameNumber: g.gameNumber,
          scheduleMode: params.mode,
          scheduledAt: params.mode === "AT_TIME" ? params.scheduledAt : null,
        }
      : g,
  );
  const shapeError = validateScheduleShape(resulting);
  if (shapeError) return shapeError;
  if (params.mode === "AT_TIME") {
    const leadError = checkLead(game.gameNumber, params.scheduledAt, {
      ...ctx,
      botEnabled: usesBot,
    });
    if (leadError) return leadError;
  }

  const game1 = resulting.find((g) => g.gameNumber === 1);
  return {
    ok: true,
    creates: [],
    patches: [built.patch],
    matchScheduledAt: game1?.scheduledAt ?? null,
    wakeBot: usesBot,
    activatedGameIds: built.activated ? [game.id] : [],
  };
}

// ---------------------------------------------------------------------------
// Derivações para os DTOs (alertas do admin e "próximo jogo")
// ---------------------------------------------------------------------------

export interface GameAlertInput {
  gameNumber: number;
  status: MatchGameStatus;
  statusReason: string | null;
  scheduledAt: number | null;
  lobbyRequestedAt: number | null;
  noShowAlertedAt: number | null;
  botEnabled: boolean;
}

const FINAL_STATUSES: ReadonlySet<MatchGameStatus> = new Set([
  "FINISHED",
  "CANCELLED",
]);

/** Alerta do painel do admin para um jogo (§3.5 `adminAlert`). */
export function deriveGameAdminAlert(
  game: GameAlertInput,
  series: ReadonlyArray<Pick<GameAlertInput, "gameNumber" | "status">>,
  ctx: { now: number; leadMinutes: number; seriesBotEnabled: boolean },
): MatchGameAdminAlert | null {
  if (game.status === "CANCELLED" && game.statusReason === "NO_SHOW_BOTH") {
    return "NO_SHOW_BOTH";
  }
  if (FINAL_STATUSES.has(game.status)) return null;
  if (game.statusReason?.startsWith("WO_BLOCKED")) return "WO_BLOCKED";
  if (game.status === "WAITING_PDG" && game.noShowAlertedAt !== null) {
    return "TEAMS_WITHOUT_PDG";
  }
  if (game.statusReason === "SCHEDULE_PASSED") return "SCHEDULE_PASSED";
  if (
    game.status === "SCHEDULED" &&
    ctx.seriesBotEnabled &&
    game.botEnabled &&
    (game.lobbyRequestedAt !== null ||
      (game.scheduledAt !== null &&
        ctx.now >= game.scheduledAt - ctx.leadMinutes * MINUTE_MS)) &&
    series.some(
      (g) => g.gameNumber < game.gameNumber && g.status !== "FINISHED",
    )
  ) {
    return "PREVIOUS_GAME_PENDING";
  }
  return null;
}

/** Primeiro jogo não final da série; `null` com a série encerrada. */
export function computeNextGame(
  games: ReadonlyArray<
    Pick<GameAlertInput, "gameNumber" | "status" | "scheduledAt"> & {
      scheduleMode: MatchGameScheduleMode;
    }
  >,
  matchStatus: MatchStatus,
): MatchNextGameDTO | null {
  if (matchStatus === "FINISHED") return null;
  const next = [...games]
    .sort((a, b) => a.gameNumber - b.gameNumber)
    .find((g) => !FINAL_STATUSES.has(g.status));
  if (!next) return null;
  return {
    gameNumber: next.gameNumber,
    scheduleMode: next.scheduleMode,
    scheduledAt: next.scheduledAt,
  };
}
