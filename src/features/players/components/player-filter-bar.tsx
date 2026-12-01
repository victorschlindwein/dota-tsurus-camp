"use client";

import { useId } from "react";
import { RotateCcw, Search, X } from "lucide-react";
import {
  DEFAULT_PLAYER_FILTER_CRITERIA,
  hasActivePlayerFilters,
  type PlayerFilterCriteria,
  type RoleMatchMode,
} from "@/features/players/player-filters";
import {
  PLAYER_ROLE_LABELS,
  PLAYER_ROLE_SHORT_LABELS,
  cn,
  normalizePlayerRoles,
} from "@/lib/utils";
import { PLAYER_ROLE_ORDER, type PlayerRole } from "@/types/domain";

const ROLE_MODE_OPTIONS: ReadonlyArray<{
  value: RoleMatchMode;
  label: string;
  compactLabel: string;
}> = [
  {
    value: "OR",
    label: "Qualquer uma das posições (OR)",
    compactLabel: "Qualquer (OR)",
  },
  {
    value: "AND",
    label: "Todas as posições selecionadas (AND)",
    compactLabel: "Todas (AND)",
  },
];

export interface PlayerFilterBarProps {
  criteria: PlayerFilterCriteria;
  onChange: (next: PlayerFilterCriteria) => void;
  totalCount: number;
  filteredCount: number;
  showAvailabilityToggle?: boolean;
  searchPlaceholder?: string;
  compact?: boolean;
}

/**
 * Reusable multi-filter bar for player lists and draft pools.
 * Supports multi-role toggle chips (OR/AND), text search, availability toggle, and quick reset.
 */
export function PlayerFilterBar({
  criteria,
  onChange,
  totalCount,
  filteredCount,
  showAvailabilityToggle = true,
  searchPlaceholder = "Buscar jogador por nickname...",
  compact = false,
}: PlayerFilterBarProps) {
  const searchInputId = useId();
  const availabilityCheckboxId = useId();

  const filtersActive = hasActivePlayerFilters(criteria);

  const handleToggleRole = (role: PlayerRole) => {
    const nextRoles = criteria.roles.includes(role)
      ? criteria.roles.filter((r) => r !== role)
      : normalizePlayerRoles([...criteria.roles, role]);

    onChange({
      ...criteria,
      roles: nextRoles,
    });
  };

  const handleRoleModeChange = (roleMode: RoleMatchMode) => {
    if (criteria.roleMode === roleMode) return;
    onChange({
      ...criteria,
      roleMode,
    });
  };

  const handleSearchChange = (search: string) => {
    onChange({
      ...criteria,
      search,
    });
  };

  const handleAvailabilityChange = (onlyAvailable: boolean) => {
    onChange({
      ...criteria,
      onlyAvailable,
    });
  };

  const handleReset = () => {
    onChange(DEFAULT_PLAYER_FILTER_CRITERIA);
  };

  return (
    <div
      className={cn(
        "rounded-lg border border-slate-800 bg-[#090d16]/80",
        compact ? "p-3 space-y-2.5" : "p-3.5 sm:p-4 space-y-3",
      )}
    >
      {/* Busca textual e disponibilidade */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1 min-w-0">
          <label htmlFor={searchInputId} className="sr-only">
            {searchPlaceholder}
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="search"
            value={criteria.search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className={cn(
              "w-full rounded-lg border border-slate-700 bg-[#090d16] pl-9 text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none",
              criteria.search.length > 0 ? "pr-8" : "pr-3",
              compact ? "h-8 text-xs" : "h-9 text-sm",
            )}
          />
          {criteria.search.length > 0 ? (
            <button
              type="button"
              onClick={() => handleSearchChange("")}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {showAvailabilityToggle ? (
          <label
            htmlFor={availabilityCheckboxId}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 select-none transition-colors cursor-pointer",
              compact ? "h-8 text-xs" : "h-9 text-xs sm:text-sm",
              criteria.onlyAvailable
                ? "border-amber-500/50 bg-amber-500/15 text-amber-200"
                : "border-slate-700 bg-[#090d16] text-slate-300 hover:border-slate-600 hover:text-white",
            )}
          >
            <input
              id={availabilityCheckboxId}
              type="checkbox"
              checked={criteria.onlyAvailable}
              onChange={(e) => handleAvailabilityChange(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090d16] accent-amber-500 cursor-pointer"
            />
            <span>Apenas disponíveis</span>
          </label>
        ) : null}
      </div>

      {/* Seleção múltipla de posições + modo OR/AND */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Filtrar por posições"
          className="flex flex-wrap items-center gap-1.5"
        >
          {PLAYER_ROLE_ORDER.map((role) => {
            const selected = criteria.roles.includes(role);
            return (
              <button
                key={role}
                type="button"
                aria-pressed={selected}
                title={PLAYER_ROLE_LABELS[role]}
                aria-label={PLAYER_ROLE_LABELS[role]}
                onClick={() => handleToggleRole(role)}
                className={cn(
                  "rounded-lg border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 cursor-pointer",
                  compact ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-xs",
                  selected
                    ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                    : "border-slate-800 bg-[#0e1522] text-slate-300 hover:border-slate-700 hover:text-white",
                )}
              >
                {compact ? (
                  PLAYER_ROLE_SHORT_LABELS[role]
                ) : (
                  <>
                    <span className="sm:hidden">
                      {PLAYER_ROLE_SHORT_LABELS[role]}
                    </span>
                    <span className="hidden sm:inline">
                      {PLAYER_ROLE_LABELS[role]}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Modo de combinação das posições"
          className="inline-flex self-start rounded-lg border border-slate-800 bg-[#0e1522] p-0.5 lg:self-auto"
        >
          {ROLE_MODE_OPTIONS.map((option) => {
            const active = criteria.roleMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                title={option.label}
                aria-label={option.label}
                onClick={() => handleRoleModeChange(option.value)}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 cursor-pointer",
                  active
                    ? "border-amber-500/40 bg-amber-500/20 text-amber-200"
                    : "border-transparent text-slate-400 hover:text-slate-200",
                )}
              >
                {compact ? option.compactLabel : option.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Contador e reset rápido */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <p className="text-slate-400 tabular-nums" aria-live="polite">
          Exibindo{" "}
          <span className="font-semibold text-slate-200">{filteredCount}</span>{" "}
          de <span className="font-semibold text-slate-200">{totalCount}</span>{" "}
          jogadores
        </p>

        {filtersActive ? (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0e1522] px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Limpar filtros
          </button>
        ) : null}
      </div>
    </div>
  );
}
