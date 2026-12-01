import { z } from "zod";

export const startDraftSchema = z.object({
  tournamentId: z.string().min(1),
});

export const pauseDraftSchema = z.object({
  tournamentId: z.string().min(1),
});

export const resumeDraftSchema = z.object({
  tournamentId: z.string().min(1),
});

export const submitCaptainPickSchema = z.object({
  tournamentId: z.string().min(1),
  teamId: z.string().min(1),
  playerId: z.string().min(1),
  // Optional legacy field ignored by server RBAC (session-based captain auth is enforced)
  token: z.string().min(1).optional(),
});

export const adminOverridePickSchema = z.object({
  tournamentId: z.string().min(1),
  playerId: z.string().min(1),
});

export const adminRevertLastPickSchema = z.object({
  tournamentId: z.string().min(1),
});

export const adminReplacePickSchema = z.object({
  tournamentId: z.string().min(1),
  pickIndex: z.coerce.number().int().min(0),
  newPlayerId: z.string().min(1),
});

export const adminSetDraftStateSchema = z.object({
  tournamentId: z.string().min(1),
  state: z.enum(["ACTIVE", "PAUSED"]).optional(),
  remainingSeconds: z.coerce.number().int().min(5).max(600).optional(),
});
