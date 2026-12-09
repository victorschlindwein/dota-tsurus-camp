import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Crown,
  Link2,
  Radio,
  Shield,
  Sparkles,
  Swords,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";
import { getMemberPortalData } from "@/features/auth/auth-queries";
import { UserRoleBadge } from "@/features/auth/components/user-role-badge";
import {
  PickSourceBadge,
  PlayerRolesBadges,
  formatPlayerSkillMeta,
} from "@/features/draft/components/role-badge";
import {
  BotLobbyReadyBadge,
  DotaMedalBadge,
  SteamAvatar,
} from "@/features/steam/components/steam-badges";
import { SteamLinkCard } from "@/features/steam/components/steam-link-card";
import { TournamentStatusBadge } from "@/features/tournament/components/tournament-status-badge";
import { DRAFT_SESSION_STATE_LABEL } from "@/features/draft/components/draft-session-state-label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getBotAccountsStatus,
  getTournamentBotLobbyConfig,
} from "@/features/match/match-queries";
import { CaptainLobbyAccessClient } from "@/features/match/components/captain-lobby-access-client";
import { MatchSeriesSchedule } from "@/features/match/components/match-series-schedule";
import {
  ACTIVE_GAME_STATUSES,
  LOBBY_SIDE_LABEL,
  lobbySideForTeam,
} from "@/features/match/components/match-game-display";
import { getTournamentMatchesPublic } from "@/server/realtime/snapshot-builder";
import type { MatchStage, MatchStatus } from "@/types/domain";
import type { MatchDTO } from "@/types/realtime";

interface PortalBotContext {
  /** Partidas completas (com agenda e jogos) por id. */
  matchesById: Map<string, MatchDTO>;
  leadMinutes: number;
  walkoverMinutes: number;
}

/**
 * Agenda e jogos das séries dos próximos confrontos (Spec 09 §10.2). Os dados
 * do portal não trazem `games`; buscamos a lista pública do campeonato só
 * quando há confronto pendente. Falhas não derrubam o portal.
 */
async function loadPortalBotContext(tournamentIds: string[]): Promise<{
  byTournament: Map<string, PortalBotContext>;
  botPersonaName: string | null;
}> {
  const byTournament = new Map<string, PortalBotContext>();
  if (tournamentIds.length === 0) {
    return { byTournament, botPersonaName: null };
  }
  const [entries, accounts] = await Promise.all([
    Promise.all(
      tournamentIds.map(async (id) => {
        try {
          const [matches, config] = await Promise.all([
            getTournamentMatchesPublic(id),
            getTournamentBotLobbyConfig(id),
          ]);
          return [
            id,
            {
              matchesById: new Map(matches.map((m) => [m.id, m])),
              leadMinutes: config.leadMinutes,
              walkoverMinutes: config.noShowWalkoverMinutes,
            },
          ] as const;
        } catch {
          return null;
        }
      }),
    ),
    getBotAccountsStatus().catch(() => []),
  ]);
  for (const entry of entries) {
    if (entry) byTournament.set(entry[0], entry[1]);
  }
  const persona =
    accounts.find((a) => a.online)?.personaName ??
    accounts[0]?.personaName ??
    null;
  return { byTournament, botPersonaName: persona };
}

