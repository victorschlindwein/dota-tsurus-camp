import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/server/db/client";
import { tournaments } from "@/server/db/schema";
import { reconcileExpiredDraftTurn } from "@/server/realtime/draft-reconcile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reconcileDraftRequestSchema = z.object({
  expectedPickIndex: z.number().int().min(0).optional(),
  expectedVersion: z.number().int().min(1).optional(),
});

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const rawBody = await request.text();
  let parsedJson: unknown = {};

  if (rawBody.trim().length > 0) {
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
  }

  const parsed = reconcileDraftRequestSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payload", issues: parsed.error.issues },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const { slug } = await context.params;
  const [tournament] = await db
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .limit(1);

  if (!tournament) {
    return NextResponse.json(
      { error: "Campeonato não encontrado." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  const result = await reconcileExpiredDraftTurn(tournament.id, {
    expectedPickIndex: parsed.data.expectedPickIndex,
    expectedVersion: parsed.data.expectedVersion,
    allowEarlyGraceMs: 0,
  });

  if (result.reconciled) {
    return NextResponse.json(
      {
        reconciled: true,
        completed: result.completed,
        nextPickIndex: result.nextPickIndex,
        nextTurnEndsAt: result.nextTurnEndsAt,
        eventSeq: result.event.seq,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      reconciled: false,
      reason: result.reason,
      activeTurnEndsAt: result.activeTurnEndsAt,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
