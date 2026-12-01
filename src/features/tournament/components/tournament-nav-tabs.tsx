"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function TournamentNavTabs({
  slug,
  showCaptainTab = false,
}: {
  slug: string;
  showCaptainTab?: boolean;
}) {
  const pathname = usePathname();

  const tabs = [
    { href: `/t/${slug}`, label: "Visão Geral", exact: true },
    { href: `/t/${slug}/draft`, label: "Planilha de Draft", exact: false },
    { href: `/t/${slug}/mock-draft`, label: "Mock Draft", exact: false },
    { href: `/t/${slug}/bracket`, label: "Grupos & Playoffs", exact: false },
    { href: `/t/${slug}/predictions`, label: "Bolão & Ranking", exact: false },
    ...(showCaptainTab
      ? [{ href: `/t/${slug}/captain`, label: "Sala do Capitão", exact: false }]
      : []),
  ];

  return (
    <nav
      aria-label="Seções do campeonato"
      className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-3"
    >
      {tabs.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href
          : pathname.startsWith(tab.href);

        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-medium transition-colors",
              active
                ? "bg-amber-500/15 text-amber-300 border border-amber-500/40"
                : "text-slate-300 hover:bg-slate-800/80 hover:text-white border border-transparent",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
