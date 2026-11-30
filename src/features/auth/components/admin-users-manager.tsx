import { redirect } from "next/navigation";
import { getCurrentSession } from "@/server/auth/session";
import { listAdminUsersData } from "@/features/auth/auth-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminUsersManagerClient } from "./admin-users-manager-client";

export async function AdminUsersManager() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login?redirect=/admin/users");
  }
  if (session.role !== "ADMIN") {
    redirect("/portal");
  }

  const data = await listAdminUsersData();

  return (
    <AdminUsersManagerClient
      initialData={data}
      currentAdminUserId={session.userId}
    />
  );
}

export function AdminUsersManagerSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-56 w-full rounded-xl" />
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}
