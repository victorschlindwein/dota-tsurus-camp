import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { executeAtomicDraftPick } from "@/server/realtime/draft-commit";
import {
  applyDraftScheduleTransition,
  verifyQstashSignature,
} from "@/server/realtime/qstash-scheduler";
import { publishTournamentEvent } from "@/server/realtime/redis-pubsub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const draftTimeoutPayloadSchema = z.object({
  tournamentId: z.string().min(1),
  expectedPickIndex: z.number().int().min(0),
  expectedVersion: z.number().int().min(1),
});

function safeRevalidateTournamentPaths(slug: string): void {
  try {
    revalidatePath("/");
    revalidatePath(`/t/${slug}`);
    revalidatePath(`/t/${slug}/draft`);
    revalidatePath(`/t/${slug}/bracket`);
    revalidatePath(`/admin/t/${slug}`);
  } catch {
    // Revalidation is best-effort inside webhook handlers
  }
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature =
    request.headers.get("upstash-signature") ??
    request.headers.get("Upstash-Signature");

  const isSignatureValid = await verifyQstashSignature({
    signature,
    body: rawBody,
  });

  if (!isSignatureValid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = draftTimeoutPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid payload",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  const { tournamentId, expectedPickIndex, expectedVersion } = parsed.data;

  const outcome = await executeAtomicDraftPick({
    source: "AUTO_TIMEOUT",
    tournamentId,
    expectedPickIndex,
    expectedVersion,
  });

  if (!outcome.executed) {
    return NextResponse.json(
      { executed: false, reason: outcome.code },
      { status: 200 },
    );
  }

  await publishTournamentEvent(tournamentId, outcome.event);

  await applyDraftScheduleTransition({
    tournamentId,
    previousMessageId: outcome.previousQstashMessageId,
    nextState: outcome.completed ? "COMPLETED" : outcome.draftSession.state,
    expectedPickIndex: outcome.nextPickIndex,
    expectedVersion: outcome.nextVersion,
    turnEndsAt: outcome.nextTurnEndsAt,
  });

  safeRevalidateTournamentPaths(outcome.tournamentSlug);

  return NextResponse.json(
    {
      executed: true,
      completed: outcome.completed,
      nextPickIndex: outcome.nextPickIndex,
    },
    { status: 200 },
  );
}
