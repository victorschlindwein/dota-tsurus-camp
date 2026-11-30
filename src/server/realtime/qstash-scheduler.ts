import { and, eq } from "drizzle-orm";
import { Client, Receiver } from "@upstash/qstash";
import { db } from "../db/client.ts";
import { draftSessions } from "../db/schema.ts";

export const DRAFT_TIMEOUT_PATH = "/api/internal/draft/timeout";

const globalForQstash = globalThis as typeof globalThis & {
  __tsurusWarnedMissingQstash?: boolean;
  __tsurusQstashClient?: {
    cacheKey: string;
    client: Client;
  };
};

function warnMissingQstashOnce(): void {
  if (!globalForQstash.__tsurusWarnedMissingQstash) {
    globalForQstash.__tsurusWarnedMissingQstash = true;
    console.warn(
      "[qstash-scheduler] QSTASH_TOKEN ou NEXT_PUBLIC_APP_URL não configurado; agendamentos de auto-pick QStash desativados neste ambiente.",
    );
  }
}

export function calculateQstashDelaySeconds(
  turnEndsAt: number,
  now: number = Date.now(),
): number {
  return Math.max(1, Math.ceil((turnEndsAt - now) / 1000));
}

export function resolveQstashTimeoutUrl(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const appUrl = env.NEXT_PUBLIC_APP_URL?.trim();
  if (!appUrl) return null;
  return `${appUrl.replace(/\/+$/, "")}${DRAFT_TIMEOUT_PATH}`;
}

export function getQstashClient(
  env: Record<string, string | undefined> = process.env,
): Client | null {
  const token = env.QSTASH_TOKEN?.trim();
  if (!token) {
    return null;
  }

  const baseUrl = env.QSTASH_URL?.trim() || undefined;
  const cacheKey = `${baseUrl ?? "default"}::${token}`;
  if (globalForQstash.__tsurusQstashClient?.cacheKey === cacheKey) {
    return globalForQstash.__tsurusQstashClient.client;
  }

  const client = new Client({
    token,
    ...(baseUrl ? { baseUrl } : {}),
  });
  globalForQstash.__tsurusQstashClient = { cacheKey, client };
  return client;
}

export async function cancelDraftTimeout(
  messageId: string | null | undefined,
): Promise<void> {
  if (!messageId || messageId.trim().length === 0) {
    return;
  }

  const client = getQstashClient();
  if (!client) {
    return;
  }

  try {
    await client.messages.delete(messageId);
  } catch (error) {
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? (error as { status?: unknown }).status
        : undefined;
    if (status === 404) {
      return;
    }
    console.warn(
      `[qstash-scheduler] Best-effort cancel failed for messageId=${messageId}:`,
      error,
    );
  }
}

export interface ScheduleDraftTimeoutParams {
  tournamentId: string;
  expectedPickIndex: number;
  expectedVersion: number;
  turnEndsAt: number;
  previousMessageId?: string | null;
}

/**
 * Schedules an idempotent draft turn timeout callback via Upstash QStash.
 * Returns the scheduled `messageId`, or `null` if QStash is not configured or fails.
 */
export async function scheduleDraftTimeout(
  params: ScheduleDraftTimeoutParams,
): Promise<string | null> {
  if (params.previousMessageId) {
    await cancelDraftTimeout(params.previousMessageId);
  }

  const client = getQstashClient();
  const targetUrl = resolveQstashTimeoutUrl();

  if (!client || !targetUrl) {
    warnMissingQstashOnce();
    return null;
  }

  const delay = calculateQstashDelaySeconds(params.turnEndsAt);

  try {
    const res = await client.publishJSON({
      url: targetUrl,
      delay,
      retries: 2,
      body: {
        tournamentId: params.tournamentId,
        expectedPickIndex: params.expectedPickIndex,
        expectedVersion: params.expectedVersion,
      },
    });
    return res.messageId ?? null;
  } catch (error) {
    console.error(
      `[qstash-scheduler] Failed to schedule timeout for tournament=${params.tournamentId} pickIndex=${params.expectedPickIndex}:`,
      error,
    );
    return null;
  }
}

export interface DraftScheduleTransitionInput {
  tournamentId: string;
  previousMessageId?: string | null;
  nextState: "ACTIVE" | "PAUSED" | "COMPLETED" | "PENDING";
  expectedPickIndex: number;
  expectedVersion: number;
  turnEndsAt: number | null;
}

/**
 * Cancels the previous QStash timeout (if any) and, if the session remains ACTIVE,
 * schedules the next timeout and persists `qstashScheduleMessageId` in `draft_sessions`.
 */
export async function applyDraftScheduleTransition(
  input: DraftScheduleTransitionInput,
): Promise<string | null> {
  if (input.previousMessageId) {
    await cancelDraftTimeout(input.previousMessageId);
  }

  if (input.nextState !== "ACTIVE" || input.turnEndsAt === null) {
    await db
      .update(draftSessions)
      .set({ qstashScheduleMessageId: null })
      .where(
        and(
          eq(draftSessions.tournamentId, input.tournamentId),
          eq(draftSessions.version, input.expectedVersion),
        ),
      );
    return null;
  }

  const nextMessageId = await scheduleDraftTimeout({
    tournamentId: input.tournamentId,
    expectedPickIndex: input.expectedPickIndex,
    expectedVersion: input.expectedVersion,
    turnEndsAt: input.turnEndsAt,
  });

  await db
    .update(draftSessions)
    .set({ qstashScheduleMessageId: nextMessageId })
    .where(
      and(
        eq(draftSessions.tournamentId, input.tournamentId),
        eq(draftSessions.version, input.expectedVersion),
      ),
    );

  return nextMessageId;
}

export interface VerifyQstashSignatureParams {
  signature: string | null | undefined;
  body: string;
  url?: string;
  env?: Record<string, string | undefined>;
}

/**
 * Verifies an incoming `Upstash-Signature` header using `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`.
 */
export async function verifyQstashSignature({
  signature,
  body,
  url,
  env = process.env,
}: VerifyQstashSignatureParams): Promise<boolean> {
  const sig = signature?.trim();
  if (!sig) {
    return false;
  }

  const currentSigningKey = env.QSTASH_CURRENT_SIGNING_KEY?.trim();
  const nextSigningKey = env.QSTASH_NEXT_SIGNING_KEY?.trim();
  if (!currentSigningKey || !nextSigningKey) {
    return false;
  }

  const resolvedUrl = url ?? resolveQstashTimeoutUrl(env) ?? undefined;
  const receiver = new Receiver({
    currentSigningKey,
    nextSigningKey,
    devMode: false,
  });

  try {
    const valid = await receiver.verify({
      signature: sig,
      body,
      ...(resolvedUrl ? { url: resolvedUrl } : {}),
    });
    return Boolean(valid);
  } catch {
    return false;
  }
}
