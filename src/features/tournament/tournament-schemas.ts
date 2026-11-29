import { z } from "zod";

export const createTournamentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nome deve ter pelo menos 2 caracteres.")
    .max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9-]+$/,
      "Slug deve conter apenas letras minúsculas, números e hífens.",
    )
    .min(2)
    .max(80)
    .optional(),
  draftPickSeconds: z.coerce
    .number()
    .int()
    .min(5, "Tempo mínimo por pick é 5 segundos.")
    .max(300)
    .default(60),
  groupBestOf: z.coerce
    .number()
    .int()
    .refine((v): v is 1 | 2 | 3 => v === 1 || v === 2 || v === 3, {
      message: "Formato da fase de grupos deve ser Md1, Md2 ou Md3.",
    })
    .default(1),
  playoffBestOf: z.coerce
    .number()
    .int()
    .refine((v): v is 1 | 3 | 5 => v === 1 || v === 3 || v === 5, {
      message: "Formato dos playoffs deve ser Md1, Md3 ou Md5.",
    })
    .default(3),
  grandFinalBestOf: z.coerce
    .number()
    .int()
    .refine((v): v is 1 | 3 | 5 => v === 1 || v === 3 || v === 5, {
      message: "Formato da Grand Final deve ser Md1, Md3 ou Md5.",
    })
    .default(3),
});

export const updateTournamentSettingsSchema = z.object({
  tournamentId: z.string().min(1),
  name: z.string().trim().min(2).max(100).optional(),
  draftPickSeconds: z.coerce.number().int().min(5).max(300).optional(),
  groupBestOf: z.coerce
    .number()
    .int()
    .refine((v): v is 1 | 2 | 3 => v === 1 || v === 2 || v === 3)
    .optional(),
  playoffBestOf: z.coerce
    .number()
    .int()
    .refine((v): v is 1 | 3 | 5 => v === 1 || v === 3 || v === 5)
    .optional(),
  grandFinalBestOf: z.coerce
    .number()
    .int()
    .refine((v): v is 1 | 3 | 5 => v === 1 || v === 3 || v === 5)
    .optional(),
});

export const adminLoginSchema = z.object({
  adminKey: z.string().trim().min(1, "Informe a chave de administrador."),
});

export const adminResolveTiebreakSchema = z.object({
  tournamentId: z.string().min(1),
  orderedTeamIds: z.array(z.string().min(1)).min(4),
});

export const advanceToPlayoffsSchema = z.object({
  tournamentId: z.string().min(1),
  manualSeedOrder: z.array(z.string().min(1)).min(4).optional(),
});

export const adminRevertToGroupStageSchema = z.object({
  tournamentId: z.string().min(1),
  confirmCascade: z.boolean().default(false),
});
