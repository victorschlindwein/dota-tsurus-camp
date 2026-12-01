import { NextResponse } from "next/server";
import { revokeSession } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  await revokeSession();
  return NextResponse.json({ ok: true }, { status: 200 });
}
