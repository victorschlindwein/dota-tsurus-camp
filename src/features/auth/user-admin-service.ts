import "server-only";
import crypto from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { db, type DbExecutor } from "@/server/db/client";
import { players, sessions, teams, users } from "@/server/db/schema";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { createSession } from "@/server/auth/session";
import { planUserToPlayerSteamPropagation } from "@/features/steam/player-steam-sync-core";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import { recordRosterUpdatedEventInTx } from "@/server/realtime/snapshot-builder";
import { normalizeUsername } from "./auth-schemas";
import type { UserRole } from "@/types/domain";
import type { TournamentLiveEvent } from "@/types/realtime";

export interface PublicAuthenticatedUser {
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  mustChangePassword: boolean;
}

export type AuthenticateResult =
  | { ok: true; user: PublicAuthenticatedUser }
  | { ok: false; code: "INVALID_CREDENTIALS"; error: string };

export async function authenticateUserCredentials(params: {
  username: string;
  password: string;
}): Promise<AuthenticateResult> {
  const username = normalizeUsername(params.username);

  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      passwordHash: users.passwordHash,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
      mustChangePassword: users.mustChangePassword,
    })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  if (
    !user ||
    !user.isActive ||
    !verifyPassword(params.password, user.passwordHash)
  ) {
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      error: "Usuário ou senha inválidos.",
    };
  }

  await createSession(user.id);

  return {
    ok: true,
    user: {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role as UserRole,
      mustChangePassword: user.mustChangePassword,
    },
  };
}

export interface CreatedOrUpdatedUserDTO {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: number;
  updatedAt: number;
}

export type UserAdminServiceResult<T = CreatedOrUpdatedUserDTO> =
  | { ok: true; data: T }
  | {
      ok: false;
      code:
        | "NOT_FOUND"
        | "USERNAME_TAKEN"
        | "VALIDATION_ERROR"
        | "LINK_TARGET_NOT_FOUND";
      error: string;
    };

class SteamLinkConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SteamLinkConflictError";
  }
}

async function linkPlayerWithSteamPropagationInTx(
  tx: DbExecutor,
  params: {
    userId: string;
    playerId: string;
    tournamentId?: string;
    now: number;
  },
): Promise<{ tournamentId: string; event: TournamentLiveEvent }> {
  const [userRow] = await tx
    .select({
      id: users.id,
      steamId64: users.steamId64,
      steamAccountId32: users.steamAccountId32,
      steamProfileUrl: users.steamProfileUrl,
      steamPersonaName: users.steamPersonaName,
      steamAvatarUrl: users.steamAvatarUrl,
      dotaRankTier: users.dotaRankTier,
      steamSyncedAt: users.steamSyncedAt,
    })
    .from(users)
    .where(eq(users.id, params.userId))
    .limit(1);

  if (!userRow) {
    throw new Error("LINK_USER_NOT_FOUND");
  }

  const [playerRow] = await tx
    .select({
      id: players.id,
      tournamentId: players.tournamentId,
      steamId64: players.steamId64,
      steamAccountId32: players.steamAccountId32,
      steamProfileUrl: players.steamProfileUrl,
      steamPersonaName: players.steamPersonaName,
      steamAvatarUrl: players.steamAvatarUrl,
      dotaRankTier: players.dotaRankTier,
      steamSyncedAt: players.steamSyncedAt,
    })
    .from(players)
    .where(
      params.tournamentId
        ? and(
            eq(players.id, params.playerId),
            eq(players.tournamentId, params.tournamentId),
          )
        : eq(players.id, params.playerId),
    )
    .limit(1);

  if (!playerRow) {
    throw new Error("LINK_PLAYER_NOT_FOUND");
  }

  let hasOtherPlayerWithUserSteam = false;
  if (userRow.steamId64) {
    const [otherPlayer] = await tx
      .select({ id: players.id })
      .from(players)
      .where(
        and(
          eq(players.tournamentId, playerRow.tournamentId),
          eq(players.steamId64, userRow.steamId64),
          ne(players.id, playerRow.id),
        ),
      )
      .limit(1);
    hasOtherPlayerWithUserSteam = Boolean(otherPlayer);
  }

  let hasOtherUserWithPlayerSteam = false;
  if (playerRow.steamId64) {
    const [otherUser] = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(eq(users.steamId64, playerRow.steamId64), ne(users.id, userRow.id)),
      )
      .limit(1);
    hasOtherUserWithPlayerSteam = Boolean(otherUser);
  }

  const propPlan = planUserToPlayerSteamPropagation({
    userSteamId64: userRow.steamId64,
    playerSteamId64: playerRow.steamId64,
    hasOtherPlayerWithUserSteamInTournament: hasOtherPlayerWithUserSteam,
    hasOtherUserWithPlayerSteam,
  });

  if (!propPlan.ok) {
    throw new SteamLinkConflictError(propPlan.error);
  }

  await tx
    .update(players)
    .set({ userId: null })
    .where(
      and(
        eq(players.tournamentId, playerRow.tournamentId),
        eq(players.userId, userRow.id),
      ),
    );

  const playerSteamPatch =
    propPlan.direction === "USER_TO_PLAYER"
      ? {
          steamId64: userRow.steamId64,
          steamAccountId32: userRow.steamAccountId32,
          steamProfileUrl: userRow.steamProfileUrl,
          steamPersonaName: userRow.steamPersonaName,
          steamAvatarUrl: userRow.steamAvatarUrl,
          dotaRankTier: userRow.dotaRankTier,
          steamSyncedAt: userRow.steamSyncedAt,
        }
      : {};

  await tx
    .update(players)
    .set({
      userId: userRow.id,
      ...playerSteamPatch,
    })
    .where(eq(players.id, playerRow.id));

  if (propPlan.direction === "PLAYER_TO_USER") {
    await tx
      .update(users)
      .set({
        steamId64: playerRow.steamId64,
        steamAccountId32: playerRow.steamAccountId32,
        steamProfileUrl: playerRow.steamProfileUrl,
        steamPersonaName: playerRow.steamPersonaName,
        steamAvatarUrl: playerRow.steamAvatarUrl,
        dotaRankTier: playerRow.dotaRankTier,
        steamSyncedAt: playerRow.steamSyncedAt,
        updatedAt: params.now,
      })
      .where(eq(users.id, userRow.id));
  }

  const event = await recordRosterUpdatedEventInTx(
    tx,
    playerRow.tournamentId,
    params.now,
  );
  return { tournamentId: playerRow.tournamentId, event };
}

