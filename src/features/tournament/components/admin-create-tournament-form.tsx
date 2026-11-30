"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, PlusCircle } from "lucide-react";
import { createTournamentAction } from "@/features/tournament/tournament-actions";
import { Button } from "@/components/ui/button";
import { slugify } from "@/lib/utils";

export function AdminCreateTournamentForm() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [draftPickSeconds, setDraftPickSeconds] = useState(60);
  const [groupBestOf, setGroupBestOf] = useState<1 | 2 | 3>(1);
  const [playoffBestOf, setPlayoffBestOf] = useState<1 | 3 | 5>(3);
  const [grandFinalBestOf, setGrandFinalBestOf] = useState<1 | 3 | 5>(3);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const effectiveSlug = slug.trim() || slugify(name);

    startTransition(async () => {
      const res = await createTournamentAction({
        name: name.trim(),
        slug: effectiveSlug || undefined,
        draftPickSeconds,
        groupBestOf,
        playoffBestOf,
        grandFinalBestOf,
      });

      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }

      setName("");
      setSlug("");
      setSlugTouched(false);
      router.push(`/admin/t/${res.slug}`);
      router.refresh();
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
    >
      <div className="space-y-1">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <PlusCircle className="h-4 w-4 text-amber-400" />
          Criar Novo Campeonato
        </h2>
        <p className="text-xs text-slate-400">
          Suporta qualquer quantidade N ≥ 4 times, Snake Draft em 4 rodadas e
          Playoffs Asymmetric Double Elimination.
        </p>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <label
            htmlFor="tournament-name"
            className="block text-xs font-medium text-slate-300"
          >
            Nome do Campeonato
          </label>
          <input
            id="tournament-name"
            type="text"
            required
            minLength={2}
            value={name}
            onChange={(e) => {
              const nextName = e.target.value;
              setName(nextName);
              if (!slugTouched) {
                setSlug(slugify(nextName));
              }
            }}
            placeholder="Ex.: Tsurus Cup #2"
            className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="tournament-slug"
            className="block text-xs font-medium text-slate-300"
          >
            Slug da URL
          </label>
          <input
            id="tournament-slug"
            type="text"
            required
            pattern={"^[a-z0-9\\-]+$"}
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value.toLowerCase());
            }}
            placeholder="tsurus-cup-2"
            className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 font-mono text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="draft-seconds"
            className="block text-xs font-medium text-slate-300"
          >
            Tempo por Pick (seg ≥ 5)
          </label>
          <input
            id="draft-seconds"
            type="number"
            min={5}
            max={300}
            required
            value={draftPickSeconds}
            onChange={(e) => setDraftPickSeconds(Number(e.target.value))}
            className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 font-mono text-sm text-white tabular-nums focus:border-amber-400 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="group-best-of"
            className="block text-xs font-medium text-slate-300"
          >
            Formato Fase de Grupos
          </label>
          <select
            id="group-best-of"
            value={groupBestOf}
            onChange={(e) =>
              setGroupBestOf(Number(e.target.value) as 1 | 2 | 3)
            }
            className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white focus:border-amber-400 focus:outline-none"
          >
            <option value={1}>Md1 (1 mapa)</option>
            <option value={2}>Md2 (2 mapas, permite empate 1-1)</option>
            <option value={3}>Md3 (Melhor de 3)</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="playoff-best-of"
            className="block text-xs font-medium text-slate-300"
          >
            Formato Playoffs (Upper/Lower)
          </label>
          <select
            id="playoff-best-of"
            value={playoffBestOf}
            onChange={(e) =>
              setPlayoffBestOf(Number(e.target.value) as 1 | 3 | 5)
            }
            className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white focus:border-amber-400 focus:outline-none"
          >
            <option value={1}>Md1</option>
            <option value={3}>Md3 (Padrão)</option>
            <option value={5}>Md5</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="gf-best-of"
            className="block text-xs font-medium text-slate-300"
          >
            Formato Grand Final
          </label>
          <select
            id="gf-best-of"
            value={grandFinalBestOf}
            onChange={(e) =>
              setGrandFinalBestOf(Number(e.target.value) as 1 | 3 | 5)
            }
            className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white focus:border-amber-400 focus:outline-none"
          >
            <option value={1}>Md1</option>
            <option value={3}>Md3 (Padrão)</option>
            <option value={5}>Md5</option>
          </select>
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="submit" variant="gold" loading={isPending}>
          <PlusCircle className="h-4 w-4" />
          Criar Campeonato
        </Button>
      </div>
    </form>
  );
}
