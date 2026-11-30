"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, Eye, EyeOff, KeyRound, LogIn, User } from "lucide-react";
import { loginAction } from "@/features/auth/auth-actions";
import { resolvePostLoginDestination } from "@/features/auth/auth-redirect";
import { Button } from "@/components/ui/button";

export function LoginFormClient({ redirectTo }: { redirectTo: string | null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending) return;
    setErrorMessage(null);

    startTransition(async () => {
      const result = await loginAction({ username, password });
      if (!result.ok) {
        setErrorMessage("Usuário ou senha inválidos.");
        return;
      }

      const destination = resolvePostLoginDestination(
        result.user.role,
        redirectTo,
      );
      router.push(destination);
      router.refresh();
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-labelledby="login-heading"
      className="rounded-2xl border border-slate-800 bg-[#0e1522] p-6 sm:p-8 space-y-5 shadow-xl"
    >
      <div className="space-y-2 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-400">
          <LogIn className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 id="login-heading" className="text-xl font-bold text-white">
          Entrar no Tsurus Camp
        </h1>
        <p className="text-xs text-slate-400">
          Acesse com seu usuário individual para ver seu portal, atuar como
          capitão no draft ou administrar campeonatos.
        </p>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
        >
          <AlertCircle
            className="h-4 w-4 shrink-0 text-rose-400"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="username"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
          >
            Usuário <span aria-hidden="true">*</span>
          </label>
          <div className="relative">
            <User
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="username"
              name="username"
              type="text"
              required
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="ex.: captain_tsr"
              className="h-11 w-full rounded-lg border border-slate-700 bg-[#090d16] pl-9 pr-3 text-base sm:text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="password"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-300"
          >
            Senha <span aria-hidden="true">*</span>
          </label>
          <div className="relative">
            <KeyRound
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              enterKeyHint="done"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Digite sua senha"
              className="h-11 w-full rounded-lg border border-slate-700 bg-[#090d16] pl-9 pr-11 text-base sm:text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="button"
              aria-pressed={showPassword}
              aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-amber-400 cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      <Button
        type="submit"
        variant="gold"
        size="lg"
        loading={isPending}
        className="w-full"
      >
        Entrar
      </Button>

      <div className="border-t border-slate-800/80 pt-3 text-center text-xs text-slate-400">
        A planilha ao vivo e o chaveamento continuam públicos.{" "}
        <Link href="/" className="text-amber-300 hover:underline">
          Ver campeonatos
        </Link>
      </div>
    </form>
  );
}