export async function createUserInDb(input: {
  username: string;
  displayName: string;
  password: string;
  role: UserRole;
  mustChangePassword?: boolean;
  teamId?: string | null;
  playerId?: string | null;
}): Promise<UserAdminServiceResult> {
  const normalizedUsername = normalizeUsername(input.username);
  let emittedRosterEvent: {
    tournamentId: string;
    event: TournamentLiveEvent;
  } | null = null;

  const result = await db
    .transaction(async (tx): Promise<UserAdminServiceResult> => {
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, normalizedUsername))
        .limit(1);

      if (existing) {
        return {
          ok: false,
          code: "USERNAME_TAKEN",
          error: `O username '${normalizedUsername}' já está em uso.`,
        };
      }

      const now = Date.now();
      const userId = crypto.randomUUID();
      const passwordHash = hashPassword(input.password);

      const [created] = await tx
        .insert(users)
        .values({
          id: userId,
          username: normalizedUsername,
          passwordHash,
          role: input.role,
          displayName: input.displayName.trim(),
          isActive: true,
          mustChangePassword: input.mustChangePassword ?? false,
          createdAt: now,
          updatedAt: now,
        })
        .returning({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
          mustChangePassword: users.mustChangePassword,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });

      if (input.teamId) {
        const [team] = await tx
          .select({ id: teams.id, tournamentId: teams.tournamentId })
          .from(teams)
          .where(eq(teams.id, input.teamId))
          .limit(1);

        if (!team) {
          throw new Error("LINK_TEAM_NOT_FOUND");
        }

        await tx
          .update(teams)
          .set({ captainUserId: userId })
          .where(eq(teams.id, team.id));
      }

      if (input.playerId) {
        emittedRosterEvent = await linkPlayerWithSteamPropagationInTx(tx, {
          userId,
          playerId: input.playerId,
          now,
        });
      }

      return {
        ok: true,
        data: {
          id: created!.id,
          username: created!.username,
          displayName: created!.displayName,
          role: created!.role as UserRole,
          isActive: created!.isActive,
          mustChangePassword: created!.mustChangePassword,
          createdAt: created!.createdAt,
          updatedAt: created!.updatedAt,
        },
      };
    })
    .catch((err: unknown): UserAdminServiceResult => {
      if (err instanceof Error && err.message === "LINK_TEAM_NOT_FOUND") {
        return {
          ok: false,
          code: "LINK_TARGET_NOT_FOUND",
          error: "Time selecionado para vínculo não encontrado.",
        };
      }
      if (err instanceof Error && err.message === "LINK_PLAYER_NOT_FOUND") {
        return {
          ok: false,
          code: "LINK_TARGET_NOT_FOUND",
          error: "Jogador selecionado para vínculo não encontrado.",
        };
      }
      if (err instanceof SteamLinkConflictError) {
        return {
          ok: false,
          code: "VALIDATION_ERROR",
          error: err.message,
        };
      }
      throw err;
    });

  if (result.ok && emittedRosterEvent) {
    const emitted: { tournamentId: string; event: TournamentLiveEvent } =
      emittedRosterEvent;
    await publishTournamentEvent(emitted.tournamentId, emitted.event);
  }

  return result;
}

