"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/server/db/client";
import { matches, teams, tournaments } from "@/server/db/schema";
import {
  clearAdminSessionCookie,
  createAdminSessionCookie,
  requireAdmin,
  verifyAdminKey,
} from "@/server/auth/admin";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";
import {
  getTournamentMatchesPublic,
  getTournamentPlayersPublic,
  getTournamentTeamsPublic,
  recordTournamentEventInTx,
} from "@/server/realtime/snapshot-builder";
import { computeGroupStandings } from "./standings-engine";
import { generatePlayoffBracket } from "./bracket-engine";
import {
  adminLoginSchema,
  adminResolveTiebreakSchema,
  adminRevertToGroupStageSchema,
  advanceToPlayoffsSchema,
  createTournamentSchema,
  updateTournamentSettingsSchema,
} from "./tournament-schemas";
import { slugify } from "@/lib/utils";
import type { PlayoffSeriesBestOf } from "@/types/domain";
import type { TournamentLiveEvent } from "@/types/realtime";

export type AdminLoginActionResult =
  | { ok: true }
  | {
      ok: false;
      code: "VALIDATION_ERROR" | "INVALID_ADMIN_KEY";
      error: string;
    };

export async function loginAdminAction(
  _prevState: AdminLoginActionResult | null,
  formData: FormData,
): Promise<AdminLoginActionResult> {
  const parsed = adminLoginSchema.safeParse({
    adminKey: formData.get("adminKey") ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error:
        parsed.error.issues[0]?.message ?? "Informe a chave administrativa.",
    };
  }

  if (!verifyAdminKey(parsed.data.adminKey)) {
    return {
      ok: false,
      code: "INVALID_ADMIN_KEY",
      error: "Chave de administrador inválida.",
    };
  }

  await createAdminSessionCookie();
  revalidatePath("/admin");
  return { ok: true };
}

export async function logoutAdminAction(): Promise<{ ok: true }> {
  await clearAdminSessionCookie();
  revalidatePath("/admin");
  revalidatePath("/admin/login");
  return { ok: true };
}

export type CreateTournamentResult =
  | { ok: true; tournamentId: string; slug: string }
  | {
      ok: false;
      code: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_ERROR" | "SLUG_TAKEN";
      error: string;
    };

export async function createTournamentAction(
  input: unknown,
): Promise<CreateTournamentResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = createTournamentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  const baseSlug = parsed.data.slug ?? slugify(parsed.data.name);
  if (!baseSlug || baseSlug.length < 2) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: "Não foi possível gerar um slug válido a partir do nome.",
    };
  }

  const [existing] = await db
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(eq(tournaments.slug, baseSlug))
    .limit(1);

  if (existing) {
    return {
      ok: false,
      code: "SLUG_TAKEN",
      error: `Já existe um campeonato com o slug '${baseSlug}'.`,
    };
  }

  const now = Date.now();
  const id = crypto.randomUUID();
  await db.insert(tournaments).values({
    id,
    slug: baseSlug,
    name: parsed.data.name,
    status: "DRAFT_PENDING",
    structure: "ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM",
    draftPickSeconds: parsed.data.draftPickSeconds,
    groupBestOf: parsed.data.groupBestOf,
    playoffBestOf: parsed.data.playoffBestOf,
    grandFinalBestOf: parsed.data.grandFinalBestOf,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });

  revalidatePath("/");
  revalidatePath("/admin");
  return { ok: true, tournamentId: id, slug: baseSlug };
}

export type UpdateTournamentSettingsResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "INVALID_STATE";
      error: string;
    };

