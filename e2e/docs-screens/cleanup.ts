import { Pool } from "@neondatabase/serverless";
import { cleanupE2EData } from "../helpers";

/**
 * Limpeza em três camadas da jornada de prints (spec 10, §1.4).
 *
 * Toda remoção passa por uma guarda de prefixo: nada fora de `docs-guia-`
 * (campeonatos) ou `docs_guia_` (usuários) pode ser apagado por este módulo.
 */
export const DEMO_SLUG_PREFIX = "docs-guia-";
export const DEMO_USERNAME_PREFIX = "docs_guia_";

// `_` é curinga no LIKE: escapado para casar o prefixo literal.
const SLUG_LIKE = "docs-guia-%";
const USERNAME_LIKE = "docs\\_guia\\_%";

export function assertDemoSlug(slug: string): void {
  if (
    !slug.startsWith(DEMO_SLUG_PREFIX) ||
    slug.length <= DEMO_SLUG_PREFIX.length
  ) {
    throw new Error(
      `[docs-screens] Recusado: o slug "${slug}" não tem o prefixo "${DEMO_SLUG_PREFIX}".`,
    );
  }
}

export function assertDemoUsername(username: string): void {
  const normalized = username.trim().toLowerCase();
  if (
    !normalized.startsWith(DEMO_USERNAME_PREFIX) ||
    normalized.length <= DEMO_USERNAME_PREFIX.length
  ) {
    throw new Error(
      `[docs-screens] Recusado: o username "${username}" não tem o prefixo "${DEMO_USERNAME_PREFIX}".`,
    );
  }
}

function requireDatabaseUrl(): string {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("[docs-screens] DATABASE_URL ausente no ambiente.");
  }
  return connectionString;
}

async function withPool<T>(fn: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: requireDatabaseUrl() });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

export interface DemoResidueCount {
  tournaments: number;
  users: number;
}

export async function countDemoResidue(): Promise<DemoResidueCount> {
  return withPool(async (pool) => {
    const t = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM tournaments WHERE slug LIKE $1",
      [SLUG_LIKE],
    );
    const u = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM users WHERE username LIKE $1 ESCAPE '\\'",
      [USERNAME_LIKE],
    );
    return {
      tournaments: Number(t.rows[0]?.count ?? 0),
      users: Number(u.rows[0]?.count ?? 0),
    };
  });
}

/**
 * Camada 1: remove resíduos de execuções anteriores abortadas (ex.: `kill -9`).
 * Lista os alvos por prefixo e apaga um a um, revalidando a guarda em cada item.
 */
export async function sweepDemoResidue(): Promise<DemoResidueCount> {
  const { slugs, usernames } = await withPool(async (pool) => {
    const t = await pool.query<{ slug: string }>(
      "SELECT slug FROM tournaments WHERE slug LIKE $1",
      [SLUG_LIKE],
    );
    const u = await pool.query<{ username: string }>(
      "SELECT username FROM users WHERE username LIKE $1 ESCAPE '\\'",
      [USERNAME_LIKE],
    );
    return {
      slugs: t.rows.map((r) => r.slug),
      usernames: u.rows.map((r) => r.username),
    };
  });

  await deleteDemoData({ tournamentSlugs: slugs, usernames });
  return { tournaments: slugs.length, users: usernames.length };
}

/**
 * Camada 2: apaga exatamente o slug e os usernames informados, após a guarda.
 * As FKs com `onDelete: cascade` levam times, jogadores, partidas, picks,
 * palpites, simulações, chat e sessões.
 */
export async function deleteDemoData(params: {
  tournamentSlugs: string[];
  usernames: string[];
}): Promise<void> {
  params.tournamentSlugs.forEach(assertDemoSlug);
  params.usernames.forEach(assertDemoUsername);
  if (params.tournamentSlugs.length === 0 && params.usernames.length === 0) {
    return;
  }
  requireDatabaseUrl();
  await cleanupE2EData({
    tournamentSlugs: params.tournamentSlugs,
    usernames: params.usernames,
  });
}

/** Camada 3: nenhuma linha com o prefixo demo pode sobrar. */
export async function assertNoDemoResidue(): Promise<void> {
  const residue = await countDemoResidue();
  if (residue.tournaments !== 0 || residue.users !== 0) {
    throw new Error(
      `[docs-screens] Resíduo após a limpeza: ${residue.tournaments} campeonato(s) "${DEMO_SLUG_PREFIX}%" e ${residue.users} usuário(s) "${DEMO_USERNAME_PREFIX}%".`,
    );
  }
}

/** Aviso (não erro): campeonatos `e2e-` sobrando poluem os prints globais. */
export async function listLeftoverE2ETournaments(): Promise<string[]> {
  return withPool(async (pool) => {
    const t = await pool.query<{ slug: string }>(
      "SELECT slug FROM tournaments WHERE slug LIKE 'e2e-%' ORDER BY slug",
    );
    return t.rows.map((r) => r.slug);
  });
}
