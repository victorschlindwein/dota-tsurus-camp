"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Link2,
  RefreshCw,
  Unlink,
} from "lucide-react";
import {
  buildCanonicalSteamProfileUrl,
  isPlayerReadyForBotLobby,
  parseSteamIdentifier,
  trySteamId64ToAccountId,
} from "@/features/steam/steam-utils";
import {
  BotLobbyReadyBadge,
  DotaMedalBadge,
  SteamAvatar,
} from "@/features/steam/components/steam-badges";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface SteamLinkCardProps {
  steamId64: string | null;
  steamAccountId32: number | null;
  steamProfileUrl: string | null;
  steamPersonaName: string | null;
  steamAvatarUrl: string | null;
  dotaRankTier: number | null;
  steamSyncedAt: number | null;
}

interface SteamProfileApiResponse {
  ok?: boolean;
  cached?: boolean;
  syncedPlayerIds?: string[];
  error?: string;
}

function formatSyncedPlayersSuffix(syncedPlayerIds?: string[]): string {
  const count = Array.isArray(syncedPlayerIds) ? syncedPlayerIds.length : 0;
  if (count <= 0) return "";
  return count === 1
    ? " 1 inscrição em campeonato foi sincronizada automaticamente."
    : ` ${count} inscrições em campeonatos foram sincronizadas automaticamente.`;
}

function formatSyncTimestamp(timestampMs: number): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(timestampMs);
}

