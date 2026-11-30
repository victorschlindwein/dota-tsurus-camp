import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/server/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await db.execute(sql`SELECT 1 as ok`);
    const row = result.rows[0] as { ok?: number } | undefined;
    if (!row || Number(row.ok) !== 1) {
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