function PortalMatchGameInfo({
  match,
  myTeamId,
  teamLookup,
  context,
  botPersonaName,
  isCaptain,
  steamPending,
}: {
  match: MatchDTO;
  myTeamId: string | null;
  teamLookup: Record<string, { name: string; tag: string }>;
  context: PortalBotContext;
  botPersonaName: string | null;
  isCaptain: boolean;
  steamPending: boolean;
}) {
  const tagA = match.teamAId ? teamLookup[match.teamAId]?.tag : undefined;
  const tagB = match.teamBId ? teamLookup[match.teamBId]?.tag : undefined;
  const games = match.games ?? [];
  const nextGameRow =
    games.find((g) => g.gameNumber === match.nextGame?.gameNumber) ??
    games[0] ??
    null;
  const side = lobbySideForTeam(nextGameRow, match.teamAId === myTeamId);
  const captainGames = games
    .filter(
      (g) => g.status === "SCHEDULED" || ACTIVE_GAME_STATUSES.has(g.status),
    )
    .map((g) => ({ gameId: g.id, label: `Jogo ${g.gameNumber}` }));

  return (
    <div className="space-y-2">
      <MatchSeriesSchedule match={match} tagA={tagA} tagB={tagB} />
      {match.botEnabled ? (
        <div className="space-y-1.5 rounded-md border border-sky-500/30 bg-sky-950/20 px-2.5 py-2 text-[11px] leading-relaxed text-sky-100">
          <p>
            Você receberá um convite do bot
            {botPersonaName ? (
              <>
                {" "}
                <strong className="text-white">{botPersonaName}</strong>
              </>
            ) : null}{" "}
            no Dota 2 cerca de {context.leadMinutes} min antes de cada jogo.
            Fique no lado{" "}
            <strong className="text-white">{LOBBY_SIDE_LABEL[side]}</strong> do
            seu time.
          </p>
          <p className="font-semibold text-amber-200">
            Tolerância de {context.walkoverMinutes} min: time incompleto leva
            W.O. do jogo.
          </p>
          {steamPending ? (
            <p
              role="alert"
              className="flex items-start gap-1.5 rounded border border-amber-500/50 bg-amber-950/40 px-2 py-1.5 text-amber-100"
            >
              <AlertTriangle
                className="mt-px h-3.5 w-3.5 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              Peça ao admin para cadastrar sua Steam; sem isso o bot não cria a
              sala.
            </p>
          ) : null}
        </div>
      ) : null}
      {match.botEnabled && isCaptain && captainGames.length > 0 ? (
        <CaptainLobbyAccessClient games={captainGames} />
      ) : null}
    </div>
  );
}

const STAGE_LABELS: Record<MatchStage, string> = {
  GROUP_STAGE: "Fase de Grupos",
  UPPER_BRACKET: "Upper Bracket",
  LOWER_BRACKET: "Lower Bracket",
  GRAND_FINAL: "Grand Final",
};

const MATCH_STATUS_CONFIG: Record<
  MatchStatus,
  { label: string; variant: "muted" | "sky" | "live" | "radiant" }
> = {
  PENDING: { label: "Aguardando", variant: "muted" },
  READY: { label: "Pronta", variant: "sky" },
  LIVE: { label: "Ao Vivo", variant: "live" },
  FINISHED: { label: "Finalizada", variant: "radiant" },
};

function formatTeamLabel(
  teamId: string | null,
  lookup: Record<string, { name: string; tag: string }>,
): string {
  if (!teamId) return "A definir";
  const team = lookup[teamId];
  return team ? `[${team.tag}] ${team.name}` : "Time";
}

function MatchCompactCard({
  match,
  myTeamId,
  teamLookup,
}: {
  match: MatchDTO;
  myTeamId: string | null;
  teamLookup: Record<string, { name: string; tag: string }>;
}) {
  const statusCfg = MATCH_STATUS_CONFIG[match.status];
  const isWinner =
    match.status === "FINISHED" &&
    myTeamId !== null &&
    match.winnerTeamId === myTeamId;
  const isLoser =
    match.status === "FINISHED" &&
    myTeamId !== null &&
    match.loserTeamId === myTeamId;

  return (
    <div className="rounded-lg border border-slate-800 bg-[#090e18] p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-slate-400">
          {STAGE_LABELS[match.stage]} • R{match.roundNumber} • Md{match.bestOf}
        </span>
        <div className="flex items-center gap-1.5">
          {isWinner ? <Badge variant="radiant">Vitória</Badge> : null}
          {isLoser ? <Badge variant="dire">Derrota</Badge> : null}
          {match.isWalkover ? <Badge variant="muted">W.O.</Badge> : null}
          <Badge variant={statusCfg.variant}>{statusCfg.label}</Badge>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <span
          className={
            match.teamAId === myTeamId
              ? "font-bold text-amber-300 truncate"
              : "font-medium text-slate-200 truncate"
          }
        >
          {formatTeamLabel(match.teamAId, teamLookup)}
        </span>
        <span className="font-mono font-bold text-white tabular-nums shrink-0 px-2">
          {match.scoreTeamA} : {match.scoreTeamB}
        </span>
        <span
          className={
            match.teamBId === myTeamId
              ? "font-bold text-amber-300 truncate text-right"
              : "font-medium text-slate-200 truncate text-right"
          }
        >
          {formatTeamLabel(match.teamBId, teamLookup)}
        </span>
      </div>
    </div>
  );
}

