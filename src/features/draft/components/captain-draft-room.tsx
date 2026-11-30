import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { getCaptainDraftRoomSessionData } from "@/features/draft/draft-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { CaptainDraftRoomClient } from "./captain-draft-room-client";

export async function CaptainDraftRoom({ slug }: { slug: string }) {
  const data = await getCaptainDraftRoomSessionData(slug);

  if (data.status === "UNAUTHENTICATED") {
    redirect(`/login?redirect=/t/${slug}/captain`);
  }

  if (data.status === "NOT_FOUND") {
    notFound();
  }

  if (data.status === "FORBIDDEN") {
    return (
      <section className="rounded-xl border border-amber-500/40 bg-[#0e1522] p-6 sm:p-8 space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-400">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-white">
              Acesso restrito a capitães deste campeonato
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Sua conta está autenticada ({data.userRole}), mas não está
              vinculada como capitão de nenhum time neste campeonato.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2">
          <Link
            href={`/t/${slug}/draft`}
            className="inline-flex items-center justify-center rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
          >
            Ver Planilha ao Vivo
          </Link>
          <Link
            href="/portal"
            className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
          >
            Ir para Meu Portal
          </Link>
          {data.userRole === "ADMIN" ? (
            <Link
              href={`/admin/t/${slug}`}
              className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
            >
              Gerenciar no Admin
            </Link>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <CaptainDraftRoomClient
      initialSnapshot={data.snapshot}
      authorizedTeamId={data.captain.teamId}
      teamName={data.captain.teamName}
      teamTag={data.captain.teamTag}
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
