import "server-only";
import { db, type DbExecutor } from "@/server/db/client";
import { botAccounts } from "@/server/db/schema";
import { getRedisClient, getRedisEnvPrefix } from "./redis-pubsub";

/**
 * Sinais site ↔ bot de sala via Upstash Redis (Spec 09 §5.2).
 *
 * - Wake: `{env}:bot:wake` = 1 (EX 600) — o bot checa a cada 30s e, se presente,
 *   consulta o banco na hora.
 * - Heartbeat ocioso: `{env}:bot:heartbeat:<id>` (EX 180, renovado a cada 60s).
 *   Fallback: `bot_accounts.last_heartbeat_at` (gravado a cada 30s com jogo ativo).
 */

export const BOT_WAKE_TTL_SECONDS = 600;
/** Fallback de "online": heartbeat no banco há menos de 2 × 30s. */
export const BOT_DB_HEARTBEAT_ONLINE_MS = 60_000;

export function buildBotWakeKey(envPrefix: string = getRedisEnvPrefix()) {
  return `${envPrefix}:bot:wake`;
}

export function buildBotHeartbeatKey(
  accountId: string,
  envPrefix: string = getRedisEnvPrefix(),
) {
  return `${envPrefix}:bot:heartbeat:${accountId}`;
}

export function isRedisConfigured(): boolean {
  return getRedisClient() !== null;
}

/** Acorda o bot (falha de Redis é registrada e ignorada). */
export async function wakeBot(): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.set(buildBotWakeKey(), 1, { ex: BOT_WAKE_TTL_SECONDS });
  } catch (error) {
    console.error("[bot-signals] Failed to set bot wake key:", error);
  }
}

/** Ids de conta com heartbeat presente no Redis (`null` se o Redis falhar ou faltar). */
async function getRedisHeartbeats(
  accountIds: string[],
): Promise<Set<string> | null> {
  const client = getRedisClient();
  if (!client || accountIds.length === 0) return null;
  try {
    const values = await client.mget<(string | number | null)[]>(
      ...accountIds.map((id) => buildBotHeartbeatKey(id)),
    );
    const online = new Set<string>();
    accountIds.forEach((id, i) => {
      if (values[i] !== null && values[i] !== undefined) online.add(id);
    });
    return online;
  } catch (error) {
    console.error("[bot-signals] Failed to read bot heartbeats:", error);
    return null;
  }
}

export interface BotAccountOnlineRow {
  id: string;
  isEnabled: boolean;
  lastHeartbeatAt: Date | null;
}

/** Resolve "online" por conta: chave Redis, com fallback no heartbeat do banco. */
export async function resolveBotAccountsOnline(
  rows: ReadonlyArray<BotAccountOnlineRow>,
  now = Date.now(),
): Promise<Map<string, boolean>> {
  const redis = await getRedisHeartbeats(rows.map((r) => r.id));
  const result = new Map<string, boolean>();
  for (const row of rows) {
    const dbOnline =
      row.lastHeartbeatAt !== null &&
      now - row.lastHeartbeatAt.getTime() < BOT_DB_HEARTBEAT_ONLINE_MS;
    result.set(row.id, Boolean(redis?.has(row.id)) || dbOnline);
  }
  return result;
}

/** Há ao menos uma conta habilitada e online. */
export async function isAnyBotOnline(
  executor: DbExecutor = db,
): Promise<boolean> {
  const rows = await executor
    .select({
      id: botAccounts.id,
      isEnabled: botAccounts.isEnabled,
      lastHeartbeatAt: botAccounts.lastHeartbeatAt,
    })
    .from(botAccounts);
  const enabled = rows.filter((r) => r.isEnabled);
  if (enabled.length === 0) return false;
  const online = await resolveBotAccountsOnline(enabled);
  return enabled.some((r) => online.get(r.id));
}
