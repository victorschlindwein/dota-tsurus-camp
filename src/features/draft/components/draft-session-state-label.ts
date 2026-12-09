import type { DraftSessionState } from "@/types/domain";

/** Rótulos em português do estado da sessão de draft, para exibição ao usuário. */
export const DRAFT_SESSION_STATE_LABEL: Record<DraftSessionState, string> = {
  PENDING: "Aguardando início",
  ACTIVE: "Em andamento",
  PAUSED: "Pausado",
  COMPLETED: "Concluído",
};
