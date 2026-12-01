import { Suspense } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { SiteHeader, SiteHeaderSkeleton } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Tsurus Brusque — Campeonato & Draft Dota 2",
  description:
    "Plataforma ao vivo de Snake Draft, fase de grupos Round Robin e playoffs Double Elimination dos campeonatos de Dota 2 do Tsurus Brusque.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="dark">
      <body className="min-h-screen bg-[#070b12] text-slate-100 flex flex-col">
        <Suspense fallback={<SiteHeaderSkeleton />}>
          <SiteHeader />
        </Suspense>
        <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
          {children}
        </main>
        <footer className="border-t border-slate-800/80 bg-[#06090f] py-4 text-center text-xs text-slate-500">
          Tsurus Brusque Dota 2 • Broadcast &amp; Draft Engine em Tempo Real
        </footer>
      </body>
    </html>
  );
}
