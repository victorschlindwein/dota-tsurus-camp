import { Redis } from "@upstash/redis";
import type { TournamentLiveEvent } from "../../types/realtime.ts";

export const REDIS_EVENT_TTL_SECONDS = 86_400; // 24 hours
const REDIS_EVENT_LIST_MAX_ITEMS = 100;

const globalForRedis = globalThis as typeof globalThis & {
  __tsurusRedisClient?: {
    cacheKey: string;
    client: Redis;
  };
};

/**
 * Resolves the environment prefix for Upstash Redis keys (`VERCEL_ENV` with fallback to `NODE_ENV` or `"development"`).
 */
export function getRedisEnvPrefix(
  env: Record<string, string | undefined> = process.env,
): string {
  const vercelEnv = env.VERCEL_ENV?.trim();
  if (vercelEnv) return vercelEnv;
  const nodeEnv = env.NODE_ENV?.trim();
  if (nodeEnv) return nodeEnv;
  return "development";
}

export function buildTournamentLatestSeqKey(
  tournamentId: string,
  envPrefix: string = getRedisEnvPrefix(),
): string {
  return `${envPrefix}:tournament:${tournamentId}:latest_seq`;
}

export function buildTournamentEventsKey(
  tournamentId: string,
  envPrefix: string = getRedisEnvPrefix(),
): string {
  return `${envPrefix}:tournament:${tournamentId}:events`;
}

export function buildTournamentChatRateLimitKey(
  tournamentId: string,
  userId: string,
  envPrefix: string = getRedisEnvPrefix(),
): string {
  return `${envPrefix}:tournament:${tournamentId}:chat_rl:${userId}`;
}

function resolveRedisCredentials(
  env: Record<string, string | undefined> = process.env,
): { url: string; token: string } | null {
  const url =
    env.UPSTASH_REDIS_REST_URL?.trim() ||
    env.UPSTASH_REDIS_KV_REST_API_URL?.trim() ||
    "";
  const token =
    env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    env.UPSTASH_REDIS_KV_REST_API_TOKEN?.trim() ||
    "";

  if (!url || !token) {
    return null;
  }

  return { url, token };
}

/**
 * Returns a cached Upstash Redis REST client or `null` gracefully if env vars are not configured.
 */
export function getRedisClient(): Redis | null {
  const credentials = resolveRedisCredentials();
  if (!credentials) {
    return null;
  }

  const cacheKey = `${credentials.url}::${credentials.token}`;
  if (globalForRedis.__tsurusRedisClient?.cacheKey === cacheKey) {
    return globalForRedis.__tsurusRedisClient.client;
  }

  const client = new Redis({
    url: credentials.url,
    token: credentials.token,
  });

  globalForRedis.__tsurusRedisClient = { cacheKey, client };
  return client;
}

/**
 * Publishes an already-committed tournament event to Upstash Redis for cross-instance SSE sync.
 * Transient Redis errors are logged and swallowed so they never abort a committed Postgres mutation.
 */
export async function publishTournamentEvent(
  tournamentId: string,
  event: TournamentLiveEvent,
): Promise<void> {
  const client = getRedisClient();
  if (!client) return;

  const envPrefix = getRedisEnvPrefix();
  const latestSeqKey = buildTournamentLatestSeqKey(tournamentId, envPrefix);
  const eventsKey = buildTournamentEventsKey(tournamentId, envPrefix);

  try {
    const pipeline = client.pipeline();
    pipeline.set(latestSeqKey, event.seq, { ex: REDIS_EVENT_TTL_SECONDS });
    pipeline.lpush(eventsKey, JSON.stringify(event));
    pipeline.ltrim(eventsKey, 0, REDIS_EVENT_LIST_MAX_ITEMS - 1);
    pipeline.expire(eventsKey, REDIS_EVENT_TTL_SECONDS);
    await pipeline.exec();
  } catch (error) {
    console.error(
      `[redis-pubsub] Failed to publish tournament event seq=${event.seq} for tournament=${tournamentId}:`,
      error,
    );
  }
}

/**
 * Reads the latest event sequence number for a tournament from Upstash Redis.
 * Returns `null` if Redis is not configured, key is missing, or a transient error occurs.
 */
export async function getLatestTournamentSeqFromRedis(
  tournamentId: string,
): Promise<number | null> {
  const client = getRedisClient();
  if (!client) return null;

  const latestSeqKey = buildTournamentLatestSeqKey(tournamentId);
  try {
    const raw = await client.get<number | string | null>(latestSeqKey);
    if (raw === null || raw === undefined) {
      return null;
    }
    const parsed = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch (error) {
    console.error(
      `[redis-pubsub] Failed to read latest_seq for tournament=${tournamentId}:`,
      error,
    );
    return null;
  }
}

export type ChatRateLimitStatus =
  "ALLOWED" | "RATE_LIMITED" | "REDIS_UNAVAILABLE";

/**
 * Attempts to acquire a per-user chat rate-limit lock in Upstash Redis (`NX` + `EX`).
 * Returns `"REDIS_UNAVAILABLE"` on missing config or transient Redis errors so Postgres fallback can enforce the cooldown.
 */
export async function checkAndAcquireChatRateLimit(
  tournamentId: string,
  userId: string,
  cooldownSeconds = 2,
): Promise<ChatRateLimitStatus> {
  const client = getRedisClient();
  if (!client) return "REDIS_UNAVAILABLE";

  const key = buildTournamentChatRateLimitKey(tournamentId, userId);
  try {
    const result = await client.set(key, "1", {
      ex: cooldownSeconds,
      nx: true,
    });
    return result === "OK" ? "ALLOWED" : "RATE_LIMITED";
  } catch (error) {
    console.error(
      `[redis-pubsub] Failed to acquire chat rate limit for tournament=${tournamentId} user=${userId}:`,
      error,
    );
    return "REDIS_UNAVAILABLE";
  }
}
