import Link from "next/link";
import { redirect } from "next/navigation";
import { Settings, Shield, ShieldAlert, UserCheck, Users } from "lucide-react";
import { getAdminTournamentIndexData } from "@/features/tournament/tournament-queries";
import { Skeleton } from "@/components/ui/skeleton";
import { TournamentStatusBadge } from "./tournament-status-badge";
import { AdminCreateTournamentForm } from "./admin-create-tournament-form";
import { AdminLogoutButton } from "./admin-logout-button";

export function AdminRestrictedNotice() {
  return (
    <section className="rounded-xl border border-rose-500/40 bg-[#0e1522] p-6 sm:p-8 space-y-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-400">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-white">
            Acesso restrito a administradores
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Sua conta não possui permissão administrativa para criar ou editar
            campeonatos.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2">
        <Link
          href="/portal"
          className="inline-flex items-center justify-center rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
        >
          Ir para Meu Portal
        </Link>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
        >
          Ver Campeonatos
        </Link>
      </div>
    </section>
  );
}

export async function AdminTournamentIndex() {
  const { authStatus, tournaments } = await getAdminTournamentIndexData();
  if (authStatus === "UNAUTHENTICATED") {
    redirect("/login?redirect=/admin");
  }
  if (authStatus === "FORBIDDEN") {
    return <AdminRestrictedNotice />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0e1522] p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
            <Shield className="h-4 w-4" aria-hidden="true" />
            Painel Administrativo
          </div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">
            Gerenciamento de Campeonatos
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/players"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors"
          >
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Gerenciar Jogadores
          </Link>
          <Link
            href="/admin/users"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            Gerenciar Usuários
          </Link>
          <AdminLogoutButton />
        </div>
      </div>

      <AdminCreateTournamentForm />

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-white">
          Campeonatos Cadastrados ({tournaments.length})
        </h2>

        {tournaments.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-8 text-center text-sm text-slate-400">
            Nenhum campeonato encontrado. Crie um campeonato acima para começar.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tournaments.map((t) => (
              <div
                key={t.id}
                className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-bold text-white text-base">
                        {t.name}
                      </h3>
                      <p className="font-mono text-xs text-slate-400">
                        /{t.slug}
                      </p>
                    </div>
                    <TournamentStatusBadge status={t.status} />
                  </div>
                  <p className="text-xs text-slate-400 flex items-center gap-1.5 tabular-nums">
                    <Users
                      className="h-3.5 w-3.5 text-amber-400"
                      aria-hidden="true"
                    />
                    {t.teamCount} times • {t.playerCount} jogadores •{" "}
                    {t.draftPickSeconds}s/pick
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800/80">
                  <Link
                    href={`/admin/t/${t.slug}`}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    Gerenciar
                  </Link>
                  <Link
                    href={`/t/${t.slug}/draft`}
                    className="inline-flex items-center justify-center rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    Draft
                  </Link>
                  <Link
                    href={`/t/${t.slug}/bracket`}
                    className="inline-flex items-center justify-center rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    Chave
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function AdminTournamentIndexSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-56 w-full rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-44 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}
