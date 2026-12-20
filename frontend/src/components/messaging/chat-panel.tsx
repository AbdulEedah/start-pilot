"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Info, Loader2, MessageSquare, Send, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import {
  MAX_MESSAGE_LENGTH,
  apiErrorMessage,
  messagingApi,
  type DirectMessage,
  type MentorThread,
  type ThreadRole,
} from "@/lib/api/messaging"
import { MESSAGES_CHANGED_EVENT } from "@/lib/use-unread-messages"

const MESSAGE_POLL_MS = 4_000
const THREAD_POLL_MS = 10_000

interface ChatPanelProps {
  viewerRole: ThreadRole
  /** Thread to open first (e.g. from ?thread=). */
  initialThreadId?: number | null
  /** Shown in the list column when there are no conversations yet. */
  emptyState: React.ReactNode
  /** Optional side panel rendered next to the open conversation. */
  renderContext?: (thread: MentorThread) => React.ReactNode
  /** Called when the open conversation changes, e.g. to sync the URL. */
  onThreadChange?: (threadId: number | null) => void
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase()
}

function formatTime(iso: string | null): string {
  if (!iso) return ""
  const date = new Date(iso)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  }
  const diffDays = (now.getTime() - date.getTime()) / 86_400_000
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: "short" })
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" })
}

function Avatar({ name, src, size = "md" }: { name: string; src?: string; size?: "md" | "lg" }) {
  const dimension = size === "lg" ? "w-10 h-10 text-sm" : "w-9 h-9 text-xs"
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={`${dimension} rounded-full object-cover shrink-0`} />
  }
  return (
    <div
      className={`${dimension} rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center shrink-0`}
      aria-hidden
    >
      {initials(name)}
    </div>
  )
}

