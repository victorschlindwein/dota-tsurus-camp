import { NextResponse } from "next/server";
import { sqlite } from "@/server/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const row = sqlite.prepare("SELECT 1 as ok").get() as
      { ok: number } | undefined;
    if (!row || row.ok !== 1) {
      return NextResponse.json(
        { ok: false, db: "error", serverTime: Date.now() },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      db: "connected",
      serverTime: Date.now(),
    });
  } catch (error) {
    console.error("[health] Database check failed:", error);
    return NextResponse.json(
      { ok: false, db: "disconnected", serverTime: Date.now() },
      { status: 500 },
    );
  }
}
