import { and, asc, eq, gt } from "drizzle-orm";
import { db } from "@/server/db/client";
import { tournamentEvents, tournaments } from "@/server/db/schema";
import { tournamentEventBus } from "@/server/realtime/event-bus";
import {
  buildTournamentSnapshotById,
  getLatestEventSeq,
} from "@/server/realtime/snapshot-builder";
import type { TournamentLiveEvent } from "@/types/realtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_INTERVAL_MS = 15_000;

function encodeSSEEvent(event: TournamentLiveEvent): string {
  return `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;
}

export async function GET(
  request: Request,
  context: RouteContext<"/api/tournaments/[slug]/events">,
) {
  const { slug } = await context.params;

  const tournament = db
    .select({ id: tournaments.id, slug: tournaments.slug })
    .from(tournaments)
    .where(eq(tournaments.slug, slug))
    .get();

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
  let unsubscribe: (() => void) | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      };

      const sendRaw = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      let lastSentSeq = 0;

      // Subscribe first so events committed during initial snapshot/resync are buffered or deduplicated cleanly
      const pendingBuffer: TournamentLiveEvent[] = [];
      let initialized = false;

      unsubscribe = tournamentEventBus.subscribe(tournament.id, (event) => {
        if (!initialized) {
          pendingBuffer.push(event);
          return;
        }
        if (event.seq <= lastSentSeq) return;
        lastSentSeq = event.seq;
        sendRaw(encodeSSEEvent(event));
      });

      const latestSeq = getLatestEventSeq(tournament.id);
      let usedIncrementalResync = false;

      if (parsedLastSeq !== null && parsedLastSeq <= latestSeq) {
        if (parsedLastSeq === latestSeq) {
          usedIncrementalResync = true;
          lastSentSeq = latestSeq;
          sendRaw(
            encodeSSEEvent({
              seq: latestSeq,
              serverTime: Date.now(),
              tournamentId: tournament.id,
              type: "heartbeat",
            }),
          );
        } else {
          const missedRows = db
            .select({
              seq: tournamentEvents.seq,
              payloadJson: tournamentEvents.payloadJson,
            })
            .from(tournamentEvents)
            .where(
              and(
                eq(tournamentEvents.tournamentId, tournament.id),
                gt(tournamentEvents.seq, parsedLastSeq),
              ),
            )
            .orderBy(asc(tournamentEvents.seq))
            .all();

          if (
            missedRows.length > 0 &&
            missedRows[0]!.seq === parsedLastSeq + 1
          ) {
            usedIncrementalResync = true;
            for (const row of missedRows) {
              try {
                const parsed = JSON.parse(
                  row.payloadJson,
                ) as TournamentLiveEvent;
                sendRaw(encodeSSEEvent(parsed));
                lastSentSeq = row.seq;
              } catch {
                usedIncrementalResync = false;
                break;
              }
            }
          }
        }
      }

      if (!usedIncrementalResync) {
        const snapshot = buildTournamentSnapshotById(tournament.id);
        if (snapshot) {
          const snapshotSeq = getLatestEventSeq(tournament.id);
          lastSentSeq = snapshotSeq;
          sendRaw(
            encodeSSEEvent({
              seq: snapshotSeq,
              serverTime: Date.now(),
              tournamentId: tournament.id,
              type: "sync_snapshot",
              snapshot,
            }),
          );
        }
      }

      initialized = true;
      for (const buffered of pendingBuffer) {
        if (buffered.seq > lastSentSeq) {
          lastSentSeq = buffered.seq;
          sendRaw(encodeSSEEvent(buffered));
        }
      }

      heartbeatTimer = setInterval(() => {
        sendRaw(": keepalive\n\n");
        sendRaw(
          encodeSSEEvent({
            seq: lastSentSeq,
            serverTime: Date.now(),
            tournamentId: tournament.id,
            type: "heartbeat",
          }),
        );
      }, HEARTBEAT_INTERVAL_MS);

      request.signal.addEventListener("abort", cleanup, { once: true });
    },
    cancel() {
      closed = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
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
