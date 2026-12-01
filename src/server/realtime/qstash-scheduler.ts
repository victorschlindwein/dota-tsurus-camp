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

export function normalizeBaseUrl(raw?: string): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(candidate)) {
      return null;
    }
    const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(
      candidate,
    );
    candidate = `${isLocalHost ? "http" : "https"}://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const cleanPath =
      parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

export function resolveQstashTimeoutUrl(
  env: Record<string, string | undefined> = process.env,
): string | null {
  let rawCandidates: Array<string | undefined>;

  if (env.VERCEL_ENV === "preview") {
    rawCandidates = [
      env.VERCEL_URL,
      env.VERCEL_BRANCH_URL,
      env.NEXT_PUBLIC_APP_URL,
    ];
  } else if (env.VERCEL_ENV === "production") {
    rawCandidates = [
      env.NEXT_PUBLIC_APP_URL,
      env.VERCEL_PROJECT_PRODUCTION_URL,
      env.VERCEL_URL,
    ];
  } else {
    rawCandidates = [env.NEXT_PUBLIC_APP_URL];
  }

  for (const candidate of rawCandidates) {
    const baseUrl = normalizeBaseUrl(candidate);
    if (baseUrl) {
      return `${baseUrl}${DRAFT_TIMEOUT_PATH}`;
    }
  }

  return null;
}

export function resolveQstashPublishHeaders(
  env: Record<string, string | undefined> = process.env,
): Record<string, string> | undefined {
  const secret = env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  if (!secret) {
    return undefined;
  }
  return { "x-vercel-protection-bypass": secret };
}

export function resolveQstashCandidateUrls(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const candidates = new Set<string>();
  let pathname = DRAFT_TIMEOUT_PATH;
  let search = "";
  let fallbackProto = "https";

  try {
    const parsedRequestUrl = new URL(request.url);
    if (parsedRequestUrl.pathname) {
      pathname = parsedRequestUrl.pathname;
    }
    search = parsedRequestUrl.search;
    fallbackProto = parsedRequestUrl.protocol.replace(":", "") || "https";
    candidates.add(`${parsedRequestUrl.origin}${pathname}${search}`);
    if (search) {
      candidates.add(`${parsedRequestUrl.origin}${pathname}`);
    }
  } catch {
    // Fallback to default DRAFT_TIMEOUT_PATH if request.url is malformed
  }

  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const proto = forwardedProto || fallbackProto || "https";

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = request.headers.get("host")?.split(",")[0]?.trim();

  for (const candidateHost of [forwardedHost, host]) {
    if (!candidateHost) continue;
    const base = normalizeBaseUrl(`${proto}://${candidateHost}`);
    if (base) {
      candidates.add(`${base}${pathname}${search}`);
      if (search) {
        candidates.add(`${base}${pathname}`);
      }
    }
  }

  const envTimeoutUrl = resolveQstashTimeoutUrl(env);
  if (envTimeoutUrl) {
    candidates.add(envTimeoutUrl);
  }

  return Array.from(candidates);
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
  const headers = resolveQstashPublishHeaders();

  try {
    const res = await client.publishJSON({
      url: targetUrl,
      delay,
      retries: 2,
      ...(headers ? { headers } : {}),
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
  candidateUrls?: string[];
  env?: Record<string, string | undefined>;
}

/**
 * Verifies an incoming `Upstash-Signature` header using `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`.
 */
export async function verifyQstashSignature({
  signature,
  body,
  url,
  candidateUrls,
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

  const receiver = new Receiver({
    currentSigningKey,
    nextSigningKey,
    devMode: false,
  });

  const uniqueUrls = Array.from(
    new Set(
      [url, ...(candidateUrls ?? []), resolveQstashTimeoutUrl(env)]
        .map((entry) => entry?.trim())
        .filter((entry): entry is string => Boolean(entry)),
    ),
  );

  if (uniqueUrls.length === 0) {
    try {
      const valid = await receiver.verify({
        signature: sig,
        body,
      });
      return Boolean(valid);
    } catch {
      return false;
    }
  }

  for (const candidateUrl of uniqueUrls) {
    try {
      const valid = await receiver.verify({
        signature: sig,
        body,
        url: candidateUrl,
      });
      if (valid) {
        return true;
      }
    } catch {
      // Try next candidate URL
    }
  }

  return false;
}
