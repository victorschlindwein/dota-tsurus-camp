export {};

declare global {
  namespace NodeJS {
    interface ProcessEnv {
      DATABASE_URL?: string;
      SESSION_SECRET?: string;
      TSURUS_ADMIN_KEY?: string;
      UPSTASH_REDIS_REST_URL?: string;
      UPSTASH_REDIS_REST_TOKEN?: string;
      UPSTASH_REDIS_KV_REST_API_URL?: string;
      UPSTASH_REDIS_KV_REST_API_TOKEN?: string;
      UPSTASH_REDIS_KV_REST_API_READ_ONLY_TOKEN?: string;
      QSTASH_URL?: string;
      QSTASH_TOKEN?: string;
      QSTASH_CURRENT_SIGNING_KEY?: string;
      QSTASH_NEXT_SIGNING_KEY?: string;
      STEAM_WEB_API_KEY?: string;
      /** Spec 09 — token Bearer do bot de sala para `/api/internal/bot/*`. */
      BOT_INTERNAL_TOKEN?: string;
      NEXT_PUBLIC_APP_URL?: string;
      SEED_ADMIN_USERNAME?: string;
      SEED_ADMIN_PASSWORD?: string;
      VERCEL_ENV?: "production" | "preview" | "development";
    }
  }
}
