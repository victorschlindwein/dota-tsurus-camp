/**
 * Textos e formatação dos jogos da série (Spec 09) — compartilhados entre o
 * painel do admin, os cards públicos e o Meu Portal. Módulo puro: pode ser
 * usado em Server e Client Components. Todos os horários passam por
 * `formatSaoPaulo` (horário de Brasília), nunca pelo fuso do navegador.
 */
import { BRASILIA_TIME_SUFFIX, formatSaoPaulo } from "@/lib/datetime";
import type {
  LobbyMemberState,
  LobbySide,
  MatchGameStatus,
} from "@/types/domain";
import type {
  MatchDTO,
  MatchGameAdminAlert,
  MatchGamePublicDTO,
  MatchNextGameDTO,
} from "@/types/realtime";

export type GameBadgeVariant =
  "muted" | "sky" | "gold" | "live" | "radiant" | "dire";

export const GAME_STATUS_LABEL: Record<MatchGameStatus, string> = {
  SCHEDULED: "Agendado",
  CREATING_LOBBY: "Criando sala",
  WAITING_PLAYERS: "Aguardando jogadores",
  WAITING_PDG: "Aguardando !pdg",
  COUNTDOWN: "Contagem",
  IN_PROGRESS: "Em jogo",
  RESULT_PENDING: "Aguardando resultado",
  FINISHED: "Finalizado",
  CANCELLED: "Cancelado",
  ERROR: "Erro",
};

const GAME_STATUS_VARIANT: Record<MatchGameStatus, GameBadgeVariant> = {
  SCHEDULED: "muted",
  CREATING_LOBBY: "sky",
  WAITING_PLAYERS: "gold",
  WAITING_PDG: "gold",
  COUNTDOWN: "gold",
  IN_PROGRESS: "live",
  RESULT_PENDING: "sky",
  FINISHED: "radiant",
  CANCELLED: "muted",
  ERROR: "dire",
};

export function gameStatusBadge(
  game: Pick<MatchGamePublicDTO, "status" | "isWalkover" | "statusReason">,
): { label: string; variant: GameBadgeVariant } {
  if (game.status === "FINISHED" && game.isWalkover) {
    return { label: "Finalizado por W.O.", variant: "dire" };
  }
  if (game.status === "CANCELLED" && game.statusReason === "NOT_NEEDED") {
    return { label: "Não necessário", variant: "muted" };
  }
  return {
    label: GAME_STATUS_LABEL[game.status],
    variant: GAME_STATUS_VARIANT[game.status],
  };
}

/** Estados com sala aberta no Dota (mesmo conjunto do servidor). */
export const LOBBY_OPEN_GAME_STATUSES: ReadonlySet<MatchGameStatus> = new Set([
  "CREATING_LOBBY",
  "WAITING_PLAYERS",
  "WAITING_PDG",
  "COUNTDOWN",
]);

/** Estados em que o jogo está "vivo" (sala aberta, em jogo ou aguardando resultado). */
export const ACTIVE_GAME_STATUSES: ReadonlySet<MatchGameStatus> = new Set([
  "CREATING_LOBBY",
  "WAITING_PLAYERS",
  "WAITING_PDG",
  "COUNTDOWN",
  "IN_PROGRESS",
  "RESULT_PENDING",
]);

const WO_BLOCKED_REASON_LABEL: Record<string, string> = {
  STEAM_DISCONNECTED: "o bot perdeu a conexão com a Steam",
  GC_UNAVAILABLE: "o Dota 2 ficou fora do ar para o bot",
  BOT_RESTARTED: "o bot reiniciou",
  INVITE_FAILED: "um convite não foi aceito pelo Dota 2",
  LOBBY_LOST: "a sala foi perdida",
};

const STATUS_REASON_LABEL: Record<string, string> = {
  NOT_NEEDED: "Não foi necessário: a série já foi decidida.",
  SUPERSEDED: "Sala fechada; o jogo volta se a série precisar dele.",
  MANUAL_RESULT: "O resultado da série foi lançado manualmente.",
  NO_SHOW_BOTH: "Nenhum dos times completou a sala no prazo.",
  ADMIN_CANCELLED: "Cancelado pelo administrador.",
  WALKOVER_REVERTED: "W.O. desfeito: jogo anulado.",
  SCHEDULE_PASSED:
    "O horário marcado já tinha passado quando o jogo anterior terminou.",
  STEAM_MISSING:
    "A sala não foi criada: há jogador com Steam pendente ou time sem 5 jogadores.",
  LOBBY_CREATE_FAILED: "O bot não conseguiu criar a sala.",
  LAUNCH_FAILED: "O bot não conseguiu iniciar a partida.",
  NOT_SCORED:
    "A partida não valeu (servidor caiu ou alguém abandonou logo no começo).",
  RESULT_UNAVAILABLE: "Não foi possível buscar o resultado da partida.",
  MATCH_ID_UNKNOWN: "O número da partida no Dota não é conhecido.",
  GC_UNAVAILABLE: "O Dota 2 estava fora do ar para o bot.",
};

