import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/server/db/client";
import { draftChatMessages, tournaments, users } from "@/server/db/schema";
import { requireAuth } from "@/server/auth/session";
import {
  checkAndAcquireChatRateLimit,
  publishTournamentEvent,
} from "@/server/realtime/redis-pubsub";
import { recordTournamentEventInTx } from "@/server/realtime/snapshot-builder";
import {
  DRAFT_CHAT_HISTORY_LIMIT,
  DRAFT_CHAT_RATE_LIMIT_MS,
  draftChatMessageSchema,
  isRateLimitedByTimestamp,
} from "@/features/draft/draft-chat-utils";
import type {
  DraftChatMessageDTO,
  TournamentLiveEvent,
} from "@/types/realtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

const RATE_LIMIT_SECONDS = Math.ceil(DRAFT_CHAT_RATE_LIMIT_MS / 1000);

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

  const rows = await db
    .select({
      id: draftChatMessages.id,
      tournamentId: draftChatMessages.tournamentId,
      userId: draftChatMessages.userId,
      authorName: users.displayName,
      authorRole: users.role,
      content: draftChatMessages.content,
      createdAt: draftChatMessages.createdAt,
    })
    .from(draftChatMessages)
    .innerJoin(users, eq(draftChatMessages.userId, users.id))
    .where(eq(draftChatMessages.tournamentId, tournament.id))
    .orderBy(desc(draftChatMessages.createdAt), desc(draftChatMessages.id))
    .limit(DRAFT_CHAT_HISTORY_LIMIT);

  const messages: DraftChatMessageDTO[] = rows.reverse().map((row) => ({
    id: row.id,
    tournamentId: row.tournamentId,
    userId: row.userId,
    authorName: row.authorName,
    authorRole: row.authorRole,
    authorAvatarUrl: null,
    content: row.content,
    createdAt: row.createdAt.getTime(),
  }));

  return NextResponse.json(
    { ok: true, messages },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

type PostTxOutcome =
  | {
      ok: true;
      message: DraftChatMessageDTO;
      liveEvent: TournamentLiveEvent;
    }
  | {
      ok: false;
      status: 404 | 429;
      error: string;
      retryAfterSeconds?: number;
    };

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const auth = await requireAuth();
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      {
        status: auth.code === "UNAUTHORIZED" ? 401 : 403,
        headers: NO_STORE_HEADERS,
      },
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
      { ok: false, error: "Campeonato não encontrado." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Corpo da requisição JSON inválido." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = draftChatMessageSchema.safeParse(body);
  if (!parsed.success) {
    const firstError =
      parsed.error.issues[0]?.message ?? "Mensagem de chat inválida.";
    return NextResponse.json(
      { ok: false, error: firstError },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rateLimitStatus = await checkAndAcquireChatRateLimit(
    tournament.id,
    auth.session.userId,
    RATE_LIMIT_SECONDS,
  );

  if (rateLimitStatus === "RATE_LIMITED") {
    return NextResponse.json(
      {
        ok: false,
        error: "Aguarde 2 segundos antes de enviar outra mensagem.",
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(RATE_LIMIT_SECONDS),
        },
      },
    );
  }

  const outcome = await db.transaction(async (tx): Promise<PostTxOutcome> => {
    const [lockedTournament] = await tx
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.id, tournament.id))
      .for("update")
      .limit(1);

    if (!lockedTournament) {
      return {
        ok: false,
        status: 404,
        error: "Campeonato não encontrado.",
      };
    }

    if (rateLimitStatus === "REDIS_UNAVAILABLE") {
      const [latestMessage] = await tx
        .select({ createdAt: draftChatMessages.createdAt })
        .from(draftChatMessages)
        .where(
          and(
            eq(draftChatMessages.tournamentId, tournament.id),
            eq(draftChatMessages.userId, auth.session.userId),
          ),
        )
        .orderBy(desc(draftChatMessages.createdAt), desc(draftChatMessages.id))
        .limit(1);

      const rateCheck = isRateLimitedByTimestamp(
        latestMessage ? latestMessage.createdAt.getTime() : null,
        Date.now(),
        DRAFT_CHAT_RATE_LIMIT_MS,
      );

      if (rateCheck.limited) {
        return {
          ok: false,
          status: 429,
          error: "Aguarde 2 segundos antes de enviar outra mensagem.",
          retryAfterSeconds: Math.max(
            1,
            Math.ceil(rateCheck.retryAfterMs / 1000),
          ),
        };
      }
    }

    const [inserted] = await tx
      .insert(draftChatMessages)
      .values({
        tournamentId: tournament.id,
        userId: auth.session.userId,
        content: parsed.data.content,
      })
      .returning();

    if (!inserted) {
      throw new Error("Failed to insert draft chat message.");
    }

    const dto: DraftChatMessageDTO = {
      id: inserted.id,
      tournamentId: inserted.tournamentId,
      userId: inserted.userId,
      authorName: auth.session.displayName,
      authorRole: auth.session.role,
      authorAvatarUrl: null,
      content: inserted.content,
      createdAt: inserted.createdAt.getTime(),
    };

    const liveEvent = await recordTournamentEventInTx(tx, tournament.id, {
      type: "DRAFT_CHAT_MESSAGE",
      message: dto,
    });

    return { ok: true, message: dto, liveEvent };
  });

  if (!outcome.ok) {
    const headers: Record<string, string> = { ...NO_STORE_HEADERS };
    if (outcome.status === 429 && outcome.retryAfterSeconds !== undefined) {
      headers["Retry-After"] = String(outcome.retryAfterSeconds);
    }
    return NextResponse.json(
      { ok: false, error: outcome.error },
      { status: outcome.status, headers },
    );
  }

  await publishTournamentEvent(tournament.id, outcome.liveEvent);

  return NextResponse.json(
    { ok: true, message: outcome.message },
    { status: 201, headers: NO_STORE_HEADERS },
  );
}
