import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/server/db/client";
import { tournaments } from "@/server/db/schema";
import { getTournamentMockDraftRanking } from "@/features/mock-draft/mock-draft-queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;

  const [tournament] = await db
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .limit(1);

  if (!tournament) {
    return NextResponse.json(
      { ok: false, error: "Campeonato não encontrado." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  const { totalOfficialPicks, totalExpectedPicks, ranking } =
    await getTournamentMockDraftRanking(tournament.id);

  return NextResponse.json(
    {
      ok: true,
      totalOfficialPicks,
      totalExpectedPicks,
      ranking,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