export async function updateUserInDb(input: {
  userId: string;
  displayName?: string;
  role?: UserRole;
  isActive?: boolean;
  mustChangePassword?: boolean;
  password?: string;
  tournamentId?: string;
  teamId?: string | null;
  playerId?: string | null;
}): Promise<UserAdminServiceResult> {
  const emittedRosterEvents: Array<{
    tournamentId: string;
    event: TournamentLiveEvent;
  }> = [];

  const result = await db
    .transaction(async (tx): Promise<UserAdminServiceResult> => {
      const [existing] = await tx
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
          mustChangePassword: users.mustChangePassword,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);

      if (!existing) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Usuário não encontrado.",
        };
      }

      const now = Date.now();
      const shouldRevokeSessions =
        input.password !== undefined || input.isActive === false;

      const [updated] = await tx
        .update(users)
        .set({
          ...(input.displayName !== undefined
            ? { displayName: input.displayName.trim() }
            : {}),
          ...(input.role !== undefined ? { role: input.role } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.mustChangePassword !== undefined
            ? { mustChangePassword: input.mustChangePassword }
            : {}),
          ...(input.password !== undefined
            ? { passwordHash: hashPassword(input.password) }
            : {}),
          updatedAt: now,
        })
        .where(eq(users.id, existing.id))
        .returning({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
          mustChangePassword: users.mustChangePassword,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });

      if (shouldRevokeSessions) {
        await tx.delete(sessions).where(eq(sessions.userId, existing.id));
      }

      if (input.teamId !== undefined) {
        if (input.teamId === null) {
          if (input.tournamentId) {
            await tx
              .update(teams)
              .set({ captainUserId: null })
              .where(
                and(
                  eq(teams.tournamentId, input.tournamentId),
                  eq(teams.captainUserId, existing.id),
                ),
              );
          } else {
            await tx
              .update(teams)
              .set({ captainUserId: null })
              .where(eq(teams.captainUserId, existing.id));
          }
        } else {
          const [targetTeam] = await tx
            .select({ id: teams.id, tournamentId: teams.tournamentId })
            .from(teams)
            .where(eq(teams.id, input.teamId))
            .limit(1);

          if (!targetTeam) {
            throw new Error("LINK_TEAM_NOT_FOUND");
          }

          await tx
            .update(teams)
            .set({ captainUserId: null })
            .where(
              and(
                eq(teams.tournamentId, targetTeam.tournamentId),
                eq(teams.captainUserId, existing.id),
              ),
            );

          await tx
            .update(teams)
            .set({ captainUserId: existing.id })
            .where(eq(teams.id, targetTeam.id));
        }
      }

      if (input.playerId !== undefined) {
        if (input.playerId === null) {
          if (input.tournamentId) {
            await tx
              .update(players)
              .set({ userId: null })
              .where(
                and(
                  eq(players.tournamentId, input.tournamentId),
                  eq(players.userId, existing.id),
                ),
              );
            const event = await recordRosterUpdatedEventInTx(
              tx,
              input.tournamentId,
              now,
            );
            emittedRosterEvents.push({
              tournamentId: input.tournamentId,
              event,
            });
          } else {
            const unlinkedRows = await tx
              .select({ tournamentId: players.tournamentId })
              .from(players)
              .where(eq(players.userId, existing.id));
            await tx
              .update(players)
              .set({ userId: null })
              .where(eq(players.userId, existing.id));
            for (const tid of new Set(
              unlinkedRows.map((row) => row.tournamentId),
            )) {
              const event = await recordRosterUpdatedEventInTx(tx, tid, now);
              emittedRosterEvents.push({ tournamentId: tid, event });
            }
          }
        } else {
          const emitted = await linkPlayerWithSteamPropagationInTx(tx, {
            userId: existing.id,
            playerId: input.playerId,
            now,
          });
          emittedRosterEvents.push(emitted);
        }
      }

      return {
        ok: true,
        data: {
          id: updated!.id,
          username: updated!.username,
          displayName: updated!.displayName,
          role: updated!.role as UserRole,
          isActive: updated!.isActive,
          mustChangePassword: updated!.mustChangePassword,
          createdAt: updated!.createdAt,
          updatedAt: updated!.updatedAt,
        },
      };
    })
    .catch((err: unknown): UserAdminServiceResult => {
      if (err instanceof Error && err.message === "LINK_TEAM_NOT_FOUND") {
        return {
          ok: false,
          code: "LINK_TARGET_NOT_FOUND",
          error: "Time selecionado para vínculo não encontrado.",
        };
      }
      if (err instanceof Error && err.message === "LINK_PLAYER_NOT_FOUND") {
        return {
          ok: false,
          code: "LINK_TARGET_NOT_FOUND",
          error: "Jogador selecionado para vínculo não encontrado.",
        };
      }
      if (err instanceof SteamLinkConflictError) {
        return {
          ok: false,
          code: "VALIDATION_ERROR",
          error: err.message,
        };
      }
      throw err;
    });

  if (result.ok) {
    for (const item of emittedRosterEvents) {
      await publishTournamentEvent(item.tournamentId, item.event);
    }
  }

  return result;
}

