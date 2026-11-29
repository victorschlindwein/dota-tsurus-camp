import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { db, sqlite } from "./client.ts";
import { players, teams, tournaments } from "./schema.ts";
import { normalizePlayerRoles } from "../../lib/utils.ts";
import type { PlayerRole } from "../../types/domain.ts";

export interface SeedOptions {
  teamCount?: number;
  slug?: string;
  name?: string;
  draftPickSeconds?: number;
  resetIfExists?: boolean;
}

export interface SeedResult {
  created: boolean;
  tournamentId: string;
  slug: string;
  teamCount: number;
  playerCount: number;
  captainLinks: Array<{
    teamTag: string;
    captainNickname: string;
    token: string;
  }>;
}

const DEFAULT_TEAM_TEMPLATES: Array<{
  name: string;
  tag: string;
  captain: string;
  roles: PlayerRole[];
  mmr: number | null;
  rankLabel: string | null;
}> = [
  {
    name: "Tsurus Prime",
    tag: "TSR",
    captain: "Rovaris",
    roles: ["POS_1"],
    mmr: 6450,
    rankLabel: "Immortal",
  },
  {
    name: "Brusque Gaming",
    tag: "BRQ",
    captain: "KuroBR",
    roles: ["POS_2", "POS_4"],
    mmr: 5820,
    rankLabel: "Divine V",
  },
  {
    name: "Vale dos Tsurus",
    tag: "VLT",
    captain: "DendiSul",
    roles: ["POS_3", "POS_4", "POS_5"],
    mmr: null,
    rankLabel: "Tier A",
  },
  {
    name: "Itajai Radiant",
    tag: "ITJ",
    captain: "MiranaSC",
    roles: ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"],
    mmr: 5100,
    rankLabel: null,
  },
  {
    name: "Guabiruba Dire",
    tag: "GBR",
    captain: "PudgeMaster",
    roles: ["POS_4", "POS_5"],
    mmr: 4650,
    rankLabel: "Ancient IV",
  },
  {
    name: "Azambuja Roshans",
    tag: "AZR",
    captain: "AegisHunter",
    roles: ["POS_1", "POS_2", "POS_3", "POS_4"],
    mmr: null,
    rankLabel: null,
  },
  {
    name: "Santa Luzia Ancient",
    tag: "SLA",
    captain: "StormChaser",
    roles: ["POS_2", "POS_3"],
    mmr: 5300,
    rankLabel: "Divine II",
  },
  {
    name: "Dom Joaquim Carry",
    tag: "DJC",
    captain: "LinaFire",
    roles: ["POS_3"],
    mmr: 4200,
    rankLabel: "Ancient I",
  },
];

