"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, type DbExecutor } from "@/server/db/client";
import {
  draftPicks,
  players,
  teams,
  tournaments,
  users,
} from "@/server/db/schema";
import { requireAdmin } from "@/server/auth/admin";
import { generateCaptainToken } from "@/server/auth/captain";
import {
  CLEARED_STEAM_PERSISTENCE_FIELDS,
  planAdminPlayerSteamSync,
  toSteamPersistenceFields,
} from "@/features/steam/player-steam-sync-core";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import { recordRosterUpdatedEventInTx } from "@/server/realtime/snapshot-builder";
import {
  resolveAndFetchSteamProfile,
  SteamServiceError,
  type SteamProfileResult,
} from "@/server/steam/steam-service";
import {
  assignCaptainSchema,
  createPlayerSchema,
  createTeamSchema,
  deletePlayerSchema,
  deleteTeamSchema,
  regenerateCaptainTokenSchema,
  setTeamDraftOrdersSchema,
  updatePlayerSchema,
  updateTeamSchema,
} from "./roster-schemas";
import type { TournamentLiveEvent } from "@/types/realtime";

async function buildRosterUpdatedEvent(
  executor: DbExecutor,
  tournamentId: string,
  now: number,
): Promise<TournamentLiveEvent> {
  return recordRosterUpdatedEventInTx(executor, tournamentId, now);
}

function revalidateRosterPaths(slug: string): void {
  revalidatePath("/");
  revalidatePath("/portal");
  revalidatePath("/admin/players");
  revalidatePath(`/t/${slug}`);
  revalidatePath(`/t/${slug}/draft`);
  revalidatePath(`/admin/t/${slug}`);
}

export type PlayerMutationResult =
  | { ok: true; playerId: string }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "INVALID_PHASE"
        | "DUPLICATE_NICKNAME"
        | "PLAYER_IN_USE";
      error: string;
    };

