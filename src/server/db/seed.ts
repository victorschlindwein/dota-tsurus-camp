import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { db, getPool, type DbTransaction } from "./client.ts";
import { players, teams, tournaments, users } from "./schema.ts";
import { hashPassword } from "../auth/password.ts";
import { normalizePlayerRoles } from "../../lib/utils.ts";
import type { PlayerRole, UserRole } from "../../types/domain.ts";

export interface SeedOptions {
  teamCount?: number;
  slug?: string;
  name?: string;
  draftPickSeconds?: number;
  resetIfExists?: boolean;
}

export interface SeedResult {
  created: boolean;
  adminCreated: boolean;
  adminUsername: string;
  tournamentId: string;
  slug: string;
  teamCount: number;
  playerCount: number;
  captainAccounts: Array<{
    teamTag: string;
    captainNickname: string;
    username: string;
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

function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "_");
}

function resolveAdminCredentials(): { username: string; password: string } {
  const username = normalizeUsername(
    process.env.SEED_ADMIN_USERNAME?.trim() || "admin",
  );
  const configuredPassword = process.env.SEED_ADMIN_PASSWORD?.trim();
  if (configuredPassword && configuredPassword.length >= 6) {
    return { username, password: configuredPassword };
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SEED_ADMIN_PASSWORD (min 6 chars) must be set when running seed in production.",
    );
  }
  return { username, password: "tsurus-dev-admin-password" };
}

function resolveDefaultParticipantPassword(): string {
  if (process.env.NODE_ENV === "production") {
    return crypto.randomBytes(16).toString("base64url");
  }
  return "tsurus-dev-123";
}

async function ensureUserInTx(
  tx: DbTransaction,
  params: {
    username: string;
    password: string;
    role: UserRole;
    displayName: string;
    mustChangePassword: boolean;
    now: number;
  },
): Promise<{ id: string; created: boolean }> {
  const normalized = normalizeUsername(params.username);
  const inserted = await tx
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      username: normalized,
      passwordHash: hashPassword(params.password),
      role: params.role,
      displayName: params.displayName,
      isActive: true,
      mustChangePassword: params.mustChangePassword,
      createdAt: params.now,
      updatedAt: params.now,
    })
    .onConflictDoNothing({ target: users.username })
    .returning({ id: users.id });

  if (inserted[0]) {
    return { id: inserted[0].id, created: true };
  }

  const [existing] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, normalized))
    .limit(1);

  if (!existing) {
    throw new Error(`Failed to resolve user '${normalized}' during seed.`);
  }

  return { id: existing.id, created: false };
}

