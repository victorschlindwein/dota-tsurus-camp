import { notFound } from "next/navigation";
import {
  getLiveDraftBoardData,
  getLiveDraftViewerContext,
} from "@/features/draft/draft-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { LiveDraftBoardClient } from "./live-draft-board-client";

export async function LiveDraftBoard({ slug }: { slug: string }) {
  const [snapshot, viewer] = await Promise.all([
    getLiveDraftBoardData(slug),
    getLiveDraftViewerContext(slug),
  ]);

  if (!snapshot) {
    notFound();
  }

  return (
    <LiveDraftBoardClient
      initialSnapshot={snapshot}
      viewerRole={viewer.role}
      captainTeamId={viewer.captainTeamId}
      captainTeamTag={viewer.captainTeamTag}
      captainTeamName={viewer.captainTeamName}
    />
  );
}

export function LiveDraftBoardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="overflow-x-auto pb-2">
        <div className="flex gap-3 min-w-max">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[430px] w-[240px] rounded-xl" />
          ))}
        </div>
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
