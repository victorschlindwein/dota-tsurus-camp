import { notFound, redirect } from "next/navigation";
import { getAdminTournamentPanelData } from "@/features/tournament/tournament-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminRestrictedNotice } from "./admin-tournament-index";
import { AdminTournamentPanelClient } from "./admin-tournament-panel-client";

export async function AdminTournamentPanel({ slug }: { slug: string }) {
  const data = await getAdminTournamentPanelData(slug);
  if (data.authStatus === "UNAUTHENTICATED") {
    redirect(`/login?redirect=/admin/t/${slug}`);
  }
  if (data.authStatus === "FORBIDDEN") {
    return <AdminRestrictedNotice />;
  }
  if (!data.snapshot) {
    notFound();
  }

  return (
    <AdminTournamentPanelClient
      initialSnapshot={data.snapshot}
      initialPreconditions={data.draftPreconditions}
    />
  );
}

export function AdminTournamentPanelSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-36 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
