import { NextResponse } from "next/server";
import { getCurrentSession } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  return NextResponse.json(
    {
      user: {
        userId: session.userId,
        username: session.username,
        displayName: session.displayName,
        role: session.role,
        isActive: session.isActive,
        mustChangePassword: session.mustChangePassword,
        steamId64: session.steamId64,
        steamAccountId32: session.steamAccountId32,
        steamProfileUrl: session.steamProfileUrl,
        steamPersonaName: session.steamPersonaName,
        steamAvatarUrl: session.steamAvatarUrl,
        dotaRankTier: session.dotaRankTier,
        steamSyncedAt: session.steamSyncedAt,
      },
    },
    { status: 200 },
  );
}