export async function createPlayerAction(
  input: unknown,
): Promise<PlayerMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = createPlayerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados de jogador inválidos.",
    };
  }

  let resolvedSteam: SteamProfileResult | null = null;
  if (parsed.data.steamIdentifier) {
    try {
      resolvedSteam = await resolveAndFetchSteamProfile(
        parsed.data.steamIdentifier,
      );
    } catch (error) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        error:
          error instanceof SteamServiceError
            ? error.message
            : "Não foi possível resolver o perfil Steam informado.",
      };
    }
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;
  const playerId = crypto.randomUUID();

  const txResult = await db.transaction(
    async (tx): Promise<PlayerMutationResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      if (t.status !== "DRAFT_PENDING" && t.status !== "DRAFT_ACTIVE") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error:
            "Jogadores só podem ser adicionados antes da conclusão do draft.",
        };
      }

      const [duplicate] = await tx
        .select({ id: players.id })
        .from(players)
        .where(
          and(
            eq(players.tournamentId, t.id),
            eq(players.nickname, parsed.data.nickname),
          ),
        )
        .limit(1);

      if (duplicate) {
        return {
          ok: false,
          code: "DUPLICATE_NICKNAME",
          error: `Já existe um jogador com nickname '${parsed.data.nickname}'.`,
        };
      }

      let autoLinkedUserId: string | null = null;
      let steamInsertFields: Record<string, unknown> = {};

      if (resolvedSteam) {
        const persistenceFields = toSteamPersistenceFields(
          resolvedSteam,
          new Date(now),
        );

        const [steamConflict] = await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.tournamentId, t.id),
              eq(players.steamId64, persistenceFields.steamId64),
            ),
          )
          .limit(1);

        if (steamConflict) {
          return {
            ok: false,
            code: "VALIDATION_ERROR",
            error:
              "Esta conta Steam já está vinculada a outro jogador neste campeonato.",
          };
        }

        const [matchedUser] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.steamId64, persistenceFields.steamId64))
          .limit(1);

        if (matchedUser) {
          const [otherLinkedPlayer] = await tx
            .select({ id: players.id })
            .from(players)
            .where(
              and(
                eq(players.tournamentId, t.id),
                eq(players.userId, matchedUser.id),
              ),
            )
            .limit(1);

          if (!otherLinkedPlayer) {
            autoLinkedUserId = matchedUser.id;
          }

          await tx
            .update(users)
            .set({
              ...persistenceFields,
              updatedAt: now,
            })
            .where(eq(users.id, matchedUser.id));
        }

        steamInsertFields = { ...persistenceFields };
      }

      await tx.insert(players).values({
        id: playerId,
        tournamentId: t.id,
        userId: autoLinkedUserId,
        nickname: parsed.data.nickname,
        mmr: parsed.data.mmr,
        rankLabel: parsed.data.rankLabel,
        roles: parsed.data.roles,
        status: "AVAILABLE",
        teamId: null,
        isCaptain: false,
        draftSlot: null,
        ...steamInsertFields,
        createdAt: now,
      });

      emitted = await buildRosterUpdatedEvent(tx, t.id, now);
      return { ok: true, playerId };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export async function updatePlayerAction(
  input: unknown,
): Promise<PlayerMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = updatePlayerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados de jogador inválidos.",
    };
  }

  let resolvedSteam: SteamProfileResult | null = null;
  if (
    !parsed.data.clearSteam &&
    typeof parsed.data.steamIdentifier === "string" &&
    parsed.data.steamIdentifier.trim().length > 0
  ) {
    try {
      resolvedSteam = await resolveAndFetchSteamProfile(
        parsed.data.steamIdentifier,
      );
    } catch (error) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        error:
          error instanceof SteamServiceError
            ? error.message
            : "Não foi possível resolver o perfil Steam informado.",
      };
    }
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<PlayerMutationResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      const [existing] = await tx
        .select()
        .from(players)
        .where(
          and(
            eq(players.id, parsed.data.playerId),
            eq(players.tournamentId, t.id),
          ),
        )
        .limit(1);
      if (!existing) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Jogador não encontrado.",
        };
      }

      if (
        parsed.data.nickname !== undefined &&
        parsed.data.nickname !== existing.nickname
      ) {
        const [dup] = await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.tournamentId, t.id),
              eq(players.nickname, parsed.data.nickname),
            ),
          )
          .limit(1);
        if (dup) {
          return {
            ok: false,
            code: "DUPLICATE_NICKNAME",
            error: `Nickname '${parsed.data.nickname}' já está em uso.`,
          };
        }
      }

      let steamUpdateFields: Record<string, unknown> = {};
      if (
        parsed.data.clearSteam === true ||
        parsed.data.steamIdentifier === null
      ) {
        if (existing.userId) {
          const [linkedUser] = await tx
            .select({ id: users.id, steamId64: users.steamId64 })
            .from(users)
            .where(eq(users.id, existing.userId))
            .limit(1);

          if (
            linkedUser &&
            linkedUser.steamId64 !== null &&
            (existing.steamId64 === null ||
              linkedUser.steamId64 === existing.steamId64)
          ) {
            await tx
              .update(users)
              .set({
                ...CLEARED_STEAM_PERSISTENCE_FIELDS,
                updatedAt: now,
              })
              .where(eq(users.id, linkedUser.id));
          }
        }
        steamUpdateFields = { ...CLEARED_STEAM_PERSISTENCE_FIELDS };
      } else if (resolvedSteam) {
        const persistenceFields = toSteamPersistenceFields(
          resolvedSteam,
          new Date(now),
        );

        const [tournamentConflict] = await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.tournamentId, t.id),
              eq(players.steamId64, persistenceFields.steamId64),
              ne(players.id, existing.id),
            ),
          )
          .limit(1);

        const [matchedUser] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.steamId64, persistenceFields.steamId64))
          .limit(1);

        let matchedUserAlreadyLinkedInTournament = false;
        if (matchedUser) {
          const [otherLinkedPlayer] = await tx
            .select({ id: players.id })
            .from(players)
            .where(
              and(
                eq(players.tournamentId, t.id),
                eq(players.userId, matchedUser.id),
                ne(players.id, existing.id),
              ),
            )
            .limit(1);
          matchedUserAlreadyLinkedInTournament = Boolean(otherLinkedPlayer);
        }

        const plan = planAdminPlayerSteamSync({
          player: {
            id: existing.id,
            tournamentId: t.id,
            userId: existing.userId,
          },
          hasTournamentSteamConflict: Boolean(tournamentConflict),
          matchedUserBySteam: matchedUser
            ? {
                id: matchedUser.id,
                alreadyLinkedInTournament: matchedUserAlreadyLinkedInTournament,
              }
            : null,
        });

        if (!plan.ok) {
          return {
            ok: false,
            code: "VALIDATION_ERROR",
            error: plan.error,
          };
        }

        if (plan.updateUserId) {
          await tx
            .update(users)
            .set({
              ...persistenceFields,
              updatedAt: now,
            })
            .where(eq(users.id, plan.updateUserId));
        }

        steamUpdateFields = {
          userId: plan.nextPlayerUserId,
          ...persistenceFields,
        };
      }

      await tx
        .update(players)
        .set({
          ...(parsed.data.nickname !== undefined
            ? { nickname: parsed.data.nickname }
            : {}),
          ...(parsed.data.mmr !== undefined ? { mmr: parsed.data.mmr } : {}),
          ...(parsed.data.rankLabel !== undefined
            ? { rankLabel: parsed.data.rankLabel }
            : {}),
          ...(parsed.data.roles !== undefined
            ? { roles: parsed.data.roles }
            : {}),
          ...steamUpdateFields,
        })
        .where(eq(players.id, existing.id));

      emitted = await buildRosterUpdatedEvent(tx, t.id, now);
      return { ok: true, playerId: existing.id };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export async function deletePlayerAction(
  input: unknown,
): Promise<PlayerMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = deletePlayerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<PlayerMutationResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      if (t.status !== "DRAFT_PENDING") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error: "Jogadores só podem ser removidos antes do início do draft.",
        };
      }

      const [existing] = await tx
        .select()
        .from(players)
        .where(
          and(
            eq(players.id, parsed.data.playerId),
            eq(players.tournamentId, t.id),
          ),
        )
        .limit(1);
      if (!existing) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Jogador não encontrado.",
        };
      }

      const [hasPick] = await tx
        .select({ id: draftPicks.id })
        .from(draftPicks)
        .where(eq(draftPicks.playerId, existing.id))
        .limit(1);
      if (hasPick) {
        return {
          ok: false,
          code: "PLAYER_IN_USE",
          error: "Jogador possui registro de pick no draft.",
        };
      }

      if (existing.isCaptain && existing.teamId) {
        await tx
          .update(teams)
          .set({ captainPlayerId: null })
          .where(eq(teams.id, existing.teamId));
      }

      await tx.delete(players).where(eq(players.id, existing.id));
      emitted = await buildRosterUpdatedEvent(tx, t.id, now);
      return { ok: true, playerId: existing.id };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export type CreateTeamResult =
  | { ok: true; teamId: string; captainToken: string }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "INVALID_PHASE"
        | "DUPLICATE_TEAM"
        | "INVALID_CAPTAIN";
      error: string;
    };

