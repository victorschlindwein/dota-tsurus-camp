import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import * as schema from "./schema.ts";

export type DbClient = NeonDatabase<typeof schema>;
export type DbTransaction = Parameters<
  Parameters<DbClient["transaction"]>[0]
>[0];
export type DbExecutor = DbClient | DbTransaction;

const globalForDb = globalThis as typeof globalThis & {
  __tsurusPool?: Pool;
  __tsurusDb?: DbClient;
};

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Set DATABASE_URL in .env.local or environment variables.",
    );
  }
  return new Pool({ connectionString });
}

export function getPool(): Pool {
  if (!globalForDb.__tsurusPool) {
    globalForDb.__tsurusPool = createPool();
  }
  return globalForDb.__tsurusPool;
}

export function getDb(): DbClient {
  if (!globalForDb.__tsurusDb) {
    globalForDb.__tsurusDb = drizzle(getPool(), { schema });
  }
  return globalForDb.__tsurusDb;
}

export const db: DbClient = new Proxy({} as DbClient, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
