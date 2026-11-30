import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getCurrentSession } from "@/server/auth/session";

export const ADMIN_SESSION_COOKIE_NAME = "tsurus_admin_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const DEV_FALLBACK_ADMIN_KEY = "tsurus-dev-admin-key";

const globalForAuth = globalThis as typeof globalThis & {
  __tsurusWarnedMissingAdminKey?: boolean;
};

function getAdminSecretKey(): string | null {
  const configured = process.env.TSURUS_ADMIN_KEY?.trim();
  if (configured && configured.length > 0) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    return null;
  }

  if (!globalForAuth.__tsurusWarnedMissingAdminKey) {
    globalForAuth.__tsurusWarnedMissingAdminKey = true;
    console.warn(
      "[auth] TSURUS_ADMIN_KEY não configurada; usando fallback de desenvolvimento ('tsurus-dev-admin-key'). Defina TSURUS_ADMIN_KEY em .env.local.",
    );
  }
  return DEV_FALLBACK_ADMIN_KEY;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function signPayload(payload: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
}

export function verifyAdminKey(candidateKey: string): boolean {
  const secret = getAdminSecretKey();
  if (!secret) {
    return false;
  }
  return constantTimeEquals(candidateKey.trim(), secret);
}

export function createAdminSessionToken(now = Date.now()): string {
  const secret = getAdminSecretKey();
  if (!secret) {
    throw new Error("TSURUS_ADMIN_KEY must be configured in production.");
  }
  const expiresAt = now + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString("base64url");
  const payload = `${now}.${expiresAt}.${nonce}`;
  const signature = signPayload(payload, secret);
  return `${payload}.${signature}`;
}

export function verifyAdminSessionToken(
  token: string | undefined | null,
  now = Date.now(),
): boolean {
  if (!token) return false;
  const secret = getAdminSecretKey();
  if (!secret) return false;

  const parts = token.split(".");
  if (parts.length !== 4) return false;

  const [issuedRaw, expiresRaw, nonce, signature] = parts;
  if (!issuedRaw || !expiresRaw || !nonce || !signature) return false;

  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || now > expiresAt) {
    return false;
  }

  const payload = `${issuedRaw}.${expiresRaw}.${nonce}`;
  const expectedSignature = signPayload(payload, secret);
  return constantTimeEquals(signature, expectedSignature);
}

export async function createAdminSessionCookie(): Promise<void> {
  const token = createAdminSessionToken();
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function clearAdminSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_SESSION_COOKIE_NAME);
}

export async function isAdminAuthenticated(): Promise<boolean> {
  const session = await getCurrentSession();
  if (session?.role === "ADMIN") {
    return true;
  }
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(token);
}

export async function requireAdmin(): Promise<
  { ok: true } | { ok: false; code: "UNAUTHORIZED"; error: string }
> {
  const authenticated = await isAdminAuthenticated();
  if (!authenticated) {
    return {
      ok: false,
      code: "UNAUTHORIZED",
      error: "Autenticação de administrador necessária.",
    };
  }
  return { ok: true };
}