export async function MemberPortalView() {
  const data = await getMemberPortalData();
  if (!data) {
    redirect("/login?redirect=/portal");
  }

  const { user, tournaments } = data;
  const { byTournament: botContexts, botPersonaName } =
    await loadPortalBotContext(
      tournaments
        .filter((entry) => entry.upcomingMatches.length > 0)
        .map((entry) => entry.tournament.id),
    );

  return (
    <div className="space-y-6">
      {/* Cabeçalho do Usuário Logado */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            {user.steamAvatarUrl ? (
              <SteamAvatar
                avatarUrl={user.steamAvatarUrl}
                size="lg"
                priority
                alt={`Avatar Steam de ${user.displayName}`}
              />
            ) : null}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <UserRoleBadge role={user.role} />
                <DotaMedalBadge rankTier={user.dotaRankTier} />
                <span className="font-mono text-xs text-slate-400">
                  @{user.username}
                </span>
              </div>
              <h1 className="text-xl font-bold text-white sm:text-2xl">
                Portal de {user.displayName}
              </h1>
              <p className="text-xs text-slate-400">
                Acompanhe seu status no pool, time atual, colegas de elenco,
                histórico de picks e confrontos dos campeonatos.
              </p>
            </div>
          </div>

          {user.role === "ADMIN" ? (
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
              >
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Painel Admin
              </Link>
              <Link
                href="/admin/players"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
              >
                <UserCheck
                  className="h-3.5 w-3.5 text-amber-400"
                  aria-hidden="true"
                />
                Gerenciar Jogadores
              </Link>
              <Link
                href="/admin/users"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
              >
                <Users
                  className="h-3.5 w-3.5 text-amber-400"
                  aria-hidden="true"
                />
                Gerenciar Usuários
              </Link>
            </div>
          ) : null}
        </div>

        {user.mustChangePassword ? (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-lg border border-amber-500/50 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200"
          >
            <AlertTriangle
              className="h-4 w-4 shrink-0 text-amber-400"
              aria-hidden="true"
            />
            <span>
              Sua senha foi definida ou redefinida por um administrador.
              Solicite ao admin uma atualização pessoal se necessário.
            </span>
          </div>
        ) : null}
      </section>

      {/* Integração Steam */}
      <SteamLinkCard
        steamId64={user.steamId64}
        steamAccountId32={user.steamAccountId32}
        steamProfileUrl={user.steamProfileUrl}
        steamPersonaName={user.steamPersonaName}
        steamAvatarUrl={user.steamAvatarUrl}
        dotaRankTier={user.dotaRankTier}
        steamSyncedAt={user.steamSyncedAt}
      />

      {/* Campeonatos */}
      {tournaments.length === 0 ? (
        <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">
            Nenhum campeonato cadastrado no momento.
          </p>
          <p className="text-xs text-slate-400">
            Quando um campeonato for criado pelo administrador, suas informações
            aparecerão aqui.
          </p>
        </section>
      ) : (
        <div className="space-y-6">
          {tournaments.map((entry) => {
            const {
              tournament,
              draftSession,
              myPlayer,
              captainTeam,
              myTeam,
              isMyDraftTurn,
              upcomingMatches,
              recentMatches,
              teamLookup,
              draftPicks,
            } = entry;

            const activeTeam = captainTeam ?? myTeam;
            const mySkillMeta = myPlayer
              ? formatPlayerSkillMeta(myPlayer.mmr, myPlayer.rankLabel)
              : null;

            return (
              <section
                key={tournament.id}
                className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-5"
              >
                {/* Cabeçalho do Campeonato */}
                <div className="flex flex-col gap-3 border-b border-slate-800/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-white">
                        {tournament.name}
                      </h2>
                      <TournamentStatusBadge status={tournament.status} />
                      {draftSession ? (
                        <Badge variant="muted">
                          Draft: {DRAFT_SESSION_STATE_LABEL[draftSession.state]}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="font-mono text-xs text-slate-400">
                      /{tournament.slug}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/t/${tournament.slug}/draft`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090e18] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
                    >
                      <Radio
                        className="h-3.5 w-3.5 text-amber-400"
                        aria-hidden="true"
                      />
                      Planilha ao Vivo
                    </Link>
                    <Link
                      href={`/t/${tournament.slug}/bracket`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090e18] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-300 transition-colors"
                    >
                      <Trophy
                        className="h-3.5 w-3.5 text-sky-400"
                        aria-hidden="true"
                      />
                      Grupos &amp; Playoffs
                    </Link>
                  </div>
                </div>

                {/* Alerta e CTA de Capitão */}
                {user.role === "CAPTAIN" && captainTeam ? (
                  <div
                    className={
                      isMyDraftTurn
                        ? "flex flex-col gap-3 rounded-xl border border-emerald-400/70 bg-emerald-950/30 p-4 sm:flex-row sm:items-center sm:justify-between"
                        : "flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
                    }
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={isMyDraftTurn ? "live" : "gold"}>
                          <Crown className="h-3 w-3" aria-hidden="true" />
                          Capitão • [{captainTeam.tag}] {captainTeam.name}
                        </Badge>
                        {isMyDraftTurn ? (
                          <span className="inline-flex items-center gap-1 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                            <Sparkles
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            É A SUA VEZ DE ESCOLHER!
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-slate-300">
                        {isMyDraftTurn
                          ? `Rodada ${draftSession?.currentRound ?? 1} ativa para seu time. Entre na sala do capitão agora para realizar o pick.`
                          : "Acesse sua sala exclusiva de capitão para acompanhar a ordem e draftar no seu turno."}
                      </p>
                    </div>

                    <Link
                      href={`/t/${tournament.slug}/captain`}
                      className={
                        isMyDraftTurn
                          ? "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 transition-colors"
                          : "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
                      }
                    >
                      <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                      Abrir Sala do Capitão
                    </Link>
                  </div>
                ) : null}

                <div className="grid gap-4 lg:grid-cols-2">
                  {/* Perfil no Pool / Jogador */}
                  <div className="rounded-xl border border-slate-800 bg-[#090e18] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                        <UserCheck
                          className="h-3.5 w-3.5 text-emerald-400"
                          aria-hidden="true"
                        />
                        Seu Perfil no Campeonato
                      </h3>
                      <a
                        href="#steam-link"
                        className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 hover:text-sky-200 transition-colors"
                      >
                        <Link2 className="h-3 w-3" aria-hidden="true" />
                        Atualizar / Vincular Steam
                      </a>
                    </div>

                    {myPlayer ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {myPlayer.steamAvatarUrl ? (
                              <SteamAvatar
                                avatarUrl={myPlayer.steamAvatarUrl}
                                size="sm"
                                alt=""
                              />
                            ) : null}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="truncate text-base font-bold text-white">
                                  {myPlayer.nickname}
                                </p>
                                <DotaMedalBadge
                                  rankTier={myPlayer.dotaRankTier}
                                  compact
                                />
                              </div>
                              <p className="text-xs text-slate-400 tabular-nums">
                                {mySkillMeta ?? "MMR/Rank não informado"}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <BotLobbyReadyBadge
                              ready={Boolean(myPlayer.botLobbyReady)}
                              compact
                            />
                            {myPlayer.isCaptain ? (
                              <Badge variant="gold">Capitão</Badge>
                            ) : myPlayer.status === "DRAFTED" ? (
                              <Badge variant="sky">DRAFTED</Badge>
                            ) : (
                              <Badge variant="radiant">AVAILABLE</Badge>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="block text-[11px] uppercase tracking-wider text-slate-400">
                            Posições Aptas
                          </span>
                          <PlayerRolesBadges roles={myPlayer.roles} />
                        </div>

                        {myPlayer.steamAccountId32 !== null &&
                        myPlayer.steamAccountId32 !== undefined ? (
                          <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                            AccountID32: {myPlayer.steamAccountId32}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-xs text-slate-400 leading-relaxed">
                          Sua conta não está vinculada a um jogador cadastrado
                          neste campeonato.
                        </p>
                        <p className="text-xs text-slate-300 leading-relaxed">
                          Vincule sua conta Steam na seção{" "}
                          <a
                            href="#steam-link"
                            className="font-semibold text-sky-300 underline hover:text-sky-200"
                          >
                            Integração Steam
                          </a>{" "}
                          para associação automática caso o organizador já tenha
                          cadastrado sua Steam no torneio.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Meu Time / Elenco */}
                  <div className="rounded-xl border border-slate-800 bg-[#090e18] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                        <Users
                          className="h-3.5 w-3.5 text-amber-400"
                          aria-hidden="true"
                        />
                        Seu Time Atual
                      </h3>
                      {activeTeam ? (
                        <div className="flex items-center gap-1.5">
                          {activeTeam.draftOrder !== null ? (
                            <Badge variant="muted" className="tabular-nums">
                              Pick #{activeTeam.draftOrder}
                            </Badge>
                          ) : null}
                          {activeTeam.seed !== null ? (
                            <Badge variant="gold" className="tabular-nums">
                              Seed #{activeTeam.seed}
                            </Badge>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {activeTeam ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-300">
                            {activeTeam.tag}
                          </span>
                          <span className="font-bold text-white text-sm">
                            {activeTeam.name}
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {activeTeam.roster.length === 0 ? (
                            <p className="text-xs text-slate-400">
                              Nenhum jogador no elenco ainda.
                            </p>
                          ) : (
                            activeTeam.roster.map((member) => {
                              const isMe = myPlayer?.id === member.id;
                              return (
                                <div
                                  key={member.id}
                                  className={
                                    isMe
                                      ? "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs"
                                      : "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0e1522] px-2.5 py-1.5 text-xs"
                                  }
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {member.steamAvatarUrl ? (
                                      <SteamAvatar
                                        avatarUrl={member.steamAvatarUrl}
                                        size="xs"
                                        alt=""
                                      />
                                    ) : null}
                                    {member.isCaptain ? (
                                      <Crown
                                        className="h-3 w-3 shrink-0 text-amber-400"
                                        aria-hidden="true"
                                      />
                                    ) : null}
                                    <span className="truncate font-semibold text-white">
                                      {member.nickname}
                                    </span>
                                    {isMe ? (
                                      <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                        Você
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <DotaMedalBadge
                                      rankTier={member.dotaRankTier}
                                      compact
                                    />
                                    <PlayerRolesBadges
                                      roles={member.roles}
                                      compact
                                    />
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {myPlayer?.status === "AVAILABLE"
                          ? "Você está disponível no pool aguardando o Snake Draft."
                          : "Você ainda não faz parte de nenhum time neste campeonato."}
                      </p>
                    )}
                  </div>
                </div>

                {/* Histórico de Picks + Confrontos */}
                <div className="grid gap-4 lg:grid-cols-3">
                  {/* Histórico de Picks Relevantes */}
                  <div className="rounded-xl border border-slate-800 bg-[#090e18] p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Swords
                        className="h-3.5 w-3.5 text-amber-400"
                        aria-hidden="true"
                      />
                      Picks do Time ({draftPicks.length})
                    </h3>

                    {draftPicks.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Nenhum pick registrado para seu time ou jogador ainda.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {draftPicks.map((pick) => (
                          <li
                            key={pick.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0e1522] px-2.5 py-2 text-xs"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[11px] text-amber-300 tabular-nums">
                                  R{pick.roundNumber} #{pick.pickIndex + 1}
                                </span>
                                <span className="truncate font-semibold text-white">
                                  {pick.playerNickname}
                                </span>
                              </div>
                              <PlayerRolesBadges
                                roles={pick.playerRoles}
                                compact
                              />
                            </div>
                            <PickSourceBadge source={pick.pickSource} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Próximos Confrontos */}
                  <div className="rounded-xl border border-slate-800 bg-[#090e18] p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <CalendarClock
                        className="h-3.5 w-3.5 text-sky-400"
                        aria-hidden="true"
                      />
                      Próximos Confrontos ({upcomingMatches.length})
                    </h3>

                    {upcomingMatches.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Nenhum confronto pendente ou ao vivo para seu time.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {upcomingMatches.map((match) => {
                          const context = botContexts.get(tournament.id);
                          const fullMatch =
                            context?.matchesById.get(match.id) ?? match;
                          return (
                            <div key={match.id} className="space-y-2">
                              <MatchCompactCard
                                match={fullMatch}
                                myTeamId={activeTeam?.id ?? null}
                                teamLookup={teamLookup}
                              />
                              {context ? (
                                <PortalMatchGameInfo
                                  match={fullMatch}
                                  myTeamId={activeTeam?.id ?? null}
                                  teamLookup={teamLookup}
                                  context={context}
                                  botPersonaName={botPersonaName}
                                  isCaptain={
                                    captainTeam !== null &&
                                    captainTeam.id === activeTeam?.id
                                  }
                                  steamPending={
                                    myPlayer !== null && !myPlayer.botLobbyReady
                                  }
                                />
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Resultados Recentes */}
                  <div className="rounded-xl border border-slate-800 bg-[#090e18] p-4 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <CheckCircle2
                        className="h-3.5 w-3.5 text-emerald-400"
                        aria-hidden="true"
                      />
                      Resultados Recentes ({recentMatches.length})
                    </h3>

                    {recentMatches.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Nenhuma partida finalizada do seu time ainda.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {recentMatches.map((match) => (
                          <MatchCompactCard
                            key={match.id}
                            match={match}
                            myTeamId={activeTeam?.id ?? null}
                            teamLookup={teamLookup}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MemberPortalSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-5">
        <Skeleton className="h-14 w-full rounded-lg" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
