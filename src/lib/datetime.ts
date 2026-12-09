/**
 * Datas do agendamento (Spec 09 §3.1).
 *
 * - Persistência: sempre `timestamptz` (instante UTC); DTOs trafegam epoch ms.
 * - Entrada do admin (`<input type="datetime-local">`, `YYYY-MM-DDTHH:mm` sem fuso)
 *   é interpretada explicitamente em `America/Sao_Paulo`, nunca no fuso do processo
 *   (na Vercel o processo roda em UTC).
 * - O offset é descoberto via `Intl.DateTimeFormat` para o instante em questão,
 *   sem fixar `-03:00` (sobrevive a uma eventual volta do horário de verão).
 *
 * Módulo puro (sem `server-only`): pode ser usado em Server e Client Components.
 */

export const SAO_PAULO_TIME_ZONE = "America/Sao_Paulo";

/** Sufixo exibido nas telas de agendamento. */
export const BRASILIA_TIME_SUFFIX = "(horário de Brasília)";

const LOCAL_INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

const PARTS_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: SAO_PAULO_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getSaoPauloWallClock(epochMs: number): WallClock {
  const values: Record<string, number> = {};
  for (const part of PARTS_FORMATTER.formatToParts(new Date(epochMs))) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return {
    year: values.year ?? 0,
    month: values.month ?? 0,
    day: values.day ?? 0,
    hour: (values.hour ?? 0) % 24,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
  };
}

/** Offset (ms) de São Paulo em relação a UTC no instante informado (ex.: -3h). */
function getSaoPauloOffsetMs(epochMs: number): number {
  const wall = getSaoPauloWallClock(epochMs);
  const wallAsUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
  const truncated = epochMs - (((epochMs % 1000) + 1000) % 1000);
  return wallAsUtc - truncated;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Converte `YYYY-MM-DDTHH:mm` (horário de Brasília) para o instante UTC.
 *
 * @throws RangeError para formato inválido, data inexistente no calendário
 * (ex.: 2026-02-30) ou horário inexistente no fuso (lacuna de horário de verão).
 */
export function parseSaoPauloLocalToUtc(local: string): Date {
  const match = LOCAL_INPUT_RE.exec(local.trim());
  if (!match) {
    throw new RangeError(
      `Data/hora inválida: "${local}" (use o formato AAAA-MM-DDTHH:mm).`,
    );
  }
  const [, y, mo, d, h, mi] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);

  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(wallAsUtc);
  if (
    hour > 23 ||
    minute > 59 ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new RangeError(`Data/hora inexistente: "${local}".`);
  }

  // Duas passadas: o offset do palpite inicial pode diferir do offset real
  // perto de uma transição de horário de verão.
  let candidate = wallAsUtc - getSaoPauloOffsetMs(wallAsUtc);
  candidate = wallAsUtc - getSaoPauloOffsetMs(candidate);

  if (formatSaoPaulo(candidate, "input") !== local.trim()) {
    throw new RangeError(
      `Horário inexistente em ${SAO_PAULO_TIME_ZONE}: "${local}".`,
    );
  }
  return new Date(candidate);
}

export type SaoPauloFormatStyle =
  /** `YYYY-MM-DDTHH:mm` — valor para `<input type="datetime-local">`. */
  | "input"
  /** `12/12/2026 20:00` */
  | "datetime"
  /** `12/12 20:00` */
  | "short"
  /** `12/12 20:00:05` */
  | "short-seconds"
  /** `sáb., 12/12/2026 20:00` */
  | "long"
  /** `12/12/2026` */
  | "date"
  /** `20:00` */
  | "time";

const WEEKDAY_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  timeZone: SAO_PAULO_TIME_ZONE,
  weekday: "short",
});

/**
 * Formata um instante (epoch ms ou `Date`) no horário de Brasília.
 * Resultado determinístico (não depende do fuso do processo nem do navegador).
 */
export function formatSaoPaulo(
  value: number | Date,
  style: SaoPauloFormatStyle = "datetime",
): string {
  const epochMs = value instanceof Date ? value.getTime() : value;
  const w = getSaoPauloWallClock(epochMs);
  const date = `${pad2(w.day)}/${pad2(w.month)}/${w.year}`;
  const time = `${pad2(w.hour)}:${pad2(w.minute)}`;

  switch (style) {
    case "input":
      return `${w.year}-${pad2(w.month)}-${pad2(w.day)}T${time}`;
    case "short":
      return `${pad2(w.day)}/${pad2(w.month)} ${time}`;
    case "short-seconds":
      return `${pad2(w.day)}/${pad2(w.month)} ${time}:${pad2(w.second)}`;
    case "long":
      return `${WEEKDAY_FORMATTER.format(new Date(epochMs))}, ${date} ${time}`;
    case "date":
      return date;
    case "time":
      return time;
    case "datetime":
    default:
      return `${date} ${time}`;
  }
}