export async function seedDatabase(
  options: SeedOptions = {},
): Promise<SeedResult> {
  const teamCount = options.teamCount ?? 6;
  if (!Number.isInteger(teamCount) || teamCount < 4) {
    throw new Error(`teamCount must be an integer >= 4 (got ${teamCount})`);
  }

  const slug = options.slug ?? "tsurus-cup-01";
  const name = options.name ?? "Tsurus Brusque Cup #01";
  const draftPickSeconds = options.draftPickSeconds ?? 60;
  const adminCreds = resolveAdminCredentials();
  const participantPassword = resolveDefaultParticipantPassword();
  const now = Date.now();

  return db.transaction(async (tx): Promise<SeedResult> => {
    const adminUser = await ensureUserInTx(tx, {
      username: adminCreds.username,
      password: adminCreds.password,
      role: "ADMIN",
      displayName: "Administrador Tsurus",
      mustChangePassword: false,
      now,
    });

    const [existing] = await tx
      .select({ id: tournaments.id, slug: tournaments.slug })
      .from(tournaments)
      .where(eq(tournaments.slug, slug))
      .limit(1);

    if (existing && !options.resetIfExists) {
      const existingTeams = await tx
        .select({ id: teams.id })
        .from(teams)
        .where(eq(teams.tournamentId, existing.id));
      const existingPlayers = await tx
        .select({ id: players.id })
        .from(players)
        .where(eq(players.tournamentId, existing.id));

      return {
        created: false,
        adminCreated: adminUser.created,
        adminUsername: adminCreds.username,
        tournamentId: existing.id,
        slug: existing.slug,
        teamCount: existingTeams.length,
        playerCount: existingPlayers.length,
        captainAccounts: [],
      };
    }

    if (existing && options.resetIfExists) {
      await tx.delete(tournaments).where(eq(tournaments.id, existing.id));
    }

    const tournamentId = crypto.randomUUID();

    await tx
      .insert(tournaments)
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
      .onConflictDoNothing({ target: tournaments.slug });

    const captainAccounts: SeedResult["captainAccounts"] = [];

    for (let i = 0; i < teamCount; i++) {
      const tpl = DEFAULT_TEAM_TEMPLATES[i];
      const teamId = crypto.randomUUID();
      const captainPlayerId = crypto.randomUUID();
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

      const captainUsername = normalizeUsername(`captain_${teamTag}`);
      const captainUser = await ensureUserInTx(tx, {
        username: captainUsername,
        password: participantPassword,
        role: "CAPTAIN",
        displayName: captainNickname,
        mustChangePassword: false,
        now,
      });

      const legacyToken = `cap-${slug}-${i + 1}`;

      await tx.insert(teams).values({
        id: teamId,
        tournamentId,
        name: teamName,
        tag: teamTag,
        draftOrder: i + 1,
        captainPlayerId,
        captainUserId: captainUser.id,
        captainTokenHash: sha256(legacyToken),
        seed: null,
        createdAt: now,
      });

      await tx.insert(players).values({
        id: captainPlayerId,
        tournamentId,
        userId: captainUser.id,
        nickname: captainNickname,
        mmr: captainMmr,
        rankLabel: captainRank,
        roles: captainRoles,
        status: "DRAFTED",
        teamId,
        isCaptain: true,
        draftSlot: 1,
        createdAt: now,
      });

      captainAccounts.push({
        teamTag,
        captainNickname,
        username: captainUsername,
      });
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

      const memberUsername = normalizeUsername(`member_${nickname}`);
      const memberUser = await ensureUserInTx(tx, {
        username: memberUsername,
        password: participantPassword,
        role: "MEMBER",
        displayName: nickname,
        mustChangePassword: false,
        now,
      });

      await tx.insert(players).values({
        id: crypto.randomUUID(),
        tournamentId,
        userId: memberUser.id,
        nickname,
        mmr,
        rankLabel,
        roles: playerRoles,
        status: "AVAILABLE",
        teamId: null,
        isCaptain: false,
        draftSlot: null,
        createdAt: now,
      });
    }

    return {
      created: true,
      adminCreated: adminUser.created,
      adminUsername: adminCreds.username,
      tournamentId,
      slug,
      teamCount,
      playerCount: teamCount + desiredPoolCount,
      captainAccounts,
    };
  });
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

  seedDatabase({ teamCount, slug, resetIfExists })
    .then((result) => {
      console.log(
        result.adminCreated
          ? `[seed] Usuário ADMIN '${result.adminUsername}' criado.`
          : `[seed] Usuário ADMIN '${result.adminUsername}' já existe.`,
      );
      console.log(
        result.created
          ? `[seed] Criado campeonato '${result.slug}' (${result.teamCount} times, ${result.playerCount} jogadores).`
          : `[seed] Campeonato '${result.slug}' já existe (${result.teamCount} times, ${result.playerCount} jogadores). Nenhuma alteração aplicada.`,
      );
      if (result.captainAccounts.length > 0) {
        console.log("[seed] Contas de capitães criadas/vinculadas:");
        for (const c of result.captainAccounts) {
          console.log(
            `  - [${c.teamTag}] ${c.captainNickname}: username=${c.username}`,
          );
        }
      }
    })
    .catch((err) => {
      console.error("[seed] Falha ao executar seed:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await getPool().end();
    });
}