export function woBlockedReasonLabel(reason: string | null): string {
  if (!reason) return "instabilidade do bot";
  const key = reason.replace(/^WO_BLOCKED_/, "");
  return WO_BLOCKED_REASON_LABEL[key] ?? "instabilidade do bot";
}

/** Motivo do estado em linguagem simples; `null` quando não há o que mostrar. */
export function describeStatusReason(reason: string | null): string | null {
  if (!reason) return null;
  if (reason.startsWith("WO_BLOCKED")) {
    return `W.O. automático bloqueado: ${woBlockedReasonLabel(reason)}.`;
  }
  return STATUS_REASON_LABEL[reason] ?? null;
}

export const ADMIN_ALERT_LABEL: Record<MatchGameAdminAlert, string> = {
  NO_SHOW_BOTH:
    "Nenhum dos times completou a sala no prazo. Decida: reagendar, criar a sala de novo ou lançar o resultado.",
  WO_BLOCKED:
    "O prazo acabou com time incompleto, mas o W.O. automático foi bloqueado por instabilidade do bot. A sala segue aberta: decida manualmente.",
  TEAMS_WITHOUT_PDG:
    "Os dois times estão completos, mas os capitães ainda não deram !pdg.",
  SCHEDULE_PASSED:
    "O horário marcado deste jogo já tinha passado quando o anterior terminou; a sala foi criada na hora.",
  PREVIOUS_GAME_PENDING:
    "Chegou a hora deste jogo, mas o jogo anterior ainda não terminou. Reagende se precisar.",
};

export const LOBBY_MEMBER_STATE_LABEL: Record<LobbyMemberState, string> = {
  OK: "Na sala, lado certo",
  INVITED: "Convidado",
  NOT_INVITED: "Sem convite",
  IN_LOBBY_UNASSIGNED: "Na sala, sem lado",
  WRONG_SIDE: "Lado errado",
  LEFT: "Saiu da sala",
};

export const LOBBY_SIDE_LABEL: Record<LobbySide, string> = {
  RADIANT: "Radiant",
  DIRE: "Dire",
};

export function oppositeSide(side: LobbySide): LobbySide {
  return side === "RADIANT" ? "DIRE" : "RADIANT";
}

