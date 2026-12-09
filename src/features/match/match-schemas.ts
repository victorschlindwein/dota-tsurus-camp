import { z } from "zod";

export const setMatchLiveSchema = z.object({
  tournamentId: z.string().min(1),
  matchId: z.string().min(1),
  isLive: z.boolean().default(true),
});

export const recordMatchResultSchema = z
  .object({
    tournamentId: z.string().min(1),
    matchId: z.string().min(1),
    scoreTeamA: z.coerce.number().int().min(0).max(5),
    scoreTeamB: z.coerce.number().int().min(0).max(5),
    killsTeamA: z.coerce.number().int().min(0).max(500).default(0),
    killsTeamB: z.coerce.number().int().min(0).max(500).default(0),
    isWalkover: z.boolean().default(false),
    confirmCascade: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (val.isWalkover && (val.killsTeamA !== 0 || val.killsTeamB !== 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Partidas W.O. exigem killsTeamA = 0 e killsTeamB = 0.",
        path: ["isWalkover"],
      });
    }
  });

export const adminForceMatchWinnerSchema = z
  .object({
    tournamentId: z.string().min(1),
    matchId: z.string().min(1),
    winnerTeamId: z.string().min(1).nullable(),
    scoreTeamA: z.coerce.number().int().min(0).max(5).optional(),
    scoreTeamB: z.coerce.number().int().min(0).max(5).optional(),
    killsTeamA: z.coerce.number().int().min(0).max(500).default(0),
    killsTeamB: z.coerce.number().int().min(0).max(500).default(0),
    isWalkover: z.boolean().default(false),
    confirmCascade: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (val.isWalkover && (val.killsTeamA !== 0 || val.killsTeamB !== 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Partidas W.O. exigem killsTeamA = 0 e killsTeamB = 0.",
        path: ["isWalkover"],
      });
    }
  });

export const adminRevertMatchSchema = z.object({
  tournamentId: z.string().min(1),
  matchId: z.string().min(1),
  confirmCascade: z.boolean().default(false),
});

// ---------------------------------------------------------------------------
// Spec 09 — agenda dos jogos e bot de sala
// ---------------------------------------------------------------------------

/** Valor de `<input type="datetime-local">` (horário de Brasília, sem fuso). */
const localDateTimeSchema = z
  .string()
  .trim()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
    "Data/hora inválida (use AAAA-MM-DDTHH:mm).",
  );

export const scheduleModeSchema = z.enum(["AT_TIME", "AFTER_PREVIOUS"]);

const scheduleGameInputSchema = z
  .object({
    gameNumber: z.coerce.number().int().min(1).max(5),
    mode: scheduleModeSchema,
    scheduledAtLocal: localDateTimeSchema.nullable().default(null),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "AT_TIME" && !val.scheduledAtLocal) {
      ctx.addIssue({
        code: "custom",
        message: `Informe a data e o horário do jogo ${val.gameNumber}.`,
        path: ["scheduledAtLocal"],
      });
    }
  });

export const scheduleMatchSchema = z.object({
  tournamentId: z.string().min(1),
  matchId: z.string().min(1),
  botEnabled: z.boolean().default(false),
  games: z.array(scheduleGameInputSchema).min(1).max(5),
});

export const scheduleMatchGameSchema = z
  .object({
    gameId: z.string().min(1),
    mode: scheduleModeSchema,
    scheduledAtLocal: localDateTimeSchema.nullable().default(null),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "AT_TIME" && !val.scheduledAtLocal) {
      ctx.addIssue({
        code: "custom",
        message: "Informe a data e o horário do jogo.",
        path: ["scheduledAtLocal"],
      });
    }
  });

export const gameIdSchema = z.object({ gameId: z.string().min(1) });

export const matchIdSchema = z.object({ matchId: z.string().min(1) });

export const sendBotCommandSchema = z.object({
  gameId: z.string().min(1),
  command: z.enum(["CANCEL", "FORCE_START", "REINVITE"]),
});

export const setGameDotaMatchIdSchema = z.object({
  gameId: z.string().min(1),
  dotaMatchId: z
    .string()
    .trim()
    .regex(/^[1-9]\d{0,19}$/, "O match id deve conter apenas números."),
});

export const recordGameResultSchema = z
  .object({
    gameId: z.string().min(1),
    winnerTeamId: z.string().min(1),
    isWalkover: z.boolean().default(false),
    killsTeamA: z.coerce.number().int().min(0).max(500).default(0),
    killsTeamB: z.coerce.number().int().min(0).max(500).default(0),
    durationSeconds: z.coerce
      .number()
      .int()
      .min(0)
      .max(6 * 60 * 60)
      .nullable()
      .optional(),
    confirmCascade: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (val.isWalkover && (val.killsTeamA !== 0 || val.killsTeamB !== 0)) {
      ctx.addIssue({
        code: "custom",
        message: "Jogos W.O. exigem killsTeamA = 0 e killsTeamB = 0.",
        path: ["isWalkover"],
      });
    }
  });

export const revertGameWalkoverSchema = z.object({
  gameId: z.string().min(1),
  mode: z.enum(["REPLAY", "VOID"]),
  confirmCascade: z.boolean().default(false),
});

/** `BotLobbyConfig` (§3.2) — chaves ausentes usam os padrões do bot. */
export const botLobbyConfigSchema = z
  .object({
    serverRegion: z.number().int().min(0).max(255).optional(),
    visibility: z.enum(["PUBLIC", "FRIENDS", "UNLISTED"]).optional(),
    allowSpectating: z.boolean().optional(),
    pauseSetting: z.enum(["UNLIMITED", "LIMITED", "DISABLED"]).optional(),
    dotaTvDelay: z
      .union([z.literal(10), z.literal(120), z.literal(300)])
      .optional(),
    usePassword: z.boolean().optional(),
    leadMinutes: z.number().int().min(0).max(60).optional(),
    noShowWalkoverMinutes: z.number().int().min(5).max(60).optional(),
    noShowWarningMinutes: z.number().int().min(0).max(60).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const deadline = val.noShowWalkoverMinutes ?? 10;
    if (
      val.noShowWarningMinutes !== undefined &&
      val.noShowWarningMinutes >= deadline
    ) {
      ctx.addIssue({
        code: "custom",
        message: "O aviso precisa vir antes do prazo do W.O.",
        path: ["noShowWarningMinutes"],
      });
    }
  });

export const updateBotLobbyConfigSchema = z.object({
  tournamentId: z.string().min(1),
  config: botLobbyConfigSchema,
});
