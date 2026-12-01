import Link from "next/link";
import { SearchX } from "lucide-react";

export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-lg py-20">
      <div className="rounded-xl border border-slate-800 bg-[#0e1522] p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-400">
          <SearchX className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-white">Página não encontrada</h1>
        <p className="text-sm text-slate-400">
          O campeonato, sala de capitão ou recurso solicitado não existe ou o
          link expirou.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center rounded-lg bg-amber-500 px-4 text-sm font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
          >
            Ver campeonatos
          </Link>
        </div>
      </div>
    </div>
  );
}