/** Lado da sala de um time (o time A fica em `teamALobbySide`). */
export function lobbySideForTeam(
  game: Pick<MatchGamePublicDTO, "teamALobbySide"> | null | undefined,
  isTeamA: boolean,
): LobbySide {
  const sideA = game?.teamALobbySide ?? "RADIANT";
  return isTeamA ? sideA : oppositeSide(sideA);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * "hoje, 20:00", "amanhã, 20:00" ou "sáb., 12/12/2026 20:00" (Brasília).
 * Depende do relógio: use `suppressHydrationWarning` em Client Components.
 */
export function formatGameWhen(epochMs: number, now = Date.now()): string {
  const day = formatSaoPaulo(epochMs, "date");
  const time = formatSaoPaulo(epochMs, "time");
  if (day === formatSaoPaulo(now, "date")) return `hoje, ${time}`;
  if (day === formatSaoPaulo(now + DAY_MS, "date")) return `amanhã, ${time}`;
  if (day === formatSaoPaulo(now - DAY_MS, "date")) return `ontem, ${time}`;
  return formatSaoPaulo(epochMs, "long");
}

/** Horário de um jogo ("hoje, 20:00 (horário de Brasília)" ou "logo após o jogo 1"). */
export function describeGameSchedule(
  game: Pick<MatchNextGameDTO, "gameNumber" | "scheduleMode" | "scheduledAt">,
  now = Date.now(),
): string {
  if (game.scheduleMode === "AFTER_PREVIOUS" && game.gameNumber > 1) {
    const base = `logo após o jogo ${game.gameNumber - 1}`;
    return game.scheduledAt !== null
      ? `${base} (${formatSaoPaulo(game.scheduledAt, "time")})`
      : base;
  }
  if (game.scheduledAt === null) return "horário a definir";
  return `${formatGameWhen(game.scheduledAt, now)} ${BRASILIA_TIME_SUFFIX}`;
}

/** D13: série com resultado manual — a lista de jogos fica escondida. */
export function isSeriesManualResult(match: Pick<MatchDTO, "games">): boolean {
  return (match.games ?? []).some(
    (g) => g.status === "CANCELLED" && g.statusReason === "MANUAL_RESULT",
  );
}

/** Estado ao vivo resumido da série (jogo com sala aberta, em jogo etc.). */
export function describeSeriesLiveState(
  games: ReadonlyArray<MatchGamePublicDTO>,
): { label: string; variant: GameBadgeVariant } | null {
  const active = games.find((g) => ACTIVE_GAME_STATUSES.has(g.status));
  if (!active) return null;
  const n = active.gameNumber;
  switch (active.status) {
    case "CREATING_LOBBY":
      return { label: `Criando a sala — Jogo ${n}`, variant: "sky" };
    case "WAITING_PLAYERS":
    case "WAITING_PDG":
      return { label: `Sala aberta — Jogo ${n}`, variant: "gold" };
    case "COUNTDOWN":
      return { label: `Começando — Jogo ${n}`, variant: "gold" };
    case "IN_PROGRESS":
      return { label: `Em jogo — Jogo ${n}`, variant: "live" };
    case "RESULT_PENDING":
      return { label: `Aguardando resultado — Jogo ${n}`, variant: "sky" };
    default:
      return null;
  }
}

export function openDotaMatchUrl(dotaMatchId: string): string {
  return `https://www.opendota.com/matches/${encodeURIComponent(dotaMatchId)}`;
}

export function dotabuffMatchUrl(dotaMatchId: string): string {
  return `https://www.dotabuff.com/matches/${encodeURIComponent(dotaMatchId)}`;
}

export function formatDuration(seconds: number | null): string | null {
  if (seconds === null) return null;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** "mm:ss" (ou "h:mm:ss") de um intervalo restante. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mmss = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return h > 0 ? `${h}:${mmss}` : mmss;
}

// ---------------------------------------------------------------------------
// Erros das ações do admin → mensagens amigáveis
// ---------------------------------------------------------------------------

const ACTION_ERROR_MESSAGES: Record<string, string> = {
  SCHEDULE_ORDER:
    "Os horários precisam seguir a ordem dos jogos: cada jogo depois do anterior.",
  SCHEDULE_TOO_SOON:
    'Com o bot de sala, o horário precisa de antecedência mínima. Para jogar agora, use "Criar sala agora".',
  FIRST_GAME_REQUIRES_TIME: "O jogo 1 precisa de data e horário.",
  GAME_TIME_REQUIRED:
    "Informe a data e o horário dos jogos marcados em data específica.",
  LOBBY_ACTIVE: "Este jogo está com a sala aberta. Cancele a sala antes.",
  GAME_ALREADY_STARTED: "Este jogo já foi disputado e não pode ser reagendado.",
  GAME_NOT_NEEDED: "Este jogo não é mais necessário nesta série.",
  BOT_OFFLINE:
    "O bot está desligado agora. Tente de novo quando ele aparecer como online.",
  BOT_DISABLED:
    'O bot de sala está desligado nesta série. Ligue "Usar bot de sala" no agendamento.',
  SERIES_FINISHED: "A série já foi encerrada.",
  INVALID_GAME_STATE:
    "Essa ação não está disponível na situação atual do jogo.",
  DUPLICATE_MATCH_ID: "Esse número de partida já está ligado a outro jogo.",
  LATER_GAMES_STARTED:
    "Os jogos seguintes da série já começaram. Desfaça ou corrija primeiro os jogos seguintes.",
  GAME_NOT_WALKOVER: "Este jogo não foi decidido por W.O.",
  CASCADE_CONFLICT:
    "O resultado dos jogos é diferente do placar já registrado na série.",
  CASCADE_CONFIRMATION_REQUIRED:
    "Essa mudança afeta partidas seguintes do chaveamento.",
  INVALID_DATE: "Data ou horário inválido. Confira o dia e a hora.",
  PREVIOUS_GAME_PENDING:
    "A sala só pode ser criada depois que o jogo anterior terminar.",
  GAME_VERSION_CONFLICT:
    "O bot acabou de atualizar este jogo. Confira o painel e tente de novo.",
  TEAMS_NOT_DEFINED: "Os dois times precisam estar definidos.",
  NOT_FOUND: "Não encontramos este jogo. Atualize a página.",
};

/** Códigos cujo texto do servidor já é amigável e traz detalhes (nº do jogo etc.). */
const SERVER_TEXT_PREFERRED = new Set([
  "SCHEDULE_ORDER",
  "SCHEDULE_TOO_SOON",
  "GAME_TIME_REQUIRED",
  "LOBBY_ACTIVE",
  "GAME_ALREADY_STARTED",
  "GAME_NOT_NEEDED",
  "BOT_OFFLINE",
  "INVALID_GAME_STATE",
  "VALIDATION_ERROR",
]);

export function friendlyActionError(res: {
  code: string;
  error: string;
}): string {
  if (SERVER_TEXT_PREFERRED.has(res.code) && res.error) return res.error;
  return ACTION_ERROR_MESSAGES[res.code] ?? res.error ?? "Algo deu errado.";
}

/** A ação pede confirmação de cascata (mesmo fluxo do botão "Reverter"). */
export function needsCascadeConfirmation(res: { code: string }): boolean {
  return (
    res.code === "CASCADE_CONFIRMATION_REQUIRED" ||
    res.code === "CASCADE_CONFLICT"
  );
}
