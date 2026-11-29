"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db, sqlite } from "@/server/db/client";
import { draftPicks, players, teams, tournaments } from "@/server/db/schema";
import { requireAdmin } from "@/server/auth/admin";
import { generateCaptainToken } from "@/server/auth/captain";
import { tournamentEventBus } from "@/server/realtime/event-bus";
import {
  getTournamentPlayersPublic,
  getTournamentTeamsPublic,
  recordTournamentEventInTx,
} from "@/server/realtime/snapshot-builder";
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

function buildRosterUpdatedEvent(
  tournamentId: string,
  now: number,
): TournamentLiveEvent {
  const allPlayers = getTournamentPlayersPublic(tournamentId);
  const publicTeams = getTournamentTeamsPublic(tournamentId, allPlayers);
  const availablePool = allPlayers.filter(
    (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
  );
  return recordTournamentEventInTx(
    tournamentId,
    {
      type: "roster_updated",
      teams: publicTeams,
      availablePool,
    },
    now,
  );
}

function revalidateRosterPaths(slug: string): void {
  revalidatePath("/");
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

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;
  const playerId = crypto.randomUUID();

  const txResult = sqlite
    .transaction((): PlayerMutationResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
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

      const duplicate = db
        .select({ id: players.id })
        .from(players)
        .where(
          and(
            eq(players.tournamentId, t.id),
            eq(players.nickname, parsed.data.nickname),
          ),
        )
        .get();

      if (duplicate) {
        return {
          ok: false,
          code: "DUPLICATE_NICKNAME",
          error: `Já existe um jogador com nickname '${parsed.data.nickname}'.`,
        };
      }

      db.insert(players)
        .values({
          id: playerId,
          tournamentId: t.id,
          nickname: parsed.data.nickname,
          mmr: parsed.data.mmr,
          rankLabel: parsed.data.rankLabel,
          rolesJson: JSON.stringify(parsed.data.roles),
          status: "AVAILABLE",
          teamId: null,
          isCaptain: 0,
          draftSlot: null,
          role: "MEMBER",
          createdAt: now,
        })
        .run();

      emitted = buildRosterUpdatedEvent(t.id, now);
      return { ok: true, playerId };
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  let slug = "";
  let emitted: TournamentLiveEvent | null = null;

  const txResult = sqlite
    .transaction((): PlayerMutationResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
      if (!t) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Campeonato não encontrado.",
        };
      }
      slug = t.slug;

      const existing = db
        .select()
        .from(players)
        .where(
          and(
            eq(players.id, parsed.data.playerId),
            eq(players.tournamentId, t.id),
          ),
        )
        .get();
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
        const dup = db
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.tournamentId, t.id),
              eq(players.nickname, parsed.data.nickname),
            ),
          )
          .get();
        if (dup) {
          return {
            ok: false,
            code: "DUPLICATE_NICKNAME",
            error: `Nickname '${parsed.data.nickname}' já está em uso.`,
          };
        }
      }

      db.update(players)
        .set({
          ...(parsed.data.nickname !== undefined
            ? { nickname: parsed.data.nickname }
            : {}),
          ...(parsed.data.mmr !== undefined ? { mmr: parsed.data.mmr } : {}),
          ...(parsed.data.rankLabel !== undefined
            ? { rankLabel: parsed.data.rankLabel }
            : {}),
          ...(parsed.data.roles !== undefined
            ? { rolesJson: JSON.stringify(parsed.data.roles) }
            : {}),
        })
        .where(eq(players.id, existing.id))
        .run();

      emitted = buildRosterUpdatedEvent(t.id, now);
      return { ok: true, playerId: existing.id };
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): PlayerMutationResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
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

      const existing = db
        .select()
        .from(players)
        .where(
          and(
            eq(players.id, parsed.data.playerId),
            eq(players.tournamentId, t.id),
          ),
        )
        .get();
      if (!existing) {
        return {
          ok: false,
          code: "NOT_FOUND",
          error: "Jogador não encontrado.",
        };
      }

      const hasPick = db
        .select({ id: draftPicks.id })
        .from(draftPicks)
        .where(eq(draftPicks.playerId, existing.id))
        .get();
      if (hasPick) {
        return {
          ok: false,
          code: "PLAYER_IN_USE",
          error: "Jogador possui registro de pick no draft.",
        };
      }

      if (existing.isCaptain === 1 && existing.teamId) {
        db.update(teams)
          .set({ captainPlayerId: null })
          .where(eq(teams.id, existing.teamId))
          .run();
      }

      db.delete(players).where(eq(players.id, existing.id)).run();
      emitted = buildRosterUpdatedEvent(t.id, now);
      return { ok: true, playerId: existing.id };
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): CreateTeamResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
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

      const existingTeams = db
        .select()
        .from(teams)
        .where(eq(teams.tournamentId, t.id))
        .all();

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
        const cap = db
          .select()
          .from(players)
          .where(
            and(
              eq(players.id, parsed.data.captainPlayerId),
              eq(players.tournamentId, t.id),
              eq(players.status, "AVAILABLE"),
              eq(players.isCaptain, 0),
              isNull(players.teamId),
            ),
          )
          .get();

        if (!cap) {
          return {
            ok: false,
            code: "INVALID_CAPTAIN",
            error: "O jogador selecionado para capitão não está disponível.",
          };
        }
        captainId = cap.id;
      }

      db.insert(teams)
        .values({
          id: teamId,
          tournamentId: t.id,
          name: parsed.data.name,
          tag: parsed.data.tag,
          draftOrder: parsed.data.draftOrder,
          captainPlayerId: captainId,
          captainTokenHash: tokenHash,
          seed: null,
          createdAt: now,
        })
        .run();

      if (captainId) {
        db.update(players)
          .set({
            status: "DRAFTED",
            teamId,
            isCaptain: 1,
            draftSlot: 1,
            role: "CAPTAIN",
          })
          .where(eq(players.id, captainId))
          .run();
      }

      emitted = buildRosterUpdatedEvent(t.id, now);
      return { ok: true, teamId, captainToken: token };
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): TeamMutationResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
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

      const existing = db
        .select()
        .from(teams)
        .where(
          and(eq(teams.id, parsed.data.teamId), eq(teams.tournamentId, t.id)),
        )
        .get();
      if (!existing) {
        return { ok: false, code: "NOT_FOUND", error: "Time não encontrado." };
      }

      const otherTeams = db
        .select()
        .from(teams)
        .where(eq(teams.tournamentId, t.id))
        .all()
        .filter((tm) => tm.id !== existing.id);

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

      db.update(teams)
        .set({
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.tag !== undefined ? { tag: parsed.data.tag } : {}),
          ...(parsed.data.draftOrder !== undefined
            ? { draftOrder: parsed.data.draftOrder }
            : {}),
        })
        .where(eq(teams.id, existing.id))
        .run();

      emitted = buildRosterUpdatedEvent(t.id, now);
      return { ok: true, teamId: existing.id };
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): TeamMutationResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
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

      const existing = db
        .select()
        .from(teams)
        .where(
          and(eq(teams.id, parsed.data.teamId), eq(teams.tournamentId, t.id)),
        )
        .get();
      if (!existing) {
        return { ok: false, code: "NOT_FOUND", error: "Time não encontrado." };
      }

      db.update(players)
        .set({
          status: "AVAILABLE",
          teamId: null,
          isCaptain: 0,
          draftSlot: null,
          role: "MEMBER",
        })
        .where(eq(players.teamId, existing.id))
        .run();

      db.delete(teams).where(eq(teams.id, existing.id)).run();
      emitted = buildRosterUpdatedEvent(t.id, now);
      return { ok: true, teamId: existing.id };
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): TeamMutationResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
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

      const team = db
        .select()
        .from(teams)
        .where(
          and(eq(teams.id, parsed.data.teamId), eq(teams.tournamentId, t.id)),
        )
        .get();
      if (!team) {
        return { ok: false, code: "NOT_FOUND", error: "Time não encontrado." };
      }

      const candidate = db
        .select()
        .from(players)
        .where(
          and(
            eq(players.id, parsed.data.playerId),
            eq(players.tournamentId, t.id),
          ),
        )
        .get();
      if (
        !candidate ||
        candidate.status !== "AVAILABLE" ||
        candidate.isCaptain === 1 ||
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
        db.update(players)
          .set({
            status: "AVAILABLE",
            teamId: null,
            isCaptain: 0,
            draftSlot: null,
            role: "MEMBER",
          })
          .where(eq(players.id, team.captainPlayerId))
          .run();
      }

      db.update(players)
        .set({
          status: "DRAFTED",
          teamId: team.id,
          isCaptain: 1,
          draftSlot: 1,
          role: "CAPTAIN",
        })
        .where(eq(players.id, candidate.id))
        .run();

      db.update(teams)
        .set({ captainPlayerId: candidate.id })
        .where(eq(teams.id, team.id))
        .run();

      emitted = buildRosterUpdatedEvent(t.id, now);
      return { ok: true, teamId: team.id };
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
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

  const txResult = sqlite
    .transaction((): SetDraftOrdersResult => {
      const now = Date.now();
      const t = db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, parsed.data.tournamentId))
        .get();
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

      const existingTeams = db
        .select({ id: teams.id })
        .from(teams)
        .where(eq(teams.tournamentId, t.id))
        .all();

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
      db.update(teams)
        .set({ draftOrder: null })
        .where(eq(teams.tournamentId, t.id))
        .run();

      for (const entry of parsed.data.teamOrders) {
        db.update(teams)
          .set({ draftOrder: entry.draftOrder })
          .where(and(eq(teams.id, entry.teamId), eq(teams.tournamentId, t.id)))
          .run();
      }

      emitted = buildRosterUpdatedEvent(t.id, now);
      return { ok: true };
    })
    .immediate();

  if (txResult.ok && emitted) {
    tournamentEventBus.publish(parsed.data.tournamentId, emitted);
    revalidateRosterPaths(slug);
  }

  return txResult;
}

export type RegenerateCaptainTokenResult =
  | { ok: true; teamId: string; captainToken: string }
  | {
      ok: false;
      code: "UNAUTHORIZED" | "VALIDATION_ERROR" | "NOT_FOUND";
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

  const team = db
    .select({ id: teams.id, tournamentId: teams.tournamentId })
    .from(teams)
    .where(
      and(
        eq(teams.id, parsed.data.teamId),
        eq(teams.tournamentId, parsed.data.tournamentId),
      ),
    )
    .get();

  if (!team) {
    return { ok: false, code: "NOT_FOUND", error: "Time não encontrado." };
  }

  const { token, tokenHash } = generateCaptainToken();
  db.update(teams)
    .set({ captainTokenHash: tokenHash })
    .where(eq(teams.id, team.id))
    .run();

  return { ok: true, teamId: team.id, captainToken: token };
}