export async function createTeamAction(
  input: unknown,
): Promise<CreateTeamResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = createTeamSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados do time inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;
  const teamId = crypto.randomUUID();
  const { token, tokenHash } = generateCaptainToken();

  const txResult = await db.transaction(
    async (tx): Promise<CreateTeamResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      if (t.status !== "DRAFT_PENDING") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error: "Times só podem ser criados antes do início do draft.",
        };
      }

      const existingTeams = await tx
        .select()
        .from(teams)
        .where(eq(teams.tournamentId, t.id));

      if (
        existingTeams.some(
          (tm) =>
            tm.name.toLowerCase() === parsed.data.name.toLowerCase() ||
            tm.tag.toLowerCase() === parsed.data.tag.toLowerCase(),
        )
      ) {
        return {
          ok: false,
          code: "DUPLICATE_TEAM",
          error: "Já existe um time com este nome ou tag neste campeonato.",
        };
      }

      if (
        parsed.data.draftOrder !== null &&
        existingTeams.some((tm) => tm.draftOrder === parsed.data.draftOrder)
      ) {
        return {
          ok: false,
          code: "DUPLICATE_TEAM",
          error: `Ordem de draft #${parsed.data.draftOrder} já está ocupada.`,
        };
      }

      let captainId: string | null = null;
      if (parsed.data.captainPlayerId) {
        const [cap] = await tx
          .select()
          .from(players)
          .where(
            and(
              eq(players.id, parsed.data.captainPlayerId),
              eq(players.tournamentId, t.id),
              eq(players.status, "AVAILABLE"),
              eq(players.isCaptain, false),
              isNull(players.teamId),
            ),
          )
          .limit(1);

        if (!cap) {
          return {
            ok: false,
            code: "INVALID_CAPTAIN",
            error: "O jogador selecionado para capitão não está disponível.",
          };
        }
        captainId = cap.id;
      }

      await tx.insert(teams).values({
        id: teamId,
        tournamentId: t.id,
        name: parsed.data.name,
        tag: parsed.data.tag,
        draftOrder: parsed.data.draftOrder,
        captainPlayerId: captainId,
        captainTokenHash: tokenHash,
        seed: null,
        createdAt: now,
      });

      if (captainId) {
        await tx
          .update(players)
          .set({
            status: "DRAFTED",
            teamId,
            isCaptain: true,
            draftSlot: 1,
          })
          .where(eq(players.id, captainId));
      }

      emitted = await buildRosterUpdatedEvent(tx, t.id, now);
      return { ok: true, teamId, captainToken: token };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export type TeamMutationResult =
  | { ok: true; teamId: string }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "INVALID_PHASE"
        | "DUPLICATE_TEAM"
        | "INVALID_CAPTAIN";
      error: string;
    };

