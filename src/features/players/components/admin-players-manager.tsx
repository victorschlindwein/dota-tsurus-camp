import { redirect } from "next/navigation";
import { getCurrentSession } from "@/server/auth/session";
import { listAdminPlayersData } from "@/server/steam/player-steam-sync";
import { AdminRestrictedNotice } from "@/features/tournament/components/admin-tournament-index";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPlayersManagerClient } from "./admin-players-manager-client";

export async function AdminPlayersManager() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login?next=/admin/players");
  }
  if (session.role !== "ADMIN") {
    return <AdminRestrictedNotice />;
  }

  const data = await listAdminPlayersData();

  return <AdminPlayersManagerClient initialData={data} />;
}

export function AdminPlayersManagerSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
        <Skeleton className="h-16 w-full rounded-lg" />
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-20 w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-lg" />
        </div>
      </div>
      <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-3">
        <Skeleton className="h-24 w-full rounded-lg" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-32 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}