export function ChatPanel({
  viewerRole,
  initialThreadId = null,
  emptyState,
  renderContext,
  onThreadChange,
}: ChatPanelProps) {
  const [threads, setThreads] = useState<MentorThread[]>([])
  const [loadingThreads, setLoadingThreads] = useState(true)
  const [activeId, setActiveId] = useState<number | null>(initialThreadId)
  const [activeThread, setActiveThread] = useState<MentorThread | null>(null)
  const [messages, setMessages] = useState<DirectMessage[]>([])
  const [loadingMessages, setLoadingMessages] = useState(initialThreadId !== null)
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [showContext, setShowContext] = useState(false)

  const activeIdRef = useRef<number | null>(activeId)
  const lastIdRef = useRef(0)
  const loadedRef = useRef(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)
  const autoSelectedRef = useRef(false)

  // ── Thread list ──────────────────────────────────────────────────────────
  const refreshThreads = useCallback(
    () =>
      messagingApi
        .getThreads()
        .then((res) => {
          setThreads(res.threads)
          setLoadingThreads(false)
          return res.threads as MentorThread[] | null
        })
        .catch(() => {
          // Polling failures are silent; the list simply keeps its last state.
          setLoadingThreads(false)
          return null
        }),
    [],
  )

  /**
   * Switch conversation. Per-conversation state is reset here (not in an
   * effect) so a render never shows the previous thread's messages.
   */
  const openThread = useCallback(
    (threadId: number | null) => {
      activeIdRef.current = threadId
      lastIdRef.current = 0
      loadedRef.current = false
      stickToBottomRef.current = true
      setMessages([])
      setActiveThread(null)
      setShowContext(false)
      setLoadingMessages(threadId !== null)
      setActiveId(threadId)
      onThreadChange?.(threadId)
    },
    [onThreadChange],
  )

  useEffect(() => {
    refreshThreads().then((list) => {
      if (!list || autoSelectedRef.current) return
      autoSelectedRef.current = true
      if (initialThreadId) return // already open; the fetch effect loads it
      const wide = window.matchMedia("(min-width: 768px)").matches
      if (wide && list.length > 0) openThread(list[0].id)
    })
  }, [refreshThreads, openThread, initialThreadId])

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") refreshThreads()
    }
    const timer = window.setInterval(tick, THREAD_POLL_MS)
    return () => window.clearInterval(timer)
  }, [refreshThreads])

  // ── Open conversation ────────────────────────────────────────────────────
  const markRead = useCallback(async (threadId: number) => {
    try {
      await messagingApi.markRead(threadId)
      setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, unread: 0 } : t)))
      window.dispatchEvent(new CustomEvent(MESSAGES_CHANGED_EVENT))
    } catch {
      // Non-critical.
    }
  }, [])

  useEffect(() => {
    if (activeId === null) return

    let cancelled = false
    Promise.all([messagingApi.getThread(activeId), messagingApi.getMessages(activeId)])
      .then(([thread, history]) => {
        if (cancelled) return
        setActiveThread(thread)
        setMessages(history.messages)
        lastIdRef.current = history.messages.length
          ? history.messages[history.messages.length - 1].id
          : 0
        loadedRef.current = true
        markRead(activeId)
      })
      .catch((error) => {
        if (cancelled) return
        toast.error(apiErrorMessage(error, "Could not open this conversation."))
        openThread(null)
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeId, markRead, openThread])

  // Poll for new messages in the open conversation.
  useEffect(() => {
    if (activeId === null) return
    const threadId = activeId
    const tick = async () => {
      if (document.visibilityState !== "visible" || !loadedRef.current) return
      try {
        const res = await messagingApi.getMessages(threadId, lastIdRef.current || undefined)
        if (activeIdRef.current !== threadId || res.messages.length === 0) return
        const fresh = res.messages.filter((m) => m.id > lastIdRef.current)
        if (fresh.length === 0) return
        lastIdRef.current = fresh[fresh.length - 1].id
        setMessages((prev) => [...prev, ...fresh])
        if (fresh.some((m) => !m.mine)) markRead(threadId)
      } catch {
        // Retry on the next tick.
      }
    }
    const timer = window.setInterval(tick, MESSAGE_POLL_MS)
    return () => window.clearInterval(timer)
  }, [activeId, markRead])

  // Keep the view pinned to the newest message unless the user scrolled up.
  useEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottomRef.current) el.scrollTop = el.scrollHeight
  }, [messages, loadingMessages])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  // ── Sending ──────────────────────────────────────────────────────────────
  const send = async () => {
    const content = draft.trim()
    if (!content || sending || activeId === null) return
    if (content.length > MAX_MESSAGE_LENGTH) {
      toast.error(`Message is too long (max ${MAX_MESSAGE_LENGTH} characters).`)
      return
    }
    setSending(true)
    const threadId = activeId
    try {
      const message = await messagingApi.sendMessage(threadId, content)
      if (activeIdRef.current === threadId) {
        stickToBottomRef.current = true
        lastIdRef.current = Math.max(lastIdRef.current, message.id)
        setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
      }
      setDraft("")
      setThreads((prev) =>
        prev
          .map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  last_message_at: message.created_at,
                  last_message: {
                    id: message.id,
                    content: message.content.slice(0, 140),
                    sender_role: message.sender_role,
                    created_at: message.created_at,
                  },
                }
              : t,
          )
          .sort((a, b) => (b.last_message_at ?? "").localeCompare(a.last_message_at ?? "")),
      )
    } catch (error) {
      toast.error(apiErrorMessage(error, "Message could not be sent."))
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send()
    }
  }

  const activeSummary = useMemo(
    () => activeThread ?? threads.find((t) => t.id === activeId) ?? null,
    [activeThread, threads, activeId],
  )
  const conversationOpen = activeId !== null

  return (
    <div className="flex-1 min-h-0 flex bg-background">
      {/* Conversation list */}
      <aside
        className={`${conversationOpen ? "hidden md:flex" : "flex"} w-full md:w-80 lg:w-96 shrink-0 flex-col border-r bg-card/30`}
        aria-label="Conversations"
      >
        <div className="px-5 py-4 border-b">
          <h2 className="font-heading font-bold text-lg">Messages</h2>
          <p className="text-xs text-muted-foreground">
            {viewerRole === "founder" ? "Your conversations with mentors" : "Your conversations with founders"}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loadingThreads ? (
            <div className="p-8 flex justify-center text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : threads.length === 0 ? (
            <div className="p-6">{emptyState}</div>
          ) : (
            <ul>
              {threads.map((thread) => {
                const selected = thread.id === activeId
                return (
                  <li key={thread.id}>
                    <button
                      type="button"
                      onClick={() => openThread(thread.id)}
                      aria-current={selected ? "true" : undefined}
                      className={`w-full text-left px-5 py-4 flex gap-3 border-b border-border/50 transition-colors ${
                        selected ? "bg-primary/10" : "hover:bg-accent"
                      }`}
                    >
                      <Avatar name={thread.counterpart.name} src={thread.counterpart.avatar} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-sm truncate">{thread.counterpart.name}</span>
                          <span className="text-[11px] text-muted-foreground shrink-0">
                            {formatTime(thread.last_message_at)}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">{thread.counterpart.subtitle}</p>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <p
                            className={`text-xs truncate ${
                              thread.unread > 0 ? "text-foreground font-medium" : "text-muted-foreground"
                            }`}
                          >
                            {thread.last_message
                              ? `${thread.last_message.sender_role === viewerRole ? "You: " : ""}${thread.last_message.content}`
                              : "No messages yet"}
                          </p>
                          {thread.unread > 0 && (
                            <span className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold flex items-center justify-center">
                              {thread.unread > 99 ? "99+" : thread.unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Conversation */}
      <section className={`${conversationOpen ? "flex" : "hidden md:flex"} flex-1 min-w-0 flex-col`}>
        {!conversationOpen || !activeSummary ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-muted-foreground">
            {conversationOpen && loadingMessages ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <>
                <MessageSquare className="w-10 h-10 mb-3 opacity-40" />
                <p className="font-medium text-foreground">Select a conversation</p>
                <p className="text-sm">Pick one from the list to start chatting.</p>
              </>
            )}
          </div>
        ) : (
          <>
            <header className="px-4 md:px-6 py-3 border-b flex items-center gap-3 bg-card/40">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden shrink-0"
                onClick={() => openThread(null)}
                aria-label="Back to conversations"
              >
                <ArrowLeft className="w-5 h-5" />
              </Button>
              <Avatar name={activeSummary.counterpart.name} src={activeSummary.counterpart.avatar} size="lg" />
              <div className="min-w-0">
                <h3 className="font-semibold text-sm truncate">{activeSummary.counterpart.name}</h3>
                <p className="text-xs text-muted-foreground truncate">{activeSummary.counterpart.subtitle}</p>
              </div>
              {renderContext && activeThread && (
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto xl:hidden rounded-full gap-1.5 shrink-0"
                  onClick={() => setShowContext(true)}
                >
                  <Info className="w-3.5 h-3.5" /> Details
                </Button>
              )}
              {viewerRole === "founder" && (
                <span
                  className={`ml-auto text-[11px] font-semibold shrink-0 ${
                    activeSummary.mentor.availability === "available"
                      ? "text-emerald-500"
                      : activeSummary.mentor.availability === "busy"
                        ? "text-amber-500"
                        : "text-muted-foreground"
                  }`}
                >
                  {activeSummary.mentor.availability === "available"
                    ? "Available"
                    : activeSummary.mentor.availability === "busy"
                      ? "Busy · replies within 24h"
                      : "Offline"}
                </span>
              )}
            </header>

            <div className="flex-1 min-h-0 flex relative">
              <div className="flex-1 min-w-0 flex flex-col">
                <div
                  ref={scrollRef}
                  onScroll={handleScroll}
                  className="flex-1 overflow-y-auto px-4 md:px-6 py-4 space-y-3"
                  role="log"
                  aria-live="polite"
                  aria-label="Message history"
                >
                  {loadingMessages ? (
                    <div className="flex justify-center py-10 text-muted-foreground">
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                  ) : messages.length === 0 ? (
                    <p className="text-center text-sm text-muted-foreground py-10">
                      {viewerRole === "founder"
                        ? `Say hello to ${activeSummary.counterpart.name}. Share your idea and what you need help with.`
                        : "No messages yet."}
                    </p>
                  ) : (
                    messages.map((message) => (
                      <div key={message.id} className={`flex ${message.mine ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`max-w-[85%] md:max-w-[70%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                            message.mine
                              ? "bg-primary text-primary-foreground rounded-br-md"
                              : "bg-card border rounded-bl-md"
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{message.content}</p>
                          <p
                            className={`text-[10px] mt-1 ${
                              message.mine ? "text-primary-foreground/70" : "text-muted-foreground"
                            }`}
                          >
                            {formatTime(message.created_at)}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="border-t p-3 md:p-4 bg-card/40">
                  {activeSummary.mentor.is_active === false ? (
                    <p className="text-sm text-muted-foreground text-center py-2">
                      This mentor is no longer active. You can still read your history.
                    </p>
                  ) : (
                    <div className="flex items-end gap-2">
                      <Textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Write a message… (Enter to send, Shift+Enter for a new line)"
                        aria-label="Message"
                        rows={1}
                        maxLength={MAX_MESSAGE_LENGTH}
                        className="min-h-11 max-h-40 resize-none rounded-2xl"
                      />
                      <Button
                        onClick={send}
                        disabled={sending || draft.trim().length === 0}
                        className="rounded-2xl h-11 px-4 shrink-0"
                        aria-label="Send message"
                      >
                        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      </Button>
                    </div>
                  )}
                  {draft.length > MAX_MESSAGE_LENGTH - 300 && (
                    <p className="text-[11px] text-muted-foreground text-right mt-1">
                      {draft.length}/{MAX_MESSAGE_LENGTH}
                    </p>
                  )}
                </div>
              </div>

              {renderContext && activeThread && (
                <aside className="hidden xl:block w-80 shrink-0 border-l overflow-y-auto bg-card/20">
                  {renderContext(activeThread)}
                </aside>
              )}

              {renderContext && activeThread && showContext && (
                <div className="xl:hidden absolute inset-0 z-10 bg-background overflow-y-auto">
                  <div className="sticky top-0 flex justify-end p-2 bg-background/90 backdrop-blur border-b">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setShowContext(false)}
                    >
                      <X className="w-4 h-4" /> Close
                    </Button>
                  </div>
                  {renderContext(activeThread)}
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