export async function updateTeamAction(
  input: unknown,
): Promise<TeamMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = updateTeamSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<TeamMutationResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      if (t.status !== "DRAFT_PENDING") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error:
            "Dados de times não podem ser alterados após o início do draft.",
        };
      }

      const [existing] = await tx
        .select()
        .from(teams)
        .where(
          and(eq(teams.id, parsed.data.teamId), eq(teams.tournamentId, t.id)),
        )
        .limit(1);
      if (!existing) {
        return { ok: false, code: "NOT_FOUND", error: "Time não encontrado." };
      }

      const allTeams = await tx
        .select()
        .from(teams)
        .where(eq(teams.tournamentId, t.id));
      const otherTeams = allTeams.filter((tm) => tm.id !== existing.id);

      if (
        parsed.data.name !== undefined &&
        otherTeams.some(
          (tm) => tm.name.toLowerCase() === parsed.data.name!.toLowerCase(),
        )
      ) {
        return {
          ok: false,
          code: "DUPLICATE_TEAM",
          error: "Já existe um time com este nome.",
        };
      }
      if (
        parsed.data.tag !== undefined &&
        otherTeams.some(
          (tm) => tm.tag.toLowerCase() === parsed.data.tag!.toLowerCase(),
        )
      ) {
        return {
          ok: false,
          code: "DUPLICATE_TEAM",
          error: "Já existe um time com esta tag.",
        };
      }
      if (
        parsed.data.draftOrder !== undefined &&
        parsed.data.draftOrder !== null &&
        otherTeams.some((tm) => tm.draftOrder === parsed.data.draftOrder)
      ) {
        return {
          ok: false,
          code: "DUPLICATE_TEAM",
          error: `Ordem de draft #${parsed.data.draftOrder} já ocupada.`,
        };
      }

      await tx
        .update(teams)
        .set({
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.tag !== undefined ? { tag: parsed.data.tag } : {}),
          ...(parsed.data.draftOrder !== undefined
            ? { draftOrder: parsed.data.draftOrder }
            : {}),
        })
        .where(eq(teams.id, existing.id));

      emitted = await buildRosterUpdatedEvent(tx, t.id, now);
      return { ok: true, teamId: existing.id };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export async function deleteTeamAction(
  input: unknown,
): Promise<TeamMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = deleteTeamSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<TeamMutationResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      if (t.status !== "DRAFT_PENDING") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error: "Times só podem ser removidos antes do início do draft.",
        };
      }

      const [existing] = await tx
        .select()
        .from(teams)
        .where(
          and(eq(teams.id, parsed.data.teamId), eq(teams.tournamentId, t.id)),
        )
        .limit(1);
      if (!existing) {
        return { ok: false, code: "NOT_FOUND", error: "Time não encontrado." };
      }

      await tx
        .update(players)
        .set({
          status: "AVAILABLE",
          teamId: null,
          isCaptain: false,
          draftSlot: null,
        })
        .where(eq(players.teamId, existing.id));

      await tx.delete(teams).where(eq(teams.id, existing.id));
      emitted = await buildRosterUpdatedEvent(tx, t.id, now);
      return { ok: true, teamId: existing.id };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export async function assignCaptainAction(
  input: unknown,
): Promise<TeamMutationResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = assignCaptainSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<TeamMutationResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      if (t.status !== "DRAFT_PENDING") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error: "O capitão só pode ser alterado antes do início do draft.",
        };
      }

      const [team] = await tx
        .select()
        .from(teams)
        .where(
          and(eq(teams.id, parsed.data.teamId), eq(teams.tournamentId, t.id)),
        )
        .limit(1);
      if (!team) {
        return { ok: false, code: "NOT_FOUND", error: "Time não encontrado." };
      }

      const [candidate] = await tx
        .select()
        .from(players)
        .where(
          and(
            eq(players.id, parsed.data.playerId),
            eq(players.tournamentId, t.id),
          ),
        )
        .limit(1);
      if (
        !candidate ||
        candidate.status !== "AVAILABLE" ||
        candidate.isCaptain ||
        candidate.teamId !== null
      ) {
        return {
          ok: false,
          code: "INVALID_CAPTAIN",
          error:
            "Jogador precisa estar disponível e não pertencer a outro time.",
        };
      }

      if (team.captainPlayerId) {
        await tx
          .update(players)
          .set({
            status: "AVAILABLE",
            teamId: null,
            isCaptain: false,
            draftSlot: null,
          })
          .where(eq(players.id, team.captainPlayerId));
      }

      await tx
        .update(players)
        .set({
          status: "DRAFTED",
          teamId: team.id,
          isCaptain: true,
          draftSlot: 1,
        })
        .where(eq(players.id, candidate.id));

      await tx
        .update(teams)
        .set({ captainPlayerId: candidate.id })
        .where(eq(teams.id, team.id));

      emitted = await buildRosterUpdatedEvent(tx, t.id, now);
      return { ok: true, teamId: team.id };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export type SetDraftOrdersResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "INVALID_PHASE"
        | "INVALID_ORDER";
      error: string;
    };

