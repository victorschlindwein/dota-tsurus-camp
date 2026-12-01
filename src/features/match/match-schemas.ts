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
