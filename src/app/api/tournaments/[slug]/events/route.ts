import { and, asc, eq, gt } from "drizzle-orm";
import { db } from "@/server/db/client";
import {
  draftSessions,
  tournamentEvents,
  tournaments,
} from "@/server/db/schema";
import { reconcileExpiredDraftTurn } from "@/server/realtime/draft-reconcile";
import { getLatestTournamentSeqFromRedis } from "@/server/realtime/redis-pubsub";
import {
  buildTournamentSnapshotById,
  getLatestEventSeq,
} from "@/server/realtime/snapshot-builder";
import type { TournamentLiveEvent } from "@/types/realtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const POLL_INTERVAL_MS = 600;
const HEARTBEAT_INTERVAL_MS = 15_000;
const GRACEFUL_CLOSE_MS = 50_000;

function encodeSSEEvent(event: TournamentLiveEvent): string {
  return `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;
}

function extractActiveTurnEndsAtFromSession(
  session: { state: string; turnEndsAt: number | null } | null | undefined,
): number | null {
  if (!session || session.state !== "ACTIVE") {
    return null;
  }
  return session.turnEndsAt;
}

function extractActiveTurnEndsAtFromEvent(
  event: TournamentLiveEvent,
): number | null | undefined {
  switch (event.type) {
    case "sync_snapshot":
      return extractActiveTurnEndsAtFromSession(event.snapshot.draftSession);
    case "draft_state_changed":
    case "draft_pick_committed":
    case "draft_corrected":
      return extractActiveTurnEndsAtFromSession(event.draftSession);
    default:
      return undefined;
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function GET(
  request: Request,
  context: RouteContext<"/api/tournaments/[slug]/events">,
) {
  const { slug } = await context.params;

  const [tournament] = await db
    .select({ id: tournaments.id, slug: tournaments.slug })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .limit(1);

  if (!tournament) {
    return new Response(
      JSON.stringify({ error: "Campeonato não encontrado." }),
      {
        status: 404,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  const url = new URL(request.url);
  const lastEventIdHeader =
    request.headers.get("last-event-id") ?? url.searchParams.get("lastEventId");
  const parsedLastSeq =
    lastEventIdHeader !== null && /^\d+$/.test(lastEventIdHeader.trim())
      ? Number(lastEventIdHeader.trim())
      : null;

  const encoder = new TextEncoder();
  const abortController = new AbortController();
  let closed = false;

  const onRequestAbort = () => {
    closed = true;
    abortController.abort();
  };
  request.signal.addEventListener("abort", onRequestAbort, { once: true });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const cleanup = () => {
        if (closed) return;
        closed = true;
        abortController.abort();
        request.signal.removeEventListener("abort", onRequestAbort);
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      };

      const sendRaw = (chunk: string): boolean => {
        if (closed || abortController.signal.aborted) return false;
        try {
          controller.enqueue(encoder.encode(chunk));
          return true;
        } catch {
          cleanup();
          return false;
        }
      };

      try {
        const startedAt = Date.now();
        let lastSentSeq = 0;
        let lastHeartbeatAt = startedAt;
        let activeTurnEndsAt: number | null = null;
        let hasTurnEndsAtFromResync = false;
        let knownMinRemoteSeq = 0;

        const sendLiveEvent = (event: TournamentLiveEvent): boolean => {
          if (!sendRaw(encodeSSEEvent(event))) {
            return false;
          }
          const nextTurnEndsAt = extractActiveTurnEndsAtFromEvent(event);
          if (nextTurnEndsAt !== undefined) {
            activeTurnEndsAt = nextTurnEndsAt;
            hasTurnEndsAtFromResync = true;
          }
          return true;
        };

        const reconcileIfExpired = async (): Promise<void> => {
          if (activeTurnEndsAt === null || Date.now() < activeTurnEndsAt) {
            return;
          }
          try {
            const result = await reconcileExpiredDraftTurn(tournament.id, {
              allowEarlyGraceMs: 0,
            });
            if (result.reconciled) {
              activeTurnEndsAt = result.nextTurnEndsAt;
              knownMinRemoteSeq = Math.max(knownMinRemoteSeq, result.event.seq);
            } else if (result.reason !== "NOT_EXPIRED") {
              activeTurnEndsAt = result.activeTurnEndsAt;
            }
          } catch (error) {
            console.error(
              `[sse] Failed to reconcile expired draft turn for tournament=${tournament.slug}:`,
              error,
            );
          }
        };

        // Configure native EventSource auto-reconnect backoff
        sendRaw("retry: 1000\n\n");

        const latestSeq = await getLatestEventSeq(tournament.id);
        let usedIncrementalResync = false;

        if (parsedLastSeq !== null && parsedLastSeq <= latestSeq) {
          if (parsedLastSeq === latestSeq) {
            usedIncrementalResync = true;
            lastSentSeq = latestSeq;
            sendLiveEvent({
              seq: latestSeq,
              serverTime: Date.now(),
              tournamentId: tournament.id,
              type: "heartbeat",
            });
          } else {
            const missedRows = await db
              .select({
                seq: tournamentEvents.seq,
                payload: tournamentEvents.payload,
              })
              .from(tournamentEvents)
              .where(
                and(
                  eq(tournamentEvents.tournamentId, tournament.id),
                  gt(tournamentEvents.seq, parsedLastSeq),
                ),
              )
              .orderBy(asc(tournamentEvents.seq));

            if (
              missedRows.length > 0 &&
              missedRows[0]!.seq === parsedLastSeq + 1
            ) {
              usedIncrementalResync = true;
              for (const row of missedRows) {
                if (!sendLiveEvent(row.payload)) break;
                lastSentSeq = row.seq;
              }
            }
          }
        }

        if (!usedIncrementalResync) {
          const snapshot = await buildTournamentSnapshotById(tournament.id);
          if (snapshot) {
            const snapshotSeq = await getLatestEventSeq(tournament.id);
            lastSentSeq = snapshotSeq;
            sendLiveEvent({
              seq: snapshotSeq,
              serverTime: Date.now(),
              tournamentId: tournament.id,
              type: "sync_snapshot",
              snapshot,
            });
          }
        } else if (!hasTurnEndsAtFromResync) {
          const [sessionRow] = await db
            .select({
              state: draftSessions.state,
              turnEndsAt: draftSessions.turnEndsAt,
            })
            .from(draftSessions)
            .where(eq(draftSessions.tournamentId, tournament.id))
            .limit(1);
          activeTurnEndsAt = extractActiveTurnEndsAtFromSession(sessionRow);
        }

        await reconcileIfExpired();

        while (!closed && !abortController.signal.aborted) {
          const now = Date.now();
          if (now - startedAt >= GRACEFUL_CLOSE_MS) {
            sendRaw("retry: 1000\n\n");
            break;
          }

          await sleepAbortable(POLL_INTERVAL_MS, abortController.signal);
          if (closed || abortController.signal.aborted) break;

          await reconcileIfExpired();

          const redisSeq = await getLatestTournamentSeqFromRedis(tournament.id);
          const dbOrRedisSeq =
            redisSeq !== null
              ? redisSeq
              : await getLatestEventSeq(tournament.id);
          const remoteSeq = Math.max(dbOrRedisSeq, knownMinRemoteSeq);

          if (remoteSeq > lastSentSeq) {
            const newRows = await db
              .select({
                seq: tournamentEvents.seq,
                payload: tournamentEvents.payload,
              })
              .from(tournamentEvents)
              .where(
                and(
                  eq(tournamentEvents.tournamentId, tournament.id),
                  gt(tournamentEvents.seq, lastSentSeq),
                ),
              )
              .orderBy(asc(tournamentEvents.seq));

            for (const row of newRows) {
              if (row.seq > lastSentSeq) {
                if (!sendLiveEvent(row.payload)) break;
                lastSentSeq = row.seq;
              }
            }
          }

          const tickNow = Date.now();
          if (tickNow - lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS) {
            lastHeartbeatAt = tickNow;
            sendRaw(": keepalive\n\n");
            sendLiveEvent({
              seq: lastSentSeq,
              serverTime: tickNow,
              tournamentId: tournament.id,
              type: "heartbeat",
            });
          }
        }
      } catch (error) {
        if (!closed && !abortController.signal.aborted) {
          console.error(
            `[sse] Stream error for tournament=${tournament.slug}:`,
            error,
          );
        }
      } finally {
        cleanup();
      }
    },
    cancel() {
      closed = true;
      abortController.abort();
      request.signal.removeEventListener("abort", onRequestAbort);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
