"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  AlertCircle,
  ChevronDown,
  LogIn,
  MessageSquare,
  RefreshCw,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { UserRoleBadge } from "@/features/auth/components/user-role-badge";
import {
  DRAFT_CHAT_MAX_LENGTH,
  draftChatMessageSchema,
  sanitizeChatContent,
} from "@/features/draft/draft-chat-utils";
import { cn } from "@/lib/utils";
import type { DraftChatMessageDTO } from "@/types/realtime";

const CHAT_TIME_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatChatTime(timestampMs: number): string {
  return CHAT_TIME_FORMATTER.format(new Date(timestampMs));
}

function getAuthorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function mergeChatMessages(
  existing: DraftChatMessageDTO[],
  incoming: DraftChatMessageDTO[],
): DraftChatMessageDTO[] {
  if (incoming.length === 0) return existing;
  const byId = new Map<number, DraftChatMessageDTO>();
  for (const message of existing) {
    byId.set(message.id, message);
  }
  for (const message of incoming) {
    byId.set(message.id, message);
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.createdAt !== b.createdAt) {
      return a.createdAt - b.createdAt;
    }
    return a.id - b.id;
  });
}

export interface DraftLiveChatProps {
  tournamentSlug: string;
  isAuthenticated: boolean;
  incomingMessage: DraftChatMessageDTO | null;
  loginRedirectPath?: string;
}