export async function updateTournamentSettingsAction(
  input: unknown,
): Promise<UpdateTournamentSettingsResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = updateTournamentSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Configuração inválida.",
    };
  }

  const [existing] = await db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, parsed.data.tournamentId))
    .limit(1);

  if (!existing) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Campeonato não encontrado.",
    };
  }

  if (
    parsed.data.groupBestOf !== undefined &&
    existing.status !== "DRAFT_PENDING" &&
    existing.status !== "DRAFT_ACTIVE"
  ) {
    return {
      ok: false,
      code: "INVALID_STATE",
      error:
        "O formato da fase de grupos só pode ser alterado antes da geração das partidas.",
    };
  }

  if (
    (parsed.data.playoffBestOf !== undefined ||
      parsed.data.grandFinalBestOf !== undefined) &&
    (existing.status === "PLAYOFFS" || existing.status === "FINISHED")
  ) {
    return {
      ok: false,
      code: "INVALID_STATE",
      error:
        "O formato dos playoffs só pode ser alterado antes de avançar para os playoffs.",
    };
  }

  await db
    .update(tournaments)
    .set({
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.draftPickSeconds !== undefined
        ? { draftPickSeconds: parsed.data.draftPickSeconds }
        : {}),
      ...(parsed.data.groupBestOf !== undefined
        ? { groupBestOf: parsed.data.groupBestOf }
        : {}),
      ...(parsed.data.playoffBestOf !== undefined
        ? { playoffBestOf: parsed.data.playoffBestOf }
        : {}),
      ...(parsed.data.grandFinalBestOf !== undefined
        ? { grandFinalBestOf: parsed.data.grandFinalBestOf }
        : {}),
      updatedAt: Date.now(),
    })
    .where(eq(tournaments.id, existing.id));

  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath(`/admin/t/${existing.slug}`);
  revalidatePath(`/t/${existing.slug}`);
  return { ok: true };
}

export type ResolveTiebreakResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "INVALID_PHASE"
        | "INCOMPLETE_GROUP_STAGE"
        | "INVALID_SEED_LIST";
      error: string;
    };

export async function adminResolveTiebreakAction(
  input: unknown,
): Promise<ResolveTiebreakResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = adminResolveTiebreakSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Ordem de seeds inválida.",
    };
  }

  let slug = "";
  let emittedEvent: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<ResolveTiebreakResult> => {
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
      if (t.status !== "GROUP_STAGE") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error: "O desempate manual só pode ser definido na fase de grupos.",
        };
      }

      const groupMatches = (await getTournamentMatchesPublic(t.id, tx)).filter(
        (m) => m.stage === "GROUP_STAGE",
      );
      if (groupMatches.some((m) => m.status !== "FINISHED")) {
        return {
          ok: false,
          code: "INCOMPLETE_GROUP_STAGE",
          error:
            "Conclua todas as partidas da fase de grupos antes de definir os seeds.",
        };
      }

      const currentTeams = await getTournamentTeamsPublic(t.id, undefined, tx);
      const validIds = new Set(currentTeams.map((team) => team.id));
      const uniqueInputIds = new Set(parsed.data.orderedTeamIds);

      if (
        uniqueInputIds.size !== currentTeams.length ||
        parsed.data.orderedTeamIds.length !== currentTeams.length ||
        parsed.data.orderedTeamIds.some((id) => !validIds.has(id))
      ) {
        return {
          ok: false,
          code: "INVALID_SEED_LIST",
          error:
            "A lista de seeds deve conter todos os times do campeonato exatamente uma vez.",
        };
      }

      for (let i = 0; i < parsed.data.orderedTeamIds.length; i++) {
        await tx
          .update(teams)
          .set({ seed: i + 1 })
          .where(
            and(
              eq(teams.id, parsed.data.orderedTeamIds[i]!),
              eq(teams.tournamentId, t.id),
            ),
          );
      }

      const allPlayers = await getTournamentPlayersPublic(t.id, tx);
      const updatedTeams = await getTournamentTeamsPublic(t.id, allPlayers, tx);
      const availablePool = allPlayers.filter(
        (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
      );
      emittedEvent = await recordTournamentEventInTx(tx, t.id, {
        type: "roster_updated",
        teams: updatedTeams,
        availablePool,
      });

      return { ok: true };
    },
  );

  if (txResult.ok && emittedEvent) {
    await publishTournamentEvent(parsed.data.tournamentId, emittedEvent);
    revalidatePath(`/t/${slug}/bracket`);
    revalidatePath(`/admin/t/${slug}`);
  }

  return txResult;
}

export type AdvanceToPlayoffsResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "INVALID_PHASE"
        | "INCOMPLETE_GROUP_STAGE"
        | "UNRESOLVED_TIE"
        | "INVALID_SEED_LIST";
      error: string;
    };

export async function advanceToPlayoffsAction(
  input: unknown,
): Promise<AdvanceToPlayoffsResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = advanceToPlayoffsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emittedEvent: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<AdvanceToPlayoffsResult> => {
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

      if (t.status !== "GROUP_STAGE") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error:
            "O campeonato precisa estar em GROUP_STAGE para avançar aos playoffs.",
        };
      }

      const allMatches = await getTournamentMatchesPublic(t.id, tx);
      const groupMatches = allMatches.filter((m) => m.stage === "GROUP_STAGE");
      if (
        groupMatches.length === 0 ||
        groupMatches.some((m) => m.status !== "FINISHED")
      ) {
        return {
          ok: false,
          code: "INCOMPLETE_GROUP_STAGE",
          error:
            "Todas as partidas da fase de grupos precisam estar finalizadas.",
        };
      }

      const currentTeams = await getTournamentTeamsPublic(t.id, undefined, tx);
      const validIds = new Set(currentTeams.map((team) => team.id));

      let orderedTeamIds: string[];

      if (parsed.data.manualSeedOrder) {
        const unique = new Set(parsed.data.manualSeedOrder);
        if (
          unique.size !== currentTeams.length ||
          parsed.data.manualSeedOrder.length !== currentTeams.length ||
          parsed.data.manualSeedOrder.some((id) => !validIds.has(id))
        ) {
          return {
            ok: false,
            code: "INVALID_SEED_LIST",
            error: "Ordem manual de seeds inválida.",
          };
        }
        orderedTeamIds = parsed.data.manualSeedOrder;
      } else {
        const { standings, hasUnresolvedTie } = computeGroupStandings(
          currentTeams.map((team) => ({
            id: team.id,
            name: team.name,
            tag: team.tag,
          })),
          groupMatches,
        );

        if (hasUnresolvedTie) {
          const preSeeded = currentTeams
            .filter((team) => team.seed !== null)
            .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999));

          const seedsValid =
            preSeeded.length === currentTeams.length &&
            preSeeded.every((team, idx) => team.seed === idx + 1);

          if (!seedsValid) {
            return {
              ok: false,
              code: "UNRESOLVED_TIE",
              error:
                "Existe empate absoluto após Total de Kills. Defina manualmente os seeds antes de gerar os playoffs.",
            };
          }
          orderedTeamIds = preSeeded.map((team) => team.id);
        } else {
          orderedTeamIds = standings.map((s) => s.teamId);
        }
      }

      for (let i = 0; i < orderedTeamIds.length; i++) {
        await tx
          .update(teams)
          .set({ seed: i + 1 })
          .where(
            and(eq(teams.id, orderedTeamIds[i]!), eq(teams.tournamentId, t.id)),
          );
      }

      const playoffMatches = generatePlayoffBracket({
        seededTeams: orderedTeamIds.map((teamId, idx) => ({
          teamId,
          seed: idx + 1,
        })),
        playoffBestOf: t.playoffBestOf as PlayoffSeriesBestOf,
        grandFinalBestOf: t.grandFinalBestOf as PlayoffSeriesBestOf,
        createId: () => crypto.randomUUID(),
      });

      if (playoffMatches.length > 0) {
        await tx.insert(matches).values(
          playoffMatches.map((m) => ({
            id: m.id,
            tournamentId: t.id,
            stage: m.stage,
            bracketSlot: m.bracketSlot,
            roundNumber: m.roundNumber,
            matchOrder: m.matchOrder,
            bestOf: m.bestOf,
            teamAId: m.teamAId,
            teamBId: m.teamBId,
            status: m.status,
            nextWinnerMatchId: m.nextWinnerMatchId,
            nextWinnerSlot: m.nextWinnerSlot,
            nextLoserMatchId: m.nextLoserMatchId,
            nextLoserSlot: m.nextLoserSlot,
            createdAt: now,
          })),
        );
      }

      await tx
        .update(tournaments)
        .set({ status: "PLAYOFFS", updatedAt: now })
        .where(eq(tournaments.id, t.id));

      const updatedTeams = await getTournamentTeamsPublic(t.id, undefined, tx);
      const updatedMatches = await getTournamentMatchesPublic(t.id, tx);

      emittedEvent = await recordTournamentEventInTx(
        tx,
        t.id,
        {
          type: "tournament_phase_changed",
          tournamentStatus: "PLAYOFFS",
          teams: updatedTeams,
          matches: updatedMatches,
        },
        now,
      );

      return { ok: true };
    },
  );

  if (txResult.ok && emittedEvent) {
    await publishTournamentEvent(parsed.data.tournamentId, emittedEvent);
    revalidatePath("/");
    revalidatePath("/admin");
    revalidatePath(`/t/${slug}`);
    revalidatePath(`/t/${slug}/bracket`);
    revalidatePath(`/admin/t/${slug}`);
  }

  return txResult;
}

