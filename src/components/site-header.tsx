import Link from "next/link";
import { Shield, Swords } from "lucide-react";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#080c14]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 text-slate-100 hover:text-amber-300 transition-colors"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-400">
            <Swords className="h-4 w-4" />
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

        <nav
          aria-label="Navegação principal"
          className="flex items-center gap-2"
        >
          <Link
            href="/"
            className="rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-300 hover:bg-slate-800/80 hover:text-white transition-colors"
          >
            Campeonatos
          </Link>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
          >
            <Shield className="h-3.5 w-3.5 text-amber-400" />
            Admin
          </Link>
        </nav>
      </div>
    </header>
  );
}
