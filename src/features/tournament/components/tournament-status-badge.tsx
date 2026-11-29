import { Badge, type BadgeVariant } from "@/components/ui/badge";
import type { TournamentStatus } from "@/types/domain";

const STATUS_CONFIG: Record<
  TournamentStatus,
  { label: string; variant: BadgeVariant }
> = {
  DRAFT_PENDING: { label: "Pré-Draft", variant: "muted" },
  DRAFT_ACTIVE: { label: "Draft ao Vivo", variant: "gold" },
  GROUP_STAGE: { label: "Fase de Grupos", variant: "sky" },
  PLAYOFFS: { label: "Playoffs", variant: "live" },
  FINISHED: { label: "Finalizado", variant: "radiant" },
};

export function TournamentStatusBadge({
  status,
}: {
  status: TournamentStatus;
}) {
  const cfg = STATUS_CONFIG[status];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}