export async function linkUserToPlayerInDb(input: {
  userId: string;
  tournamentId: string;
  playerId: string | null;
}): Promise<UserAdminServiceResult<{ linked: true }>> {
  let emittedRosterEvent: {
    tournamentId: string;
    event: TournamentLiveEvent;
  } | null = null;

  const result = await db
    .transaction(
      async (tx): Promise<UserAdminServiceResult<{ linked: true }>> => {
        const now = Date.now();
        const [user] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, input.userId))
          .limit(1);
        if (!user) {
          return {
            ok: false,
            code: "NOT_FOUND",
            error: "Usuário não encontrado.",
          };
        }

        if (input.playerId !== null) {
          emittedRosterEvent = await linkPlayerWithSteamPropagationInTx(tx, {
            userId: user.id,
            playerId: input.playerId,
            tournamentId: input.tournamentId,
            now,
          });
        } else {
          await tx
            .update(players)
            .set({ userId: null })
            .where(
              and(
                eq(players.tournamentId, input.tournamentId),
                eq(players.userId, user.id),
              ),
            );
          const event = await recordRosterUpdatedEventInTx(
            tx,
            input.tournamentId,
            now,
          );
          emittedRosterEvent = { tournamentId: input.tournamentId, event };
        }

        return { ok: true, data: { linked: true } };
      },
    )
    .catch((err: unknown): UserAdminServiceResult<{ linked: true }> => {
      if (err instanceof Error && err.message === "LINK_PLAYER_NOT_FOUND") {
        return {
          ok: false,
          code: "LINK_TARGET_NOT_FOUND",
          error: "Jogador não encontrado neste campeonato.",
        };
      }
      if (err instanceof SteamLinkConflictError) {
        return {
          ok: false,
          code: "VALIDATION_ERROR",
          error: err.message,
        };
      }
      throw err;
    });

  if (result.ok && emittedRosterEvent) {
    const emitted: { tournamentId: string; event: TournamentLiveEvent } =
      emittedRosterEvent;
    await publishTournamentEvent(emitted.tournamentId, emitted.event);
  }

  return result;
}

export async function linkUserToTeamCaptainInDb(input: {
  userId: string;
  tournamentId: string;
  teamId: string | null;
}): Promise<UserAdminServiceResult<{ linked: true }>> {
  return db.transaction(
    async (tx): Promise<UserAdminServiceResult<{ linked: true }>> => {
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);
      if (!user) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Usuário não encontrado.",
        };
      }

      await tx
        .update(teams)
        .set({ captainUserId: null })
        .where(
          and(
            eq(teams.tournamentId, input.tournamentId),
            eq(teams.captainUserId, user.id),
          ),
        );

      if (input.teamId !== null) {
        const [team] = await tx
          .select({ id: teams.id })
          .from(teams)
          .where(
            and(
              eq(teams.id, input.teamId),
              eq(teams.tournamentId, input.tournamentId),
            ),
          )
          .limit(1);
        if (!team) {
          return {
            ok: false,
            code: "LINK_TARGET_NOT_FOUND",
            error: "Time não encontrado neste campeonato.",
          };
        }

        await tx
          .update(teams)
          .set({ captainUserId: user.id })
          .where(eq(teams.id, team.id));
      }

      return { ok: true, data: { linked: true } };
    },
  );
}
