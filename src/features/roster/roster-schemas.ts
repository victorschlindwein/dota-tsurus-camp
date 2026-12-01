import { z } from "zod";
import { normalizePlayerRoles } from "../../lib/utils.ts";

export const playerRoleSchema = z.enum([
  "POS_1",
  "POS_2",
  "POS_3",
  "POS_4",
  "POS_5",
]);

export const playerRolesSchema = z
  .array(playerRoleSchema)
  .min(1, "Selecione pelo menos uma posição.")
  .max(5, "Selecione no máximo 5 posições.")
  .transform((roles) => normalizePlayerRoles(roles))
  .refine((roles) => roles.length >= 1 && roles.length <= 5, {
    message: "Selecione entre 1 e 5 posições válidas.",
  });

const optionalMmrSchema = z.preprocess((val) => {
  if (val === "" || val === undefined || val === null) return null;
  return val;
}, z.coerce.number().int().min(0, "MMR deve ser >= 0.").max(20000).nullable());

const optionalTextSchema = z.preprocess((val) => {
  if (typeof val !== "string") return val ?? null;
  const trimmed = val.trim();
  return trimmed.length === 0 ? null : trimmed;
}, z.string().max(40).nullable());

const optionalSteamIdentifierSchema = z.preprocess((val) => {
  if (typeof val !== "string") return val ?? null;
  const trimmed = val.trim();
  return trimmed.length === 0 ? null : trimmed;
}, z.string().max(300, "O identificador Steam é muito longo.").nullable());

export const createPlayerSchema = z.object({
  tournamentId: z.string().min(1),
  nickname: z.string().trim().min(1, "Nickname obrigatório.").max(40),
  mmr: optionalMmrSchema.default(null),
  rankLabel: optionalTextSchema.default(null),
  roles: playerRolesSchema,
  steamIdentifier: optionalSteamIdentifierSchema.default(null),
});

export const updatePlayerSchema = z.object({
  tournamentId: z.string().min(1),
  playerId: z.string().min(1),
  nickname: z.string().trim().min(1).max(40).optional(),
  mmr: optionalMmrSchema.optional(),
  rankLabel: optionalTextSchema.optional(),
  roles: playerRolesSchema.optional(),
  steamIdentifier: optionalSteamIdentifierSchema.optional(),
  clearSteam: z.boolean().optional(),
});

export const deletePlayerSchema = z.object({
  tournamentId: z.string().min(1),
  playerId: z.string().min(1),
});

export const createTeamSchema = z.object({
  tournamentId: z.string().min(1),
  name: z.string().trim().min(2, "Nome do time obrigatório.").max(50),
  tag: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Tag deve ter entre 2 e 8 caracteres.")
    .max(8),
  draftOrder: z
    .preprocess(
      (val) => (val === "" || val === undefined || val === null ? null : val),
      z.coerce.number().int().min(1).nullable(),
    )
    .default(null),
  captainPlayerId: z
    .preprocess(
      (val) => (val === "" || val === undefined || val === null ? null : val),
      z.string().min(1).nullable(),
    )
    .default(null),
});

export const updateTeamSchema = z.object({
  tournamentId: z.string().min(1),
  teamId: z.string().min(1),
  name: z.string().trim().min(2).max(50).optional(),
  tag: z.string().trim().toUpperCase().min(2).max(8).optional(),
  draftOrder: z
    .preprocess(
      (val) => (val === "" || val === undefined || val === null ? null : val),
      z.coerce.number().int().min(1).nullable(),
    )
    .optional(),
});

export const deleteTeamSchema = z.object({
  tournamentId: z.string().min(1),
  teamId: z.string().min(1),
});

export const assignCaptainSchema = z.object({
  tournamentId: z.string().min(1),
  teamId: z.string().min(1),
  playerId: z.string().min(1),
});

export const setTeamDraftOrdersSchema = z.object({
  tournamentId: z.string().min(1),
  teamOrders: z
    .array(
      z.object({
        teamId: z.string().min(1),
        draftOrder: z.number().int().min(1),
      }),
    )
    .min(4),
});

export const regenerateCaptainTokenSchema = z.object({
  tournamentId: z.string().min(1),
  teamId: z.string().min(1),
});
