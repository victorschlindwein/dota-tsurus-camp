import "server-only";
import {
  getTournamentPlayersPublic,
  getTournamentTeamsPublic,
} from "@/server/realtime/snapshot-builder";
import type { PlayerDTO, TeamDTO } from "@/types/domain";

export async function getTournamentRosterData(tournamentId: string): Promise<{
  teams: TeamDTO[];
  players: PlayerDTO[];
  availablePool: PlayerDTO[];
}> {
  const players = await getTournamentPlayersPublic(tournamentId);
  const teams = await getTournamentTeamsPublic(tournamentId, players);
  const availablePool = players.filter(
    (p) => p.status === "AVAILABLE" && !p.isCaptain && p.teamId === null,
  );
  return { teams, players, availablePool };
}
