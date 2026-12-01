import "server-only";
import { computeGroupStandings } from "@/features/tournament/standings-engine";
import {
  getTournamentMatchesPublic,
  getTournamentTeamsPublic,
} from "@/server/realtime/snapshot-builder";
import type { GroupStandingRowDTO, MatchDTO } from "@/types/realtime";

export async function getTournamentMatchesData(tournamentId: string): Promise<{
  matches: MatchDTO[];
  standings: GroupStandingRowDTO[];
  hasUnresolvedTie: boolean;
}> {
  const teams = await getTournamentTeamsPublic(tournamentId);
  const matches = await getTournamentMatchesPublic(tournamentId);
  const { standings, hasUnresolvedTie } = computeGroupStandings(
    teams.map((t) => ({ id: t.id, name: t.name, tag: t.tag })),
    matches,
  );
  return { matches, standings, hasUnresolvedTie };
}