const POOL_PLAYER_SEED: Array<{
  nickname: string;
  roles: PlayerRole[];
  mmr: number | null;
  rankLabel: string | null;
}> = [
  {
    nickname: "JuggernautSC",
    roles: ["POS_1", "POS_2"],
    mmr: 5900,
    rankLabel: "Divine V",
  },
  {
    nickname: "InvokerBrusque",
    roles: ["POS_2", "POS_4"],
    mmr: 6150,
    rankLabel: "Immortal",
  },
  {
    nickname: "AxeDoVale",
    roles: ["POS_3"],
    mmr: 4850,
    rankLabel: "Ancient V",
  },
  {
    nickname: "RubickLoko",
    roles: ["POS_4", "POS_5"],
    mmr: 5250,
    rankLabel: "Divine II",
  },
  {
    nickname: "CrystalDama",
    roles: ["POS_5", "POS_4"],
    mmr: null,
    rankLabel: "Tier B",
  },
  { nickname: "PhantomBr", roles: ["POS_1"], mmr: 5400, rankLabel: null },
  {
    nickname: "ShadowFiendX",
    roles: ["POS_1", "POS_2", "POS_3"],
    mmr: null,
    rankLabel: "Divine I",
  },
  {
    nickname: "TideDoItajai",
    roles: ["POS_3", "POS_4"],
    mmr: 4300,
    rankLabel: "Ancient II",
  },
  {
    nickname: "EarthshakerBR",
    roles: ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"],
    mmr: null,
    rankLabel: null,
  },
  {
    nickname: "DazzleCura",
    roles: ["POS_5"],
    mmr: 3950,
    rankLabel: "Legend V",
  },
  {
    nickname: "AntiMageTurbo",
    roles: ["POS_1"],
    mmr: 6020,
    rankLabel: "Immortal",
  },
  {
    nickname: "PuckFantasma",
    roles: ["POS_2", "POS_3", "POS_4"],
    mmr: 5550,
    rankLabel: "Divine III",
  },
  {
    nickname: "MarsArena",
    roles: ["POS_3", "POS_5"],
    mmr: 4700,
    rankLabel: "Ancient IV",
  },
  {
    nickname: "HoodwinkSul",
    roles: ["POS_2", "POS_4", "POS_5"],
    mmr: null,
    rankLabel: "Tier A",
  },
  {
    nickname: "OracleSave",
    roles: ["POS_4", "POS_5"],
    mmr: 5050,
    rankLabel: "Divine I",
  },
  {
    nickname: "SlarkNoturno",
    roles: ["POS_1", "POS_3"],
    mmr: 4950,
    rankLabel: null,
  },
  {
    nickname: "EmberChama",
    roles: ["POS_1", "POS_2", "POS_3", "POS_4"],
    mmr: 5720,
    rankLabel: "Divine IV",
  },
  {
    nickname: "CentaurStomp",
    roles: ["POS_3"],
    mmr: null,
    rankLabel: "Ancient III",
  },
  {
    nickname: "TinyToss",
    roles: ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"],
    mmr: 5350,
    rankLabel: "Divine II",
  },
  { nickname: "LionFinger", roles: ["POS_5"], mmr: null, rankLabel: null },
  {
    nickname: "LunaEclipse",
    roles: ["POS_1"],
    mmr: 4450,
    rankLabel: "Ancient III",
  },
  {
    nickname: "ZeusRaio",
    roles: ["POS_2", "POS_4"],
    mmr: 4600,
    rankLabel: "Ancient IV",
  },
  {
    nickname: "PrimalBeastSC",
    roles: ["POS_2", "POS_3", "POS_4", "POS_5"],
    mmr: 5610,
    rankLabel: "Divine IV",
  },
  {
    nickname: "BountyTrack",
    roles: ["POS_3", "POS_4"],
    mmr: 4100,
    rankLabel: "Ancient I",
  },
  {
    nickname: "WitchDoctorBR",
    roles: ["POS_5"],
    mmr: 4780,
    rankLabel: "Ancient IV",
  },
  {
    nickname: "FacelessChrono",
    roles: ["POS_1"],
    mmr: 6320,
    rankLabel: "Immortal",
  },
  {
    nickname: "QopSonic",
    roles: ["POS_2", "POS_4"],
    mmr: null,
    rankLabel: "Tier S",
  },
  {
    nickname: "DoomBrusque",
    roles: ["POS_1", "POS_3", "POS_5"],
    mmr: 5120,
    rankLabel: "Divine I",
  },
  {
    nickname: "TuskSnowball",
    roles: ["POS_3", "POS_4", "POS_5"],
    mmr: 4880,
    rankLabel: "Ancient V",
  },
  {
    nickname: "JakiroGelo",
    roles: ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"],
    mmr: null,
    rankLabel: "Legend IV",
  },
];