export function SteamLinkCard({
  steamId64,
  steamAccountId32,
  steamProfileUrl,
  steamPersonaName,
  steamAvatarUrl,
  dotaRankTier,
  steamSyncedAt,
}: SteamLinkCardProps) {
  const router = useRouter();
  const [isRefreshingRouter, startRouterTransition] = useTransition();

  const headingId = useId();
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [identifier, setIdentifier] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<
    "link" | "refresh" | "unlink" | null
  >(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const isLinked = Boolean(steamId64);
  const resolvedAccountId32 =
    steamAccountId32 ?? (steamId64 ? trySteamId64ToAccountId(steamId64) : null);
  const resolvedProfileUrl =
    steamProfileUrl ??
    (steamId64 ? buildCanonicalSteamProfileUrl(steamId64) : null);
  const botLobbyReady = isPlayerReadyForBotLobby({
    steamId64,
    steamAccountId32: resolvedAccountId32,
  });
  const isBusy = activeAction !== null || isRefreshingRouter;

  const handleLinkSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;

    const trimmed = identifier.trim();
    const clientParsed = parseSteamIdentifier(trimmed);
    if (!clientParsed.ok) {
      setFieldError(clientParsed.error);
      setFeedback({ type: "error", text: clientParsed.error });
      inputRef.current?.focus();
      return;
    }

    setFieldError(null);
    setFeedback(null);
    setActiveAction("link");

    try {
      const response = await fetch("/api/profile/steam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: trimmed }),
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as SteamProfileApiResponse;

      if (!response.ok || !data.ok) {
        const msg =
          data.error ?? "Não foi possível vincular o perfil Steam informado.";
        setFieldError(msg);
        setFeedback({ type: "error", text: msg });
        inputRef.current?.focus();
        return;
      }

      setIdentifier("");
      const baseText = isLinked
        ? "Conta Steam alterada e sincronizada com sucesso."
        : "Conta Steam vinculada e sincronizada com sucesso.";
      setFeedback({
        type: "ok",
        text: `${baseText}${formatSyncedPlayersSuffix(data.syncedPlayerIds)}`,
      });
      startRouterTransition(() => {
        router.refresh();
      });
    } catch {
      const msg = "Erro de conexão ao consultar a API Steam.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setActiveAction(null);
    }
  };

  const handleRefresh = async () => {
    if (isBusy || !isLinked) return;

    setFieldError(null);
    setFeedback(null);
    setActiveAction("refresh");

    try {
      const response = await fetch("/api/profile/steam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceRefresh: true }),
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as SteamProfileApiResponse;

      if (!response.ok || !data.ok) {
        setFeedback({
          type: "error",
          text:
            data.error ?? "Não foi possível atualizar os dados Steam agora.",
        });
        return;
      }

      setFeedback({
        type: "ok",
        text: `Avatar, nickname e medalha Dota 2 atualizados.${formatSyncedPlayersSuffix(data.syncedPlayerIds)}`,
      });
      startRouterTransition(() => {
        router.refresh();
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de conexão ao atualizar os dados Steam.",
      });
    } finally {
      setActiveAction(null);
    }
  };

  const handleUnlink = async () => {
    if (isBusy || !isLinked) return;

    setFieldError(null);
    setFeedback(null);
    setActiveAction("unlink");

    try {
      const response = await fetch("/api/profile/steam", {
        method: "DELETE",
      });

      const data = (await response
        .json()
        .catch(() => ({}))) as SteamProfileApiResponse;

      if (!response.ok || !data.ok) {
        setFeedback({
          type: "error",
          text: data.error ?? "Não foi possível desvincular a conta Steam.",
        });
        return;
      }

      setIdentifier("");
      setFeedback({
        type: "ok",
        text: "Conta Steam desvinculada do seu perfil.",
      });
      startRouterTransition(() => {
        router.refresh();
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de conexão ao desvincular a conta Steam.",
      });
    } finally {
      setActiveAction(null);
    }
  };

  const describedBy = fieldError ? `${hintId} ${errorId}` : hintId;

  return (
    <section
      id="steam-link"
      aria-labelledby={headingId}
      className="scroll-mt-20 rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id={headingId}
              className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2"
            >
              <Link2 className="h-4 w-4 text-sky-400" aria-hidden="true" />
              Integração Steam &amp; Medalha Dota 2
            </h2>
            <BotLobbyReadyBadge ready={botLobbyReady} />
          </div>
          <p className="text-xs text-slate-400">
            Vincule seu SteamID64, AccountID ou URL do perfil para exibir seu
            avatar oficial, medalha ranqueada e habilitar convites automáticos
            de Lobby Bot nos campeonatos.
          </p>
        </div>

        {isLinked ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={activeAction === "refresh"}
              disabled={isBusy}
              onClick={handleRefresh}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Atualizar dados Steam
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={activeAction === "unlink"}
              disabled={isBusy}
              onClick={handleUnlink}
              className="border-rose-500/35 text-rose-200 hover:bg-rose-950/40 hover:border-rose-400/50"
            >
              <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
              Desvincular
            </Button>
          </div>
        ) : null}
      </div>

      {isLinked && steamId64 ? (
        <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#090e18] p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <SteamAvatar
              avatarUrl={steamAvatarUrl}
              size="lg"
              alt={
                steamPersonaName
                  ? `Avatar Steam de ${steamPersonaName}`
                  : "Avatar Steam"
              }
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-bold text-white">
                  {steamPersonaName ?? "Perfil Steam vinculado"}
                </span>
                <DotaMedalBadge rankTier={dotaRankTier} />
                <BotLobbyReadyBadge ready={botLobbyReady} compact />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                <span className="font-mono tabular-nums">
                  SteamID64: {steamId64}
                </span>
                {resolvedAccountId32 !== null ? (
                  <span className="font-mono tabular-nums">
                    AccountID32: {resolvedAccountId32}
                  </span>
                ) : null}
                {steamSyncedAt !== null ? (
                  <span>
                    Sincronizado em{" "}
                    <time
                      dateTime={new Date(steamSyncedAt).toISOString()}
                      suppressHydrationWarning
                    >
                      {formatSyncTimestamp(steamSyncedAt)}
                    </time>
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {resolvedProfileUrl ? (
            <a
              href={resolvedProfileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-700 bg-[#0e1522] px-3 py-1.5 text-xs font-medium text-sky-300 hover:border-sky-400/50 hover:text-sky-200 transition-colors sm:self-auto"
            >
              <span>Abrir na Steam</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      ) : null}

      <form
        onSubmit={handleLinkSubmit}
        aria-labelledby={headingId}
        noValidate
        className="space-y-2.5"
      >
        <div className="space-y-1.5">
          <label
            htmlFor={inputId}
            className="block text-xs font-medium text-slate-300"
          >
            {isLinked
              ? "Alterar conta Steam (SteamID64, AccountID ou URL)"
              : "SteamID64, AccountID ou URL do perfil Steam"}
          </label>
          <p id={hintId} className="text-[11px] text-slate-400">
            Exemplos: <code className="text-slate-300">76561198012345678</code>,{" "}
            <code className="text-slate-300">52079950</code>,{" "}
            <code className="text-slate-300">
              steamcommunity.com/profiles/...
            </code>{" "}
            ou <code className="text-slate-300">steamcommunity.com/id/...</code>
          </p>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              ref={inputRef}
              id={inputId}
              name="steamIdentifier"
              type="text"
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                if (fieldError) {
                  setFieldError(null);
                }
              }}
              onBlur={() => {
                const trimmed = identifier.trim();
                if (trimmed.length === 0) return;
                const parsed = parseSteamIdentifier(trimmed);
                if (!parsed.ok) {
                  setFieldError(parsed.error);
                }
              }}
              aria-invalid={fieldError ? "true" : "false"}
              aria-describedby={describedBy}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              placeholder="https://steamcommunity.com/id/seunick ou 76561198..."
              className={cn(
                "h-10 flex-1 rounded-lg border bg-[#090d16] px-3 text-sm text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400",
                fieldError ? "border-rose-500/70" : "border-slate-700",
              )}
            />

            <Button
              type="submit"
              variant="gold"
              size="md"
              loading={activeAction === "link"}
              disabled={isBusy}
              className="shrink-0 sm:h-10"
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              {isLinked ? "Alterar Steam" : "Vincular Steam"}
            </Button>
          </div>
        </div>

        {fieldError ? (
          <p id={errorId} className="text-xs text-rose-300">
            {fieldError}
          </p>
        ) : null}
      </form>

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          aria-live={feedback.type === "error" ? "assertive" : "polite"}
          className={cn(
            "flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs",
            feedback.type === "error"
              ? "border-rose-500/50 bg-rose-950/40 text-rose-200"
              : "border-emerald-500/50 bg-emerald-950/30 text-emerald-200",
          )}
        >
          {feedback.type === "error" ? (
            <AlertCircle
              className="h-4 w-4 shrink-0 text-rose-400"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}
    </section>
  );
}
