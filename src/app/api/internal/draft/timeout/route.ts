import { NextResponse } from "next/server";
import { z } from "zod";
import { reconcileExpiredDraftTurn } from "@/server/realtime/draft-reconcile";
import {
  resolveQstashCandidateUrls,
  verifyQstashSignature,
} from "@/server/realtime/qstash-scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const draftTimeoutPayloadSchema = z.object({
  tournamentId: z.string().min(1),
  expectedPickIndex: z.number().int().min(0),
  expectedVersion: z.number().int().min(1),
});

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature =
    request.headers.get("upstash-signature") ??
    request.headers.get("Upstash-Signature");

  const isSignatureValid = await verifyQstashSignature({
    signature,
    body: rawBody,
    candidateUrls: resolveQstashCandidateUrls(request),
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

  const result = await reconcileExpiredDraftTurn(tournamentId, {
    expectedPickIndex,
    expectedVersion,
    allowEarlyGraceMs: 500,
  });

  if (!result.reconciled) {
    return NextResponse.json(
      { executed: false, reason: result.reason },
      { status: 200 },
    );
  }

  return NextResponse.json(
    {
      executed: true,
      completed: result.completed,
      nextPickIndex: result.nextPickIndex,
    },
    { status: 200 },
  );
}
