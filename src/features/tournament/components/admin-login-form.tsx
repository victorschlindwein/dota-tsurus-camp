"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, KeyRound, ShieldCheck } from "lucide-react";
import {
  loginAdminAction,
  type AdminLoginActionResult,
} from "@/features/tournament/tournament-actions";
import { Button } from "@/components/ui/button";

export function AdminLoginForm() {
  const router = useRouter();

  const [state, formAction, isPending] = useActionState<
    AdminLoginActionResult | null,
    FormData
  >(async (prevState, formData) => {
    const result = await loginAdminAction(prevState, formData);
    if (result.ok) {
      router.push("/admin");
      router.refresh();
    }
    return result;
  }, null);

  return (
    <form
      action={formAction}
      className="rounded-2xl border border-slate-800 bg-[#0e1522] p-6 sm:p-8 space-y-5 shadow-xl"
    >
      <div className="space-y-2 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-400">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-white">
          Acesso Administrativo (God Mode)
        </h1>
        <p className="text-xs text-slate-400">
          Informe a chave administrativa configurada em{" "}
          <code className="text-amber-300">TSURUS_ADMIN_KEY</code> para
          gerenciar campeonatos, elencos, draft e partidas.
        </p>
      </div>

      {state && !state.ok ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{state.error}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="adminKey"
          className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
        >
          Chave de Administrador
        </label>
        <div className="relative">
          <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            id="adminKey"
            name="adminKey"
            type="password"
            required
            autoComplete="current-password"
            placeholder="Digite a chave secreta..."
            className="h-10 w-full rounded-lg border border-slate-700 bg-[#090d16] pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>
      </div>

      <Button
        type="submit"
        variant="gold"
        size="lg"
        loading={isPending}
        className="w-full"
      >
        Entrar no Painel Admin
      </Button>
    </form>
  );
}
