"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Crown,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Search,
  Shield,
  Unlink,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
  createUserAction,
  linkUserToPlayerAction,
  linkUserToTeamCaptainAction,
  resetUserPasswordAction,
  updateUserAction,
} from "@/features/auth/user-admin-actions";
import { UserRoleBadge } from "@/features/auth/components/user-role-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatPlayerRolesText } from "@/lib/utils";
import type {
  AdminUserDTO,
  AdminUsersManagementData,
} from "@/features/auth/auth-queries";
import type { UserRole } from "@/types/domain";

const ROLE_FILTERS: Array<{ value: "ALL" | UserRole; label: string }> = [
  { value: "ALL", label: "Todos" },
  { value: "ADMIN", label: "ADMIN" },
  { value: "CAPTAIN", label: "CAPTAIN" },
  { value: "MEMBER", label: "MEMBER" },
];

function ResetPasswordDialog({
  user,
  loading,
  onClose,
  onConfirm,
}: {
  user: AdminUserDTO | null;
  loading: boolean;
  onClose: () => void;
  onConfirm: (params: {
    userId: string;
    newPassword: string;
    mustChangePassword: boolean;
  }) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const passwordInputId = useId();
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (user && !dialog.open) {
      setNewPassword("");
      setShowPassword(false);
      setMustChangePassword(true);
      setLocalError(null);
      dialog.showModal();
    } else if (!user && dialog.open) {
      dialog.close();
    }
  }, [user]);

  if (!user) return null;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setLocalError("A nova senha deve ter pelo menos 6 caracteres.");
      return;
    }
    setLocalError(null);
    onConfirm({
      userId: user.id,
      newPassword,
      mustChangePassword,
    });
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!loading) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current && !loading) {
          onClose();
        }
      }}
      className="m-auto w-full max-w-md rounded-xl border border-slate-700 bg-[#0e1522] p-0 text-slate-100 shadow-2xl backdrop:bg-slate-950/80 backdrop:backdrop-blur-xs"
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div className="space-y-1.5">
          <h1 id={titleId} className="text-lg font-semibold text-white">
            Redefinir senha de @{user.username}
          </h1>
          <p className="text-xs text-slate-400">
            Usuário:{" "}
            <strong className="text-slate-200">{user.displayName}</strong>
          </p>
        </div>

        <div
          role="note"
          className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200"
        >
          <AlertTriangle
            className="h-4 w-4 shrink-0 text-amber-400 mt-0.5"
            aria-hidden="true"
          />
          <span>
            Ao confirmar, todas as sessões ativas deste usuário serão revogadas
            imediatamente.
          </span>
        </div>

        {localError ? (
          <p role="alert" className="text-xs text-rose-300">
            {localError}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor={passwordInputId}
            className="block text-xs font-medium text-slate-300"
          >
            Nova Senha (mínimo 6 caracteres)
          </label>
          <div className="relative">
            <input
              id={passwordInputId}
              name="newPassword"
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              maxLength={128}
              autoComplete="new-password"
              autoFocus
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder="Digite a nova senha..."
              className="h-10 w-full rounded-lg border border-slate-700 bg-[#090d16] pl-3 pr-10 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
            <button
              type="button"
              aria-pressed={showPassword}
              aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              onClick={() => setShowPassword((curr) => !curr)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={mustChangePassword}
            onChange={(e) => setMustChangePassword(e.target.checked)}
            className="h-4 w-4 accent-amber-400"
          />
          <span>Exibir aviso de senha redefinida no próximo acesso</span>
        </label>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={loading}
          >
            Cancelar
          </Button>
          <Button type="submit" variant="gold" loading={loading}>
            Confirmar Nova Senha
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export function AdminUsersManagerClient({
  initialData,
  currentAdminUserId,
}: {
  initialData: AdminUsersManagementData;
  currentAdminUserId: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  // Filtros da listagem
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | UserRole>("ALL");

  // Formulário de criação
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>("MEMBER");
  const [newMustChangePassword, setNewMustChangePassword] = useState(false);
  const [createTournamentId, setCreateTournamentId] = useState(
    initialData.tournaments[0]?.id ?? "",
  );
  const [createTeamId, setCreateTeamId] = useState("");
  const [createPlayerId, setCreatePlayerId] = useState("");

  // Edição inline
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editRole, setEditRole] = useState<UserRole>("MEMBER");

  // Modal de reset de senha
  const [resetTargetUser, setResetTargetUser] = useState<AdminUserDTO | null>(
    null,
  );

  // Vínculo por usuário e campeonato
  const [linkingUserId, setLinkingUserId] = useState<string | null>(null);
  const [linkTournamentId, setLinkTournamentId] = useState(
    initialData.tournaments[0]?.id ?? "",
  );
  const [linkTeamId, setLinkTeamId] = useState("");
  const [linkPlayerId, setLinkPlayerId] = useState("");

  const createTournament = useMemo(
    () =>
      initialData.tournaments.find((t) => t.id === createTournamentId) ?? null,
    [initialData.tournaments, createTournamentId],
  );

  const linkTournament = useMemo(
    () =>
      initialData.tournaments.find((t) => t.id === linkTournamentId) ?? null,
    [initialData.tournaments, linkTournamentId],
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return initialData.users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) {
        return false;
      }
      if (
        q.length > 0 &&
        !u.username.toLowerCase().includes(q) &&
        !u.displayName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [initialData.users, roleFilter, searchQuery]);

  const roleCounts = useMemo(() => {
    let admin = 0;
    let captain = 0;
    let member = 0;
    for (const u of initialData.users) {
      if (u.role === "ADMIN") admin++;
      else if (u.role === "CAPTAIN") captain++;
      else member++;
    }
    return { admin, captain, member };
  }, [initialData.users]);

  const handleCreateUser = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending) return;
    setFeedback(null);

    startTransition(async () => {
      const res = await createUserAction({
        username: newUsername,
        displayName: newDisplayName,
        password: newPassword,
        role: newRole,
        mustChangePassword: newMustChangePassword,
        teamId: createTeamId ? createTeamId : null,
        playerId: createPlayerId ? createPlayerId : null,
      });

      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }

      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      setNewRole("MEMBER");
      setNewMustChangePassword(false);
      setCreateTeamId("");
      setCreatePlayerId("");
      setFeedback({
        type: "ok",
        text: `Usuário @${res.data.username} (${res.data.role}) criado com sucesso.`,
      });
      router.refresh();
    });
  };

  const startEditUser = (u: AdminUserDTO) => {
    setEditingUserId(u.id);
    setEditDisplayName(u.displayName);
    setEditRole(u.role);
  };

  const handleSaveUserEdit = (userId: string) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateUserAction({
        userId,
        displayName: editDisplayName,
        role: editRole,
      });

      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }

      setEditingUserId(null);
      setFeedback({
        type: "ok",
        text: `Usuário @${res.data.username} atualizado.`,
      });
      router.refresh();
    });
  };

  const handleToggleUserActive = (user: AdminUserDTO) => {
    if (user.id === currentAdminUserId) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await updateUserAction({
        userId: user.id,
        isActive: !user.isActive,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "ok",
        text: res.data.isActive
          ? `Usuário @${res.data.username} reativado.`
          : `Usuário @${res.data.username} desativado e sessões revogadas.`,
      });
      router.refresh();
    });
  };

  const handleConfirmResetPassword = (params: {
    userId: string;
    newPassword: string;
    mustChangePassword: boolean;
  }) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await resetUserPasswordAction(params);
      setResetTargetUser(null);
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({
        type: "ok",
        text: `Senha de @${res.data.username} redefinida e sessões ativas revogadas.`,
      });
      router.refresh();
    });
  };

  const handleLinkPlayer = (
    userId: string,
    tournamentId: string,
    playerId: string | null,
  ) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await linkUserToPlayerAction({
        userId,
        tournamentId,
        playerId,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setLinkPlayerId("");
      setFeedback({
        type: "ok",
        text: playerId
          ? "Usuário vinculado ao jogador do campeonato."
          : "Vínculo de jogador removido.",
      });
      router.refresh();
    });
  };

  const handleLinkTeamCaptain = (
    userId: string,
    tournamentId: string,
    teamId: string | null,
  ) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await linkUserToTeamCaptainAction({
        userId,
        tournamentId,
        teamId,
      });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setLinkTeamId("");
      setFeedback({
        type: "ok",
        text: teamId
          ? "Usuário vinculado como capitão do time."
          : "Vínculo de capitão removido.",
      });
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0e1522] p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
            <Shield className="h-4 w-4" aria-hidden="true" />
            Administração de Contas &amp; RBAC
          </div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">
            Gerenciamento de Usuários
          </h1>
          <p className="text-xs text-slate-400 tabular-nums">
            {initialData.users.length} contas • {roleCounts.admin} ADMIN •{" "}
            {roleCounts.captain} CAPTAIN • {roleCounts.member} MEMBER
          </p>
        </div>

        <Link
          href="/admin"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Voltar para Campeonatos
        </Link>
      </section>

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "error"
              ? "flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-4 py-2.5 text-sm text-rose-200"
              : "flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-200"
          }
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

      {/* Formulário de Criação de Usuário */}
      <form
        onSubmit={handleCreateUser}
        aria-labelledby="create-user-heading"
        className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2
            id="create-user-heading"
            className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2"
          >
            <UserPlus className="h-4 w-4 text-amber-400" aria-hidden="true" />
            Criar Nova Conta
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label htmlFor="new-username" className="text-xs text-slate-300">
              Username (login)
            </label>
            <input
              id="new-username"
              name="username"
              type="text"
              required
              minLength={3}
              maxLength={40}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="ex.: captain_tsr"
              className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 font-mono text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="new-display-name"
              className="text-xs text-slate-300"
            >
              Nome de Exibição
            </label>
            <input
              id="new-display-name"
              name="displayName"
              type="text"
              required
              minLength={2}
              maxLength={60}
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder="Ex.: Rovaris"
              className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="new-password" className="text-xs text-slate-300">
              Senha Inicial (mín. 6 chars)
            </label>
            <div className="relative">
              <input
                id="new-password"
                name="password"
                type={showNewPassword ? "text" : "password"}
                required
                minLength={6}
                maxLength={128}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="******"
                className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] pl-3 pr-9 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                aria-pressed={showNewPassword}
                aria-label={showNewPassword ? "Ocultar senha" : "Mostrar senha"}
                onClick={() => setShowNewPassword((curr) => !curr)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
              >
                {showNewPassword ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="new-role" className="text-xs text-slate-300">
              Papel (Role)
            </label>
            <select
              id="new-role"
              name="role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] px-3 text-sm text-white focus:border-amber-400 focus:outline-none"
            >
              <option value="MEMBER">MEMBER (Integrante)</option>
              <option value="CAPTAIN">CAPTAIN (Capitão)</option>
              <option value="ADMIN">ADMIN (Administrador)</option>
            </select>
          </div>
        </div>

        {/* Vínculo Opcional na Criação */}
        {initialData.tournaments.length > 0 ? (
          <div className="grid gap-3 rounded-lg border border-slate-800 bg-[#090d16] p-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor="create-tournament"
                className="text-xs text-slate-400"
              >
                Campeonato para vínculo opcional
              </label>
              <select
                id="create-tournament"
                value={createTournamentId}
                onChange={(e) => {
                  setCreateTournamentId(e.target.value);
                  setCreateTeamId("");
                  setCreatePlayerId("");
                }}
                className="h-8 w-full rounded border border-slate-700 bg-[#0e1522] px-2 text-xs text-slate-100"
              >
                {initialData.tournaments.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="create-team" className="text-xs text-slate-400">
                Capitão do Time (opcional)
              </label>
              <select
                id="create-team"
                value={createTeamId}
                onChange={(e) => setCreateTeamId(e.target.value)}
                className="h-8 w-full rounded border border-slate-700 bg-[#0e1522] px-2 text-xs text-slate-100"
              >
                <option value="">Sem vínculo de time</option>
                {(createTournament?.teams ?? []).map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    [{tm.tag}] {tm.name}
                    {tm.captainUserId ? " (já vinculado)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="create-player" className="text-xs text-slate-400">
                Vincular a Jogador (opcional)
              </label>
              <select
                id="create-player"
                value={createPlayerId}
                onChange={(e) => setCreatePlayerId(e.target.value)}
                className="h-8 w-full rounded border border-slate-700 bg-[#0e1522] px-2 text-xs text-slate-100"
              >
                <option value="">Sem vínculo de jogador</option>
                {(createTournament?.players ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nickname} ({formatPlayerRolesText(p.roles)})
                    {p.userId ? " (já vinculado)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={newMustChangePassword}
              onChange={(e) => setNewMustChangePassword(e.target.checked)}
              className="h-4 w-4 accent-amber-400"
            />
            <span>Marcar senha como temporária (aviso no portal)</span>
          </label>

          <Button type="submit" variant="gold" loading={isPending}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Criar Usuário
          </Button>
        </div>
      </form>

      {/* Lista e Gestão de Usuários */}
      <section className="rounded-xl border border-slate-800 bg-[#0e1522] p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <h2 className="text-base font-bold text-white">
              Contas Cadastradas ({filteredUsers.length})
            </h2>
          </div>

          <search className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar usuário ou nome..."
              aria-label="Buscar usuário por username ou nome"
              className="h-9 w-full rounded-lg border border-slate-700 bg-[#090d16] pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </search>
        </div>

        <div
          role="group"
          aria-label="Filtrar contas por role"
          className="flex flex-wrap gap-1.5"
        >
          {ROLE_FILTERS.map((filter) => {
            const active = roleFilter === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={active}
                onClick={() => setRoleFilter(filter.value)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  active
                    ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                    : "border-slate-800 bg-[#090d16] text-slate-300 hover:border-slate-700 hover:text-white",
                )}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        {filteredUsers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
            Nenhum usuário encontrado com os filtros atuais.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredUsers.map((user) => {
              const isEditing = editingUserId === user.id;
              const isLinking = linkingUserId === user.id;
              const isSelf = user.id === currentAdminUserId;

              return (
                <article
                  key={user.id}
                  className="rounded-xl border border-slate-800 bg-[#090e18] p-4 space-y-3"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    {isEditing ? (
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Nome de exibição de ${user.username}`}
                          value={editDisplayName}
                          onChange={(e) => setEditDisplayName(e.target.value)}
                          className="h-8 w-52 rounded border border-slate-700 bg-[#0e1522] px-2.5 text-sm text-white"
                        />
                        <select
                          aria-label={`Role de ${user.username}`}
                          value={editRole}
                          onChange={(e) =>
                            setEditRole(e.target.value as UserRole)
                          }
                          className="h-8 rounded border border-slate-700 bg-[#0e1522] px-2 text-xs text-white"
                        >
                          <option value="MEMBER">MEMBER</option>
                          <option value="CAPTAIN">CAPTAIN</option>
                          <option value="ADMIN">ADMIN</option>
                        </select>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={isPending}
                          onClick={() => handleSaveUserEdit(user.id)}
                        >
                          Salvar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingUserId(null)}
                        >
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white text-sm">
                            {user.displayName}
                          </span>
                          <span className="font-mono text-xs text-slate-400">
                            @{user.username}
                          </span>
                          <UserRoleBadge role={user.role} />
                          <Badge variant={user.isActive ? "radiant" : "dire"}>
                            {user.isActive ? "Ativo" : "Inativo"}
                          </Badge>
                          {user.mustChangePassword ? (
                            <Badge variant="muted">Senha temporária</Badge>
                          ) : null}
                          {isSelf ? <Badge variant="sky">Você</Badge> : null}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isEditing ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => startEditUser(user)}
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          Editar
                        </Button>
                      ) : null}

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => setResetTargetUser(user)}
                      >
                        <KeyRound
                          className="h-3.5 w-3.5 text-amber-400"
                          aria-hidden="true"
                        />
                        Resetar Senha
                      </Button>

                      <Button
                        size="sm"
                        variant={isLinking ? "secondary" : "outline"}
                        disabled={
                          isPending || initialData.tournaments.length === 0
                        }
                        onClick={() => {
                          setLinkingUserId((curr) =>
                            curr === user.id ? null : user.id,
                          );
                          setLinkTeamId("");
                          setLinkPlayerId("");
                        }}
                      >
                        <Link2
                          className="h-3.5 w-3.5 text-sky-400"
                          aria-hidden="true"
                        />
                        Vínculos
                      </Button>

                      <Button
                        size="sm"
                        variant={user.isActive ? "danger" : "primary"}
                        disabled={isPending || isSelf}
                        title={
                          isSelf
                            ? "Você não pode desativar sua própria conta"
                            : user.isActive
                              ? "Desativar usuário e revogar sessões"
                              : "Reativar usuário"
                        }
                        onClick={() => handleToggleUserActive(user)}
                      >
                        {user.isActive ? "Desativar" : "Ativar"}
                      </Button>
                    </div>
                  </div>

                  {/* Vínculos atuais */}
                  {user.captainTeams.length > 0 ||
                  user.linkedPlayers.length > 0 ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {user.captainTeams.map((ct) => (
                        <div
                          key={`${ct.tournamentId}:${ct.teamId}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-200"
                        >
                          <Crown
                            className="h-3 w-3 text-amber-400"
                            aria-hidden="true"
                          />
                          <span>
                            Capitão: [{ct.teamTag}] {ct.teamName} (
                            {ct.tournamentName})
                          </span>
                          <button
                            type="button"
                            disabled={isPending}
                            aria-label={`Desvincular ${user.username} como capitão de ${ct.teamName}`}
                            onClick={() =>
                              handleLinkTeamCaptain(
                                user.id,
                                ct.tournamentId,
                                null,
                              )
                            }
                            className="ml-1 rounded p-0.5 text-amber-300 hover:bg-amber-500/20 hover:text-white cursor-pointer"
                          >
                            <Unlink className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      ))}

                      {user.linkedPlayers.map((lp) => (
                        <div
                          key={`${lp.tournamentId}:${lp.playerId}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-200"
                        >
                          <UserCheck
                            className="h-3 w-3 text-emerald-400"
                            aria-hidden="true"
                          />
                          <span>
                            Jogador: {lp.nickname} ({lp.tournamentName})
                          </span>
                          <button
                            type="button"
                            disabled={isPending}
                            aria-label={`Desvincular ${user.username} do jogador ${lp.nickname}`}
                            onClick={() =>
                              handleLinkPlayer(user.id, lp.tournamentId, null)
                            }
                            className="ml-1 rounded p-0.5 text-emerald-300 hover:bg-emerald-500/20 hover:text-white cursor-pointer"
                          >
                            <Unlink className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* Painel expandido de vínculos */}
                  {isLinking && linkTournament ? (
                    <div className="rounded-lg border border-slate-800 bg-[#0e1522] p-3 space-y-3">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="space-y-1">
                          <label
                            htmlFor={`link-tour-${user.id}`}
                            className="text-xs text-slate-400"
                          >
                            Campeonato
                          </label>
                          <select
                            id={`link-tour-${user.id}`}
                            value={linkTournamentId}
                            onChange={(e) => {
                              setLinkTournamentId(e.target.value);
                              setLinkTeamId("");
                              setLinkPlayerId("");
                            }}
                            className="h-8 w-full rounded border border-slate-700 bg-[#090d16] px-2 text-xs text-white"
                          >
                            {initialData.tournaments.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`link-cap-${user.id}`}
                            className="text-xs text-slate-400"
                          >
                            Vincular Capitão ao Time
                          </label>
                          <div className="flex gap-1.5">
                            <select
                              id={`link-cap-${user.id}`}
                              value={linkTeamId}
                              onChange={(e) => setLinkTeamId(e.target.value)}
                              className="h-8 flex-1 rounded border border-slate-700 bg-[#090d16] px-2 text-xs text-white"
                            >
                              <option value="">Selecionar time...</option>
                              {linkTournament.teams.map((tm) => (
                                <option key={tm.id} value={tm.id}>
                                  [{tm.tag}] {tm.name}
                                </option>
                              ))}
                            </select>
                            <Button
                              size="sm"
                              variant="gold"
                              disabled={!linkTeamId || isPending}
                              onClick={() =>
                                handleLinkTeamCaptain(
                                  user.id,
                                  linkTournament.id,
                                  linkTeamId,
                                )
                              }
                            >
                              Vincular
                            </Button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`link-player-${user.id}`}
                            className="text-xs text-slate-400"
                          >
                            Vincular ao Jogador
                          </label>
                          <div className="flex gap-1.5">
                            <select
                              id={`link-player-${user.id}`}
                              value={linkPlayerId}
                              onChange={(e) => setLinkPlayerId(e.target.value)}
                              className="h-8 flex-1 rounded border border-slate-700 bg-[#090d16] px-2 text-xs text-white"
                            >
                              <option value="">Selecionar jogador...</option>
                              {linkTournament.players.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.nickname} ({formatPlayerRolesText(p.roles)}
                                  )
                                </option>
                              ))}
                            </select>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={!linkPlayerId || isPending}
                              onClick={() =>
                                handleLinkPlayer(
                                  user.id,
                                  linkTournament.id,
                                  linkPlayerId,
                                )
                              }
                            >
                              Vincular
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ResetPasswordDialog
        user={resetTargetUser}
        loading={isPending}
        onClose={() => setResetTargetUser(null)}
        onConfirm={handleConfirmResetPassword}
      />
    </div>
  );
}
