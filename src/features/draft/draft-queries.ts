import "server-only";
import {
  resolveCaptainBySlugAndToken,
  type ResolvedCaptainContext,
} from "@/server/auth/captain";
import { buildTournamentSnapshotBySlug } from "@/server/realtime/snapshot-builder";
import type { TournamentSnapshotDTO } from "@/types/realtime";

export async function getLiveDraftBoardData(
  slug: string,
): Promise<TournamentSnapshotDTO | null> {
  return buildTournamentSnapshotBySlug(slug);
}

export async function getCaptainDraftRoomData(
  slug: string,
  token: string,
): Promise<{
  snapshot: TournamentSnapshotDTO;
  captain: ResolvedCaptainContext;
} | null> {
  const captain = await resolveCaptainBySlugAndToken(slug, token);
  if (!captain) return null;

  const snapshot = await buildTournamentSnapshotBySlug(slug);
  if (!snapshot) return null;

  return { snapshot, captain };
}
