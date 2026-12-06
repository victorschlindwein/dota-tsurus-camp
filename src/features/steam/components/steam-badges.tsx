import { Award, CheckCircle2, Clock, User } from "lucide-react";
import { formatDotaRankTier } from "@/features/steam/steam-utils";
import { cn } from "@/lib/utils";

export type SteamAvatarSize = "xs" | "sm" | "md" | "lg";

const AVATAR_SIZES: Record<
  SteamAvatarSize,
  { px: number; container: string; icon: string }
> = {
  xs: { px: 20, container: "h-5 w-5", icon: "h-3 w-3" },
  sm: { px: 24, container: "h-6 w-6", icon: "h-3.5 w-3.5" },
  md: { px: 32, container: "h-8 w-8", icon: "h-4 w-4" },
  lg: { px: 48, container: "h-12 w-12", icon: "h-6 w-6" },
};

export interface SteamAvatarProps {
  avatarUrl?: string | null;
  alt?: string;
  size?: SteamAvatarSize;
  priority?: boolean;
  className?: string;
}

export function SteamAvatar({
  avatarUrl,
  alt = "",
  size = "sm",
  priority = false,
  className,
}: SteamAvatarProps) {
  const trimmedUrl = avatarUrl?.trim() ?? "";
  const cfg = AVATAR_SIZES[size];

  if (trimmedUrl.length > 0) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={trimmedUrl}
        alt={alt}
        width={cfg.px}
        height={cfg.px}
        referrerPolicy="no-referrer"
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        className={cn(
          "shrink-0 rounded-full object-cover border border-slate-700 bg-slate-900",
          cfg.container,
          className,
        )}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-slate-400",
        cfg.container,
        className,
      )}
    >
      <User className={cfg.icon} aria-hidden="true" />
    </span>
  );
}

const MEDAL_COLORS: Record<string, string> = {
  Immortal:
    "border-rose-400/50 bg-gradient-to-r from-amber-500/20 to-rose-500/20 text-amber-200",
  Divine: "border-violet-400/50 bg-violet-500/15 text-violet-200",
  Ancient: "border-sky-400/50 bg-sky-500/15 text-sky-200",
  Legend: "border-emerald-400/50 bg-emerald-500/15 text-emerald-200",
  Archon: "border-cyan-400/50 bg-cyan-500/15 text-cyan-200",
  Crusader: "border-amber-600/50 bg-amber-700/20 text-amber-300",
  Guardian: "border-slate-500/50 bg-slate-700/35 text-slate-200",
  Herald: "border-zinc-600/50 bg-zinc-800/60 text-zinc-300",
};

export interface DotaMedalBadgeProps {
  rankTier?: number | null;
  compact?: boolean;
  className?: string;
}

export function DotaMedalBadge({
  rankTier,
  compact = false,
  className,
}: DotaMedalBadgeProps) {
  const formatted = formatDotaRankTier(rankTier);
  if (!formatted) {
    return null;
  }

  const colorClass =
    MEDAL_COLORS[formatted.medalName] ??
    "border-slate-700 bg-slate-800 text-slate-200";

  return (
    <span
      title={`Medalha Dota 2: ${formatted.label}`}
      className={cn(
        "inline-flex items-center gap-1 rounded border font-semibold whitespace-nowrap",
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]",
        colorClass,
        className,
      )}
    >
      <Award
        className={compact ? "h-2.5 w-2.5 shrink-0" : "h-3 w-3 shrink-0"}
        aria-hidden="true"
      />
      <span>{formatted.label}</span>
    </span>
  );
}

export interface BotLobbyReadyBadgeProps {
  ready?: boolean | null;
  compact?: boolean;
  className?: string;
}

export function BotLobbyReadyBadge({
  ready = false,
  compact = false,
  className,
}: BotLobbyReadyBadgeProps) {
  const isReady = Boolean(ready);

  return (
    <span
      title={
        isReady
          ? "SteamID64 e AccountID32 validados para convites automáticos de Lobby Bot"
          : "Vincule uma conta Steam válida para liberar convites automáticos de Lobby Bot"
      }
      className={cn(
        "inline-flex items-center gap-1 rounded-full border font-semibold whitespace-nowrap",
        compact ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-[11px]",
        isReady
          ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300"
          : "border-amber-500/40 bg-amber-500/10 text-amber-300",
        className,
      )}
    >
      {isReady ? (
        <CheckCircle2
          className={
            compact
              ? "h-2.5 w-2.5 shrink-0 text-emerald-400"
              : "h-3 w-3 shrink-0 text-emerald-400"
          }
          aria-hidden="true"
        />
      ) : (
        <Clock
          className={
            compact
              ? "h-2.5 w-2.5 shrink-0 text-amber-400"
              : "h-3 w-3 shrink-0 text-amber-400"
          }
          aria-hidden="true"
        />
      )}
      <span>{isReady ? "Pronto para Lobby Bot" : "Steam pendente"}</span>
    </span>
  );
}
