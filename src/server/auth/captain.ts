import "server-only";
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { players, teams, tournaments } from "@/server/db/schema";

export function hashCaptainToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateCaptainToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(24).toString("base64url");
  return {
    token,
    tokenHash: hashCaptainToken(token),
  };
}

export function verifyCaptainTokenHash(
  token: string,
  expectedHash: string,
): boolean {
  const actualHash = hashCaptainToken(token);
  const bufA = Buffer.from(actualHash, "utf8");
  const bufB = Buffer.from(expectedHash, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface ResolvedCaptainContext {
  tournamentId: string;
  tournamentSlug: string;
  teamId: string;
  teamName: string;
  teamTag: string;
  captainPlayerId: string | null;
  captainNickname: string | null;
}

/**
 * Safely resolves a captain's team context by tournament slug and opaque token.
 * Never returns captainTokenHash or player credentials.
 */
export function resolveCaptainBySlugAndToken(
  tournamentSlug: string,
  token: string,
): ResolvedCaptainContext | null {
  if (!token || token.trim().length === 0) return null;

  const tournament = db
    .select({ id: tournaments.id, slug: tournaments.slug })
    .from(tournaments)
    .where(eq(tournaments.slug, tournamentSlug))
    .get();

  if (!tournament) return null;

  const tokenHash = hashCaptainToken(token);
  const team = db
    .select({
      id: teams.id,
      name: teams.name,
      tag: teams.tag,
      captainPlayerId: teams.captainPlayerId,
    })
    .from(teams)
    .where(
      and(
        eq(teams.tournamentId, tournament.id),
        eq(teams.captainTokenHash, tokenHash),
      ),
    )
    .get();

  if (!team) return null;

  let captainNickname: string | null = null;
  if (team.captainPlayerId) {
    const cap = db
      .select({ nickname: players.nickname })
      .from(players)
      .where(eq(players.id, team.captainPlayerId))
      .get();
    captainNickname = cap?.nickname ?? null;
  }

  return {
    tournamentId: tournament.id,
    tournamentSlug: tournament.slug,
    teamId: team.id,
    teamName: team.name,
    teamTag: team.tag,
    captainPlayerId: team.captainPlayerId,
    captainNickname,
  };
}
