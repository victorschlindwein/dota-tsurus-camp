import { notFound } from "next/navigation";
import { getCaptainDraftRoomData } from "@/features/draft/draft-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { CaptainDraftRoomClient } from "./captain-draft-room-client";

export async function CaptainDraftRoom({
  slug,
  token,
}: {
  slug: string;
  token: string;
}) {
  const data = await getCaptainDraftRoomData(slug, token);
  if (!data) {
    notFound();
  }

  return (
    <CaptainDraftRoomClient
      initialSnapshot={data.snapshot}
      authorizedTeamId={data.captain.teamId}
      teamName={data.captain.teamName}
      teamTag={data.captain.teamTag}
      captainToken={token}
    />
  );
}

export function CaptainDraftRoomSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    </div>
  );
}