export function DraftLiveChat({
  tournamentSlug,
  isAuthenticated,
  incomingMessage,
  loginRedirectPath,
}: DraftLiveChatProps) {
  const panelId = useId();
  const headingId = useId();
  const inputId = useId();
  const counterId = useId();
  const errorId = useId();

  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const [historyMessages, setHistoryMessages] = useState<DraftChatMessageDTO[]>(
    [],
  );
  const [extraMessages, setExtraMessages] = useState<DraftChatMessageDTO[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyReloadToken, setHistoryReloadToken] = useState(0);

  const [draftInput, setDraftInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [isNearBottom, setIsNearBottom] = useState(true);
  const [scrolledUpAtLatestId, setScrolledUpAtLatestId] = useState<
    number | null
  >(null);
  const [prevIncomingMessage, setPrevIncomingMessage] =
    useState<DraftChatMessageDTO | null>(null);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const forceScrollRef = useRef(false);
  const toggleOpenButtonRef = useRef<HTMLButtonElement | null>(null);
  const collapseButtonRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  if (incomingMessage !== prevIncomingMessage) {
    setPrevIncomingMessage(incomingMessage);
    if (incomingMessage) {
      const alreadyExists =
        historyMessages.some((m) => m.id === incomingMessage.id) ||
        extraMessages.some((m) => m.id === incomingMessage.id);

      if (!alreadyExists) {
        setExtraMessages((prev) => mergeChatMessages(prev, [incomingMessage]));
        if (!isOpen) {
          setUnreadCount((count) => count + 1);
        }
      }
    }
  }

  const messages = useMemo(
    () => mergeChatMessages(historyMessages, extraMessages),
    [historyMessages, extraMessages],
  );

  const latestMessageId =
    messages.length > 0 ? messages[messages.length - 1]!.id : null;

  const showNewMessagesButton =
    isOpen &&
    !isNearBottom &&
    latestMessageId !== null &&
    latestMessageId !== scrolledUpAtLatestId;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadHistory() {
      try {
        const response = await fetch(
          `/api/tournaments/${encodeURIComponent(tournamentSlug)}/draft/chat`,
          {
            method: "GET",
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = (await response.json().catch(() => null)) as
          | { ok: true; messages: DraftChatMessageDTO[] }
          | { ok: false; error?: string }
          | null;

        if (!active) return;

        if (!response.ok || !data || !data.ok) {
          setHistoryError(
            (data && !data.ok && data.error) ||
              "Não foi possível carregar o histórico do chat.",
          );
          return;
        }

        setHistoryMessages(data.messages);
        setHistoryError(null);
      } catch (error) {
        if (
          !active ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        setHistoryError("Erro de conexão ao carregar o histórico do chat.");
      } finally {
        if (active) {
          setIsLoadingHistory(false);
        }
      }
    }

    void loadHistory();

    return () => {
      active = false;
      controller.abort();
    };
  }, [tournamentSlug, historyReloadToken]);

  useEffect(() => {
    if (!isOpen) return;
    const container = messagesContainerRef.current;
    if (!container) return;

    if (forceScrollRef.current || isNearBottomRef.current) {
      forceScrollRef.current = false;
      isNearBottomRef.current = true;
      container.scrollTo({
        top: container.scrollHeight,
        behavior: "auto",
      });
    }
  }, [isOpen, messages.length]);

  const handleOpen = () => {
    forceScrollRef.current = true;
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    setUnreadCount(0);
    setIsOpen(true);

    requestAnimationFrame(() => {
      if (isAuthenticated && inputRef.current) {
        inputRef.current.focus();
      } else {
        collapseButtonRef.current?.focus();
      }
    });
  };

  const handleClose = () => {
    setIsOpen(false);
    requestAnimationFrame(() => {
      toggleOpenButtonRef.current?.focus();
    });
  };

  const handleRetryHistory = () => {
    setIsLoadingHistory(true);
    setHistoryError(null);
    setHistoryReloadToken((token) => token + 1);
  };

  const handleMessagesScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const nearBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight <
      48;
    const wasNearBottom = isNearBottomRef.current;
    isNearBottomRef.current = nearBottom;

    if (wasNearBottom && !nearBottom) {
      setScrolledUpAtLatestId(latestMessageId);
    }

    if (nearBottom !== isNearBottom) {
      setIsNearBottom(nearBottom);
    }
  };

  const handleJumpToLatest = () => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: "smooth",
      });
    }
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    setScrolledUpAtLatestId(latestMessageId);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      event.key === "Enter" &&
      (event.nativeEvent.isComposing || event.keyCode === 229)
    ) {
      event.preventDefault();
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAuthenticated || isSending) return;

    const parsed = draftChatMessageSchema.safeParse({ content: draftInput });
    if (!parsed.success) {
      setSubmitError(
        parsed.error.issues[0]?.message ?? "Digite uma mensagem válida.",
      );
      inputRef.current?.focus();
      return;
    }

    setSubmitError(null);
    setIsSending(true);

    try {
      const response = await fetch(
        `/api/tournaments/${encodeURIComponent(tournamentSlug)}/draft/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ content: parsed.data.content }),
        },
      );

      const data = (await response.json().catch(() => null)) as
        | { ok: true; message: DraftChatMessageDTO }
        | { ok: false; error?: string }
        | null;

      if (!response.ok || !data || !data.ok) {
        if (response.status === 429) {
          setSubmitError(
            (data && !data.ok && data.error) ||
              "Aguarde 2 segundos antes de enviar outra mensagem.",
          );
        } else {
          setSubmitError(
            (data && !data.ok && data.error) ||
              "Não foi possível enviar sua mensagem.",
          );
        }
        return;
      }

      forceScrollRef.current = true;
      isNearBottomRef.current = true;
      setIsNearBottom(true);
      setExtraMessages((prev) => mergeChatMessages(prev, [data.message]));
      setDraftInput("");
    } catch {
      setSubmitError("Erro de conexão ao enviar mensagem.");
    } finally {
      setIsSending(false);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  };

  const trimmedLength = sanitizeChatContent(draftInput).length;
  const resolvedRedirectPath =
    loginRedirectPath ?? `/t/${tournamentSlug}/draft`;
  const loginHref = `/login?redirect=${encodeURIComponent(resolvedRedirectPath)}`;

  return (
    <div className="fixed bottom-4 right-4 z-40">
      {!isOpen ? (
        <button
          ref={toggleOpenButtonRef}
          type="button"
          onClick={handleOpen}
          aria-expanded={false}
          aria-controls={panelId}
          className="inline-flex items-center gap-2.5 rounded-full border border-slate-700/90 bg-[#0e1522]/95 px-4 py-2.5 text-sm font-semibold text-white shadow-xl shadow-black/50 backdrop-blur transition-colors hover:border-amber-500/60 hover:bg-[#141e30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 cursor-pointer"
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"
          />
          <MessageSquare
            className="h-4 w-4 text-amber-400"
            aria-hidden="true"
          />
          <span>Chat do Draft</span>
          {unreadCount > 0 ? (
            <span
              aria-label={`${unreadCount} mensagens não lidas`}
              className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold leading-none text-slate-950 tabular-nums"
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </button>
      ) : (
        <aside
          id={panelId}
          aria-labelledby={headingId}
          className="flex h-[440px] max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] sm:w-[380px] flex-col overflow-hidden rounded-xl border border-slate-700/90 bg-[#0e1522]/95 shadow-2xl shadow-black/70 backdrop-blur"
        >
          {/* Cabeçalho do Widget */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#0a101b] px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 animate-pulse"
              />
              <MessageSquare
                className="h-4 w-4 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <h2
                id={headingId}
                className="truncate text-sm font-bold text-white"
              >
                Chat do Draft
              </h2>
              <span className="text-[11px] text-slate-400 tabular-nums">
                ({messages.length})
              </span>
            </div>

            <button
              ref={collapseButtonRef}
              type="button"
              onClick={handleClose}
              aria-expanded={true}
              aria-controls={panelId}
              aria-label="Recolher chat do draft"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 cursor-pointer"
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Lista de Mensagens com Auto-Scroll Inteligente */}
          <div className="relative flex-1 min-h-0">
            <div
              ref={messagesContainerRef}
              onScroll={handleMessagesScroll}
              className="h-full overflow-y-auto overscroll-contain px-3.5 py-3 space-y-2.5"
            >
              {isLoadingHistory && messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-slate-400">
                  <span
                    aria-hidden="true"
                    className="h-5 w-5 animate-spin rounded-full border-2 border-amber-400 border-t-transparent"
                  />
                  <span>Carregando mensagens do chat...</span>
                </div>
              ) : historyError && messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center px-4">
                  <div
                    role="alert"
                    className="flex items-center gap-2 text-xs text-rose-300"
                  >
                    <AlertCircle
                      className="h-4 w-4 shrink-0 text-rose-400"
                      aria-hidden="true"
                    />
                    <span>{historyError}</span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleRetryHistory}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Tentar novamente
                  </Button>
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center px-4 text-xs text-slate-400">
                  Nenhuma mensagem ainda. Acompanhe os picks e interaja ao vivo!
                </div>
              ) : (
                <>
                  {historyError ? (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-2.5 py-1.5 text-[11px] text-rose-200"
                    >
                      <span>{historyError}</span>
                      <button
                        type="button"
                        onClick={handleRetryHistory}
                        className="font-semibold text-amber-300 hover:underline shrink-0 cursor-pointer"
                      >
                        Tentar novamente
                      </button>
                    </div>
                  ) : null}

                  <ul
                    className="space-y-2"
                    aria-label="Mensagens do chat do draft"
                  >
                    {messages.map((msg) => (
                      <li
                        key={msg.id}
                        className="flex items-start gap-2.5 rounded-lg border border-slate-800/80 bg-[#090d16]/80 px-2.5 py-2"
                      >
                        {msg.authorAvatarUrl ? (
                          // Avatar externo opcional sem restrição prévia de remotePatterns
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={msg.authorAvatarUrl}
                            alt=""
                            width={28}
                            height={28}
                            loading="lazy"
                            className="h-7 w-7 shrink-0 rounded-full border border-slate-700 object-cover"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-[11px] font-bold text-amber-300 uppercase"
                          >
                            {getAuthorInitials(msg.authorName)}
                          </span>
                        )}

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-slate-100">
                              {msg.authorName}
                            </span>
                            <UserRoleBadge role={msg.authorRole} />
                            <time
                              dateTime={new Date(msg.createdAt).toISOString()}
                              suppressHydrationWarning
                              className="ml-auto shrink-0 text-[10px] text-slate-400 tabular-nums"
                            >
                              {formatChatTime(msg.createdAt)}
                            </time>
                          </div>
                          <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                            {msg.content}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            {showNewMessagesButton ? (
              <button
                type="button"
                onClick={handleJumpToLatest}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full border border-amber-400/70 bg-amber-500 px-3 py-1 text-xs font-semibold text-slate-950 shadow-lg shadow-black/50 transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 cursor-pointer"
              >
                Novas mensagens ↓
              </button>
            ) : null}
          </div>

          {/* Rodapé: Input Autenticado ou CTA Público */}
          <div className="border-t border-slate-800 bg-[#0a101b] p-3">
            {isAuthenticated ? (
              <form onSubmit={handleSubmit} className="space-y-1.5" noValidate>
                {submitError ? (
                  <div
                    id={errorId}
                    role="alert"
                    className="flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200"
                  >
                    <AlertCircle
                      className="h-3.5 w-3.5 shrink-0 text-rose-400"
                      aria-hidden="true"
                    />
                    <span>{submitError}</span>
                  </div>
                ) : null}

                <div className="flex items-center gap-2">
                  <label htmlFor={inputId} className="sr-only">
                    Mensagem no chat do draft
                  </label>
                  <input
                    ref={inputRef}
                    id={inputId}
                    name="content"
                    type="text"
                    value={draftInput}
                    onChange={(event) => {
                      setDraftInput(event.target.value);
                      if (submitError) setSubmitError(null);
                    }}
                    onKeyDown={handleInputKeyDown}
                    maxLength={DRAFT_CHAT_MAX_LENGTH}
                    enterKeyHint="send"
                    placeholder="Enviar mensagem no draft..."
                    aria-invalid={submitError ? true : undefined}
                    aria-describedby={
                      submitError ? `${counterId} ${errorId}` : counterId
                    }
                    className="h-9 min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#070b12] px-3 text-base sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                  <Button
                    type="submit"
                    variant="gold"
                    size="sm"
                    loading={isSending}
                    aria-label="Enviar mensagem"
                    className="h-9 px-3 shrink-0"
                  >
                    {!isSending ? (
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : null}
                  </Button>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Enter para enviar</span>
                  <span
                    id={counterId}
                    className={cn(
                      "tabular-nums",
                      trimmedLength >= DRAFT_CHAT_MAX_LENGTH
                        ? "font-medium text-amber-300"
                        : "text-slate-400",
                    )}
                  >
                    {trimmedLength}/{DRAFT_CHAT_MAX_LENGTH}
                  </span>
                </div>
              </form>
            ) : (
              <Link
                href={loginHref}
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Faça login para comentar
              </Link>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
