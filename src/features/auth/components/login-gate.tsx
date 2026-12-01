import { redirect } from "next/navigation";
import { getCurrentSession } from "@/server/auth/session";
import {
  resolvePostLoginDestination,
  sanitizeRelativeRedirectPath,
} from "@/features/auth/auth-redirect";
import { Skeleton } from "@/components/ui/skeleton";
import { LoginFormClient } from "./login-form-client";

export async function LoginGate({ rawRedirect }: { rawRedirect?: string }) {
  const session = await getCurrentSession();
  if (session) {
    redirect(resolvePostLoginDestination(session.role, rawRedirect));
  }

  return (
    <LoginFormClient redirectTo={sanitizeRelativeRedirectPath(rawRedirect)} />
  );
}

export function LoginGateSkeleton() {
  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0e1522] p-6 sm:p-8 space-y-5">
      <div className="flex flex-col items-center space-y-2">
        <Skeleton className="h-12 w-12 rounded-xl" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-8 w-72" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
      <Skeleton className="h-11 w-full rounded-lg" />
    </div>
  );
}
