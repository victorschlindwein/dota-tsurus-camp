import Link from "next/link";
import {
  LayoutDashboard,
  Link2,
  LogIn,
  Shield,
  Swords,
  UserCheck,
  Users,
} from "lucide-react";
import { getCurrentSession } from "@/server/auth/session";
import { LogoutButtonClient } from "@/features/auth/components/logout-button-client";
import { UserRoleBadge } from "@/features/auth/components/user-role-badge";
import {
  DotaMedalBadge,
  SteamAvatar,
} from "@/features/steam/components/steam-badges";
import { Skeleton } from "@/components/ui/skeleton";

function SiteBrand() {
  return (
    <Link
      href="/"
      className="flex items-center gap-2.5 text-slate-100 hover:text-amber-300 transition-colors shrink-0"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-400">
        <Swords className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="leading-tight">
        <span className="block text-sm font-bold tracking-wide uppercase text-white">
          Tsurus Brusque
        </span>
        <span className="block text-[11px] text-slate-400">
          Dota 2 Camp &amp; Draft
        </span>
      </div>
    </Link>
  );
}

export async function SiteHeader() {
  const session = await getCurrentSession();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#080c14]/90 backdrop-blur-md">
      <div className="mx-auto flex min-h-14 max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <SiteBrand />

        <nav
          aria-label="Navegação principal"
          className="flex flex-wrap items-center gap-1.5 sm:gap-2"
        >
          <Link
            href="/"
            className="rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-300 hover:bg-slate-800/80 hover:text-white transition-colors"
          >
            Campeonatos
          </Link>

          {session ? (
            <>
              <Link
                href="/portal"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-200 hover:bg-slate-800/80 hover:text-white transition-colors"
              >
                <LayoutDashboard
                  className="h-3.5 w-3.5 text-sky-400"
                  aria-hidden="true"
                />
                Meu Portal
              </Link>

              {session.role === "ADMIN" ? (
                <>
                  <Link
                    href="/admin"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
                  >
                    <Shield
                      className="h-3.5 w-3.5 text-amber-400"
                      aria-hidden="true"
                    />
                    Admin
                  </Link>
                  <Link
                    href="/admin/players"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
                  >
                    <UserCheck
                      className="h-3.5 w-3.5 text-amber-400"
                      aria-hidden="true"
                    />
                    Jogadores
                  </Link>
                  <Link
                    href="/admin/users"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
                  >
                    <Users
                      className="h-3.5 w-3.5 text-amber-400"
                      aria-hidden="true"
                    />
                    Usuários
                  </Link>
                </>
              ) : null}

              {!session.steamId64 ? (
                <Link
                  href="/portal#steam-link"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/45 bg-sky-500/15 px-2.5 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 hover:border-sky-400/60 transition-colors"
                >
                  <Link2
                    className="h-3.5 w-3.5 text-sky-300"
                    aria-hidden="true"
                  />
                  Vincular Steam
                </Link>
              ) : null}

              {session.steamId64 ? (
                <Link
                  href="/portal#steam-link"
                  title="Gerenciar integração Steam no portal"
                  className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0e1522] px-2.5 py-1 hover:border-sky-500/50 hover:bg-slate-900 transition-colors"
                >
                  <SteamAvatar
                    avatarUrl={session.steamAvatarUrl}
                    size="xs"
                    priority
                    alt=""
                  />
                  <UserRoleBadge role={session.role} />
                  <span className="max-w-32 truncate text-xs font-medium text-slate-200">
                    {session.displayName}
                  </span>
                  {session.dotaRankTier ? (
                    <DotaMedalBadge rankTier={session.dotaRankTier} compact />
                  ) : null}
                </Link>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0e1522] px-2.5 py-1">
                  <UserRoleBadge role={session.role} />
                  <span className="max-w-32 truncate text-xs font-medium text-slate-200">
                    {session.displayName}
                  </span>
                </div>
              )}

              <LogoutButtonClient />
            </>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs sm:text-sm font-semibold text-amber-300 hover:bg-amber-500/25 transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Entrar
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}

export function SiteHeaderSkeleton() {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#080c14]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <SiteBrand />
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-24 rounded-lg" />
          <Skeleton className="h-8 w-20 rounded-lg" />
        </div>
      </div>
    </header>
  );
}