const ROLES: PlayerRole[] = ["POS_1", "POS_2", "POS_3", "POS_4", "POS_5"];

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function seedDatabase(options: SeedOptions = {}): SeedResult {
  const teamCount = options.teamCount ?? 6;
  if (!Number.isInteger(teamCount) || teamCount < 4) {
    throw new Error(`teamCount must be an integer >= 4 (got ${teamCount})`);
  }

  const slug = options.slug ?? "tsurus-cup-01";
  const name = options.name ?? "Tsurus Brusque Cup #01";
  const draftPickSeconds = options.draftPickSeconds ?? 60;

  const existing = db
    .select({ id: tournaments.id, slug: tournaments.slug })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .get();

  if (existing && !options.resetIfExists) {
    const existingTeams = db
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.tournamentId, existing.id))
      .all();
    const existingPlayers = db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.tournamentId, existing.id))
      .all();

    return {
      created: false,
      tournamentId: existing.id,
      slug: existing.slug,
      teamCount: existingTeams.length,
      playerCount: existingPlayers.length,
      captainLinks: [],
    };
  }

  const runSeedTx = sqlite.transaction(() => {
    if (existing && options.resetIfExists) {
      db.delete(tournaments).where(eq(tournaments.id, existing.id)).run();
    }

    const now = Date.now();
    const tournamentId = crypto.randomUUID();

    db.insert(tournaments)
      .values({
        id: tournamentId,
        slug,
        name,
        status: "DRAFT_PENDING",
        structure: "ROUND_ROBIN_TO_ASYMMETRIC_DOUBLE_ELIM",
        draftPickSeconds,
        groupBestOf: 1,
        playoffBestOf: 3,
        grandFinalBestOf: 3,
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const captainLinks: SeedResult["captainLinks"] = [];

    for (let i = 0; i < teamCount; i++) {
      const tpl = DEFAULT_TEAM_TEMPLATES[i];
      const teamId = crypto.randomUUID();
      const captainId = crypto.randomUUID();
      const teamName = tpl ? tpl.name : `Tsurus Squad ${i + 1}`;
      const teamTag = tpl ? tpl.tag : `TS${i + 1}`;
      const captainNickname = tpl ? tpl.captain : `Capitao${i + 1}`;
      const captainRoles = normalizePlayerRoles(
        tpl
          ? tpl.roles
          : [ROLES[i % ROLES.length]!, ROLES[(i + 2) % ROLES.length]!],
      );
      const captainMmr = tpl ? tpl.mmr : 4500 + i * 150;
      const captainRank = tpl ? tpl.rankLabel : "Ancient III";

      const token = `cap-${slug}-${i + 1}`;
      const tokenHash = sha256(token);

      db.insert(teams)
        .values({
          id: teamId,
          tournamentId,
          name: teamName,
          tag: teamTag,
          draftOrder: i + 1,
          captainPlayerId: captainId,
          captainTokenHash: tokenHash,
          seed: null,
          createdAt: now,
        })
        .run();

      db.insert(players)
        .values({
          id: captainId,
          tournamentId,
          nickname: captainNickname,
          mmr: captainMmr,
          rankLabel: captainRank,
          rolesJson: JSON.stringify(captainRoles),
          status: "DRAFTED",
          teamId,
          isCaptain: 1,
          draftSlot: 1,
          role: "CAPTAIN",
          createdAt: now,
        })
        .run();

      captainLinks.push({ teamTag, captainNickname, token });
    }

    const desiredPoolCount = Math.max(30, teamCount * 4 + 6);
    for (let i = 0; i < desiredPoolCount; i++) {
      const base = POOL_PLAYER_SEED[i];
      const nickname = base ? base.nickname : `TsurusPlayer${i + 1}`;
      const fallbackRoles =
        i % 5 === 0
          ? ROLES
          : i % 2 === 0
            ? [ROLES[i % ROLES.length]!, ROLES[(i + 1) % ROLES.length]!]
            : [ROLES[i % ROLES.length]!];
      const playerRoles = normalizePlayerRoles(
        base ? base.roles : fallbackRoles,
      );
      const mmr = base ? base.mmr : i % 3 === 0 ? null : 3800 + i * 85;
      const rankLabel = base ? base.rankLabel : i % 4 === 0 ? null : "Legend V";

      db.insert(players)
        .values({
          id: crypto.randomUUID(),
          tournamentId,
          nickname,
          mmr,
          rankLabel,
          rolesJson: JSON.stringify(playerRoles),
          status: "AVAILABLE",
          teamId: null,
          isCaptain: 0,
          draftSlot: null,
          role: "MEMBER",
          createdAt: now,
        })
        .run();
    }

    return {
      created: true,
      tournamentId,
      slug,
      teamCount,
      playerCount: teamCount + desiredPoolCount,
      captainLinks,
    };
  });

  return runSeedTx.immediate();
}

const executedDirectly =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (executedDirectly) {
  const args = process.argv.slice(2);
  let teamCount = 6;
  let slug = "tsurus-cup-01";
  let resetIfExists = false;

  for (const arg of args) {
    if (arg.startsWith("--teams=")) {
      teamCount = Number(arg.slice("--teams=".length));
    } else if (arg.startsWith("--slug=")) {
      slug = arg.slice("--slug=".length);
    } else if (arg === "--reset") {
      resetIfExists = true;
    }
  }

  const result = seedDatabase({ teamCount, slug, resetIfExists });
  console.log(
    result.created
      ? `[seed] Criado campeonato '${result.slug}' (${result.teamCount} times, ${result.playerCount} jogadores).`
      : `[seed] Campeonato '${result.slug}' já existe (${result.teamCount} times, ${result.playerCount} jogadores). Nenhuma alteração aplicada.`,
  );
  if (result.captainLinks.length > 0) {
    console.log("[seed] Links de capitães:");
    for (const c of result.captainLinks) {
      console.log(
        `  - [${c.teamTag}] ${c.captainNickname}: /t/${result.slug}/captain/${c.token}`,
      );
    }
  }
}
