import "server-only";
import crypto from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import {
  buildCanonicalSteamProfileUrl,
  trySteamId64ToAccountId,
} from "@/features/steam/steam-utils";
import { db } from "@/server/db/client";
import { sessions, teams, users } from "@/server/db/schema";
import type { UserRole } from "@/types/domain";

export const SESSION_COOKIE_NAME = "tsurus_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

export interface AuthSession {
  sessionId: string;
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  steamId64: string | null;
  steamAccountId32: number | null;
  steamProfileUrl: string | null;
  steamPersonaName: string | null;
  steamAvatarUrl: string | null;
  dotaRankTier: number | null;
  steamSyncedAt: number | null;
}

export type AuthCheckResult =
  | { ok: true; session: AuthSession }
  | { ok: false; code: "UNAUTHORIZED" | "FORBIDDEN"; error: string };

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Creates a persistent revocable session in Postgres and sets the `tsurus_session` HTTP-only cookie.
 */
export async function createSession(
  userId: string,
): Promise<{ sessionId: string; expiresAt: number }> {
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const sessionId = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);

  await db.insert(sessions).values({
    id: sessionId,
    userId,
    tokenHash,
    expiresAt,
    createdAt: now,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  return { sessionId, expiresAt };
}

/**
 * Revokes a session by explicit raw token or the current request's `tsurus_session` cookie.
 */
export async function revokeSession(tokenOrCurrent?: string): Promise<void> {
  const cookieStore = await cookies();
  const rawToken =
    tokenOrCurrent ?? cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (rawToken) {
    const tokenHash = hashSessionToken(rawToken);
    await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }

  if (!tokenOrCurrent) {
    cookieStore.delete(SESSION_COOKIE_NAME);
  }
}

/**
 * Revokes all active sessions for a user (e.g., on password reset or deactivation).
 */
export async function revokeAllUserSessions(userId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/**
 * Reads and validates the `tsurus_session` cookie against `sessions` and `users`.
 */
export async function getCurrentSession(): Promise<AuthSession | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken || rawToken.trim().length === 0) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();

  const [row] = await db
    .select({
      sessionId: sessions.id,
      userId: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
      mustChangePassword: users.mustChangePassword,
      steamId64: users.steamId64,
      steamAccountId32: users.steamAccountId32,
      steamProfileUrl: users.steamProfileUrl,
      steamPersonaName: users.steamPersonaName,
      steamAvatarUrl: users.steamAvatarUrl,
      dotaRankTier: users.dotaRankTier,
      steamSyncedAt: users.steamSyncedAt,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, now),
        eq(users.isActive, true),
      ),
    )
    .limit(1);

  if (!row) {
    return null;
  }

  const steamId64 = row.steamId64 ?? null;
  const steamAccountId32 =
    row.steamAccountId32 ??
    (steamId64 ? trySteamId64ToAccountId(steamId64) : null);
  const steamProfileUrl =
    row.steamProfileUrl ??
    (steamId64 ? buildCanonicalSteamProfileUrl(steamId64) : null);

  return {
    sessionId: row.sessionId,
    userId: row.userId,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    steamId64,
    steamAccountId32,
    steamProfileUrl,
    steamPersonaName: row.steamPersonaName ?? null,
    steamAvatarUrl: row.steamAvatarUrl ?? null,
    dotaRankTier: row.dotaRankTier ?? null,
    steamSyncedAt: row.steamSyncedAt ? row.steamSyncedAt.getTime() : null,
  };
}

/**
 * Validates that a user is authenticated and optionally holds one of the allowed roles.
 */
export async function requireAuth(
  allowedRoles?: readonly UserRole[],
): Promise<AuthCheckResult> {
  const session = await getCurrentSession();
  if (!session) {
    return {
      ok: false,
      code: "UNAUTHORIZED",
      error: "Autenticação necessária.",
    };
  }

  if (allowedRoles && !allowedRoles.includes(session.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Você não tem permissão para realizar esta ação.",
    };
  }

  return { ok: true, session };
}

/**
 * Requires an authenticated session with role `ADMIN`.
 */
export async function requireAdmin(): Promise<AuthCheckResult> {
  return requireAuth(["ADMIN"]);
}

/**
 * Requires role `ADMIN` or `CAPTAIN` linked to the given team (`teams.captainUserId === session.userId`).
 */
export async function requireCaptainForTeam(
  tournamentId: string,
  teamId: string,
): Promise<AuthCheckResult> {
  const auth = await requireAuth(["ADMIN", "CAPTAIN"]);
  if (!auth.ok) {
    return auth;
  }

  if (auth.session.role === "ADMIN") {
    return auth;
  }

  const [team] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(
      and(
        eq(teams.id, teamId),
        eq(teams.tournamentId, tournamentId),
        eq(teams.captainUserId, auth.session.userId),
      ),
    )
    .limit(1);

  if (!team) {
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Você não é o capitão vinculado a este time.",
    };
  }

  return auth;
}

/**
 * Requires role `ADMIN` or `CAPTAIN` linked to any team in the given tournament.
 */
export async function requireCaptainForTournament(
  tournamentId: string,
): Promise<
  | { ok: true; session: AuthSession; teamId: string | null }
  | { ok: false; code: "UNAUTHORIZED" | "FORBIDDEN"; error: string }
> {
  const auth = await requireAuth(["ADMIN", "CAPTAIN"]);
  if (!auth.ok) {
    return auth;
  }

  if (auth.session.role === "ADMIN") {
    return { ok: true, session: auth.session, teamId: null };
  }

  const [team] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(
      and(
        eq(teams.tournamentId, tournamentId),
        eq(teams.captainUserId, auth.session.userId),
      ),
    )
    .limit(1);

  if (!team) {
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Você não é capitão de nenhum time neste campeonato.",
    };
  }

  return { ok: true, session: auth.session, teamId: team.id };
}
