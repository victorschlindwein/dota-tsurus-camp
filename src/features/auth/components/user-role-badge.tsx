import { Badge, type BadgeVariant } from "@/components/ui/badge";
import type { UserRole } from "@/types/domain";

const ROLE_BADGE_VARIANT: Record<UserRole, BadgeVariant> = {
  ADMIN: "gold",
  CAPTAIN: "sky",
  MEMBER: "muted",
};

export function UserRoleBadge({ role }: { role: UserRole }) {
  return <Badge variant={ROLE_BADGE_VARIANT[role]}>{role}</Badge>;
}
