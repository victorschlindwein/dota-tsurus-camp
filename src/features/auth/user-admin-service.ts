import "server-only";
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { players, sessions, teams, users } from "@/server/db/schema";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { createSession } from "@/server/auth/session";
import { normalizeUsername } from "./auth-schemas";
import type { UserRole } from "@/types/domain";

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

  return db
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
        const [player] = await tx
          .select({ id: players.id, tournamentId: players.tournamentId })
          .from(players)
          .where(eq(players.id, input.playerId))
          .limit(1);

        if (!player) {
          throw new Error("LINK_PLAYER_NOT_FOUND");
        }

        await tx
          .update(players)
          .set({ userId })
          .where(eq(players.id, player.id));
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
      throw err;
    });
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
  return db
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
          } else {
            await tx
              .update(players)
              .set({ userId: null })
              .where(eq(players.userId, existing.id));
          }
        } else {
          const [targetPlayer] = await tx
            .select({ id: players.id, tournamentId: players.tournamentId })
            .from(players)
            .where(eq(players.id, input.playerId))
            .limit(1);

          if (!targetPlayer) {
            throw new Error("LINK_PLAYER_NOT_FOUND");
          }

          await tx
            .update(players)
            .set({ userId: null })
            .where(
              and(
                eq(players.tournamentId, targetPlayer.tournamentId),
                eq(players.userId, existing.id),
              ),
            );

          await tx
            .update(players)
            .set({ userId: existing.id })
            .where(eq(players.id, targetPlayer.id));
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
      throw err;
    });
}

export async function linkUserToPlayerInDb(input: {
  userId: string;
  tournamentId: string;
  playerId: string | null;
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
        .update(players)
        .set({ userId: null })
        .where(
          and(
            eq(players.tournamentId, input.tournamentId),
            eq(players.userId, user.id),
          ),
        );

      if (input.playerId !== null) {
        const [player] = await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.id, input.playerId),
              eq(players.tournamentId, input.tournamentId),
            ),
          )
          .limit(1);
        if (!player) {
          return {
            ok: false,
            code: "LINK_TARGET_NOT_FOUND",
            error: "Jogador não encontrado neste campeonato.",
          };
        }

        await tx
          .update(players)
          .set({ userId: user.id })
          .where(eq(players.id, player.id));
      }

      return { ok: true, data: { linked: true } };
    },
  );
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
