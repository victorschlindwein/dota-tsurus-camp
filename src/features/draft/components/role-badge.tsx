import { Badge } from "@/components/ui/badge";
import {
  PLAYER_ROLE_LABELS,
  PLAYER_ROLE_SHORT_LABELS,
  normalizePlayerRoles,
} from "@/lib/utils";
import type { PickSource, PlayerRole } from "@/types/domain";

const ROLE_COLORS: Record<PlayerRole, string> = {
  POS_1: "bg-rose-500/15 text-rose-300 border-rose-500/35",
  POS_2: "bg-amber-500/15 text-amber-300 border-amber-500/35",
  POS_3: "bg-orange-500/15 text-orange-300 border-orange-500/35",
  POS_4: "bg-sky-500/15 text-sky-300 border-sky-500/35",
  POS_5: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
};

export function PlayerRoleBadge({
  role,
  compact = false,
}: {
  role: PlayerRole;
  compact?: boolean;
}) {
  return (
    <span
      title={PLAYER_ROLE_LABELS[role]}
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${ROLE_COLORS[role]}`}
    >
      {compact ? PLAYER_ROLE_SHORT_LABELS[role] : PLAYER_ROLE_LABELS[role]}
    </span>
  );
}

/**
 * Renders 1..5 player roles in canonical POS_1..POS_5 order, collapsing all 5 into a Flex badge.
 */
export function PlayerRolesBadges({
  roles,
  compact = false,
}: {
  roles: ReadonlyArray<PlayerRole>;
  compact?: boolean;
}) {
  const normalized = normalizePlayerRoles(roles);
  const effectiveRoles: PlayerRole[] =
    normalized.length > 0 ? normalized : ["POS_1"];

  if (effectiveRoles.length === 5) {
    return (
      <span
        title="Apto em todas as posições: Pos 1, Pos 2, Pos 3, Pos 4, Pos 5"
        aria-label="Apto em todas as 5 posições"
        className="inline-flex items-center rounded border border-violet-400/45 bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-violet-200 whitespace-nowrap"
      >
        {compact ? "Todas (P1–P5)" : "Flex (Todas)"}
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {effectiveRoles.map((role) => (
        <PlayerRoleBadge key={role} role={role} compact={compact} />
      ))}
    </div>
  );
}

export function formatPlayerSkillMeta(
  mmr: number | null,
  rankLabel: string | null,
): string | null {
  if (mmr !== null && rankLabel) {
    return `${rankLabel} • ${mmr.toLocaleString("pt-BR")} MMR`;
  }
  if (rankLabel) return rankLabel;
  if (mmr !== null) return `${mmr.toLocaleString("pt-BR")} MMR`;
  return null;
}

export function PickSourceBadge({ source }: { source: PickSource }) {
  if (source === "AUTO_TIMEOUT") {
    return <Badge variant="dire">Auto-Pick</Badge>;
  }
  if (source === "ADMIN_OVERRIDE") {
    return <Badge variant="sky">Admin</Badge>;
  }
  return null;
}
