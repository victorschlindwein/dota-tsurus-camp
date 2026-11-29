import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant =
  "default" | "gold" | "radiant" | "dire" | "sky" | "muted" | "live";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: "bg-slate-800 text-slate-200 border-slate-700",
  gold: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  radiant: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  dire: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  sky: "bg-sky-500/15 text-sky-300 border-sky-500/40",
  muted: "bg-slate-900 text-slate-400 border-slate-800",
  live: "bg-emerald-500/20 text-emerald-200 border-emerald-400/50",
};

export function Badge({
  variant = "default",
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide whitespace-nowrap",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {variant === "live" ? (
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
      ) : null}
      {children}
    </span>
  );
}
