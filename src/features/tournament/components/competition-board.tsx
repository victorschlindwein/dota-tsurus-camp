import { notFound } from "next/navigation";
import { getTournamentSnapshot } from "@/features/tournament/tournament-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { CompetitionBoardClient } from "./competition-board-client";

export async function CompetitionBoard({ slug }: { slug: string }) {
  const snapshot = await getTournamentSnapshot(slug);
  if (!snapshot) {
    notFound();
  }

  return <CompetitionBoardClient initialSnapshot={snapshot} />;
}

export function CompetitionBoardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-full rounded-xl" />
      <Skeleton className="h-72 w-full rounded-xl" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </div>
  );
}