export async function setTeamDraftOrdersAction(
  input: unknown,
): Promise<SetDraftOrdersResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = setTeamDraftOrdersSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Ordem de draft inválida.",
    };
  }

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<SetDraftOrdersResult> => {
      const now = Date.now();
      const [t] = await tx
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .limit(1);
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      if (t.status !== "DRAFT_PENDING") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error:
            "A ordem do draft só pode ser alterada antes do início do draft.",
        };
      }

      const existingTeams = await tx
        .select({ id: teams.id })
        .from(teams)
        .where(eq(teams.tournamentId, t.id));

      const n = existingTeams.length;
      if (parsed.data.teamOrders.length !== n) {
        return {
          ok: false,
          code: "INVALID_ORDER",
          error: `Informe a ordem para todos os ${n} times do campeonato.`,
        };
      }

      const validTeamIds = new Set(existingTeams.map((tm) => tm.id));
      const seenTeamIds = new Set<string>();
      const seenOrders = new Set<number>();

      for (const entry of parsed.data.teamOrders) {
        if (!validTeamIds.has(entry.teamId) || seenTeamIds.has(entry.teamId)) {
          return {
            ok: false,
            code: "INVALID_ORDER",
            error: "Lista de times inconsistente.",
          };
        }
        if (
          entry.draftOrder < 1 ||
          entry.draftOrder > n ||
          seenOrders.has(entry.draftOrder)
        ) {
          return {
            ok: false,
            code: "INVALID_ORDER",
            error: `A ordem de draft deve ser única e contígua de 1 até ${n}.`,
          };
        }
        seenTeamIds.add(entry.teamId);
        seenOrders.add(entry.draftOrder);
      }

      // Clear first to prevent transient unique constraint violation during swaps
      await tx
        .update(teams)
        .set({ draftOrder: null })
        .where(eq(teams.tournamentId, t.id));

      for (const entry of parsed.data.teamOrders) {
        await tx
          .update(teams)
          .set({ draftOrder: entry.draftOrder })
          .where(and(eq(teams.id, entry.teamId), eq(teams.tournamentId, t.id)));
      }

      emitted = await buildRosterUpdatedEvent(tx, t.id, now);
      return { ok: true };
    },
  );

  if (txResult.ok && emitted) {
    await publishTournamentEvent(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export type RegenerateCaptainTokenResult =
  | { ok: true; teamId: string; captainToken: string }
  | {
      ok: false;
      code: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_ERROR" | "NOT_FOUND";
      error: string;
    };

export async function regenerateCaptainTokenAction(
  input: unknown,
): Promise<RegenerateCaptainTokenResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = regenerateCaptainTokenSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  const [team] = await db
    .select({ id: teams.id, tournamentId: teams.tournamentId })
    .from(teams)
    .where(
      and(
        eq(teams.id, parsed.data.teamId),
        eq(teams.tournamentId, parsed.data.tournamentId),
      ),
    )
    .limit(1);

  if (!team) {
    return { ok: false, code: "NOT_FOUND", error: "Time não encontrado." };
  }

  const { token, tokenHash } = generateCaptainToken();
  await db
    .update(teams)
    .set({ captainTokenHash: tokenHash })
    .where(eq(teams.id, team.id));

  return { ok: true, teamId: team.id, captainToken: token };
}