export type RevertToGroupStageResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "INVALID_PHASE"
        | "CASCADE_CONFIRMATION_REQUIRED";
      error: string;
      impactedBracketSlots?: string[];
    };

export async function adminRevertToGroupStageAction(
  input: unknown,
): Promise<RevertToGroupStageResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const parsed = adminRevertToGroupStageSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Dados inválidos.",
    };
  }

  let slug = "";
  let emittedEvent: TournamentLiveEvent | null = null;

  const txResult = await db.transaction(
    async (tx): Promise<RevertToGroupStageResult> => {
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

      if (t.status !== "PLAYOFFS" && t.status !== "FINISHED") {
        return {
          ok: false,
          code: "INVALID_PHASE",
          error: "O campeonato não está em PLAYOFFS ou FINISHED.",
        };
      }

      const playoffMatches = (
        await getTournamentMatchesPublic(t.id, tx)
      ).filter((m) => m.stage !== "GROUP_STAGE");
      const startedOrFinished = playoffMatches.filter(
        (m) => m.status === "LIVE" || m.status === "FINISHED",
      );

      if (startedOrFinished.length > 0 && !parsed.data.confirmCascade) {
        return {
          ok: false,
          code: "CASCADE_CONFIRMATION_REQUIRED",
          error:
            "Existem partidas de playoffs em andamento ou finalizadas que serão removidas ao retornar à fase de grupos.",
          impactedBracketSlots: startedOrFinished.map(
            (m) => m.bracketSlot ?? m.id,
          ),
        };
      }

      await tx
        .delete(matches)
        .where(
          and(eq(matches.tournamentId, t.id), ne(matches.stage, "GROUP_STAGE")),
        );

      await tx
        .update(teams)
        .set({ seed: null })
        .where(eq(teams.tournamentId, t.id));

      await tx
        .update(tournaments)
        .set({ status: "GROUP_STAGE", updatedAt: now })
        .where(eq(tournaments.id, t.id));

      const updatedTeams = await getTournamentTeamsPublic(t.id, undefined, tx);
      const updatedMatches = await getTournamentMatchesPublic(t.id, tx);

      emittedEvent = await recordTournamentEventInTx(
        tx,
        t.id,
        {
          type: "tournament_phase_changed",
          tournamentStatus: "GROUP_STAGE",
          teams: updatedTeams,
          matches: updatedMatches,
        },
        now,
      );

      return { ok: true };
    },
  );

  if (txResult.ok && emittedEvent) {
    await publishTournamentEvent(parsed.data.tournamentId, emittedEvent);
    revalidatePath("/");
    revalidatePath("/admin");
    revalidatePath(`/t/${slug}`);
    revalidatePath(`/t/${slug}/bracket`);
    revalidatePath(`/admin/t/${slug}`);
  }

  return txResult;
}
