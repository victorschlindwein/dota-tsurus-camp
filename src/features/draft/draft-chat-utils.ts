import { z } from "zod";

export const DRAFT_CHAT_MAX_LENGTH = 280;
export const DRAFT_CHAT_RATE_LIMIT_MS = 2000;
export const DRAFT_CHAT_HISTORY_LIMIT = 50;

function stripUnsafeControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 10) {
      out += "\n";
      continue;
    }
    if (code < 32 || (code >= 127 && code <= 159)) {
      continue;
    }
    out += input[i]!;
  }
  return out;
}

/**
 * Sanitizes chat input by normalizing line endings, removing control characters,
 * collapsing excessive blank lines, and trimming surrounding whitespace.
 */
export function sanitizeChatContent(raw: string): string {
  const normalizedNewlines = raw.replace(/\r\n?/g, "\n").replace(/\t/g, " ");
  const withoutControlChars = stripUnsafeControlChars(normalizedNewlines);
  return withoutControlChars.replace(/\n{2,}/g, "\n").trim();
}

export const draftChatMessageSchema = z.object({
  content: z
    .string()
    .transform((value) => sanitizeChatContent(value))
    .pipe(
      z
        .string()
        .min(1, "Digite uma mensagem antes de enviar.")
        .max(
          DRAFT_CHAT_MAX_LENGTH,
          `A mensagem deve ter no máximo ${DRAFT_CHAT_MAX_LENGTH} caracteres.`,
        ),
    ),
});

export interface RateLimitCheckResult {
  limited: boolean;
  retryAfterMs: number;
}

/**
 * Checks whether a user is still within the cooldown window based on their last message timestamp.
 */
export function isRateLimitedByTimestamp(
  lastMessageCreatedAtMs: number | null,
  nowMs: number = Date.now(),
  cooldownMs: number = DRAFT_CHAT_RATE_LIMIT_MS,
): RateLimitCheckResult {
  if (lastMessageCreatedAtMs === null) {
    return { limited: false, retryAfterMs: 0 };
  }

  const elapsedMs = Math.max(0, nowMs - lastMessageCreatedAtMs);
  if (elapsedMs >= cooldownMs) {
    return { limited: false, retryAfterMs: 0 };
  }

  return {
    limited: true,
    retryAfterMs: cooldownMs - elapsedMs,
  };
}
