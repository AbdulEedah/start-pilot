"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Loader2, MessageCircle, Send, Sparkles } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  MAX_MESSAGE_LENGTH,
  apiErrorMessage,
  messagingApi,
  type DirectMessage,
  type ThreadMentor,
} from "@/lib/api/messaging"
import { MESSAGES_CHANGED_EVENT } from "@/lib/use-unread-messages"

const POLL_MS = 4000

const SUGGESTIONS = [
  "How do we validate willingness-to-pay in our market?",
  "Could you review our core value proposition assumptions?",
  "What traction metrics should we focus on before seed funding?",
]

/** The mentor to chat with, as known from the directory or a thread card. */
export interface ChatMentor {
  id: number
  name: string
  title: string
  company: string
  avatar: string
}

interface MentorChatDialogProps {
  mentor: ChatMentor | null
  /** Sent automatically as the first message once the conversation opens. */
  initialMessage?: string
  viewerName: string
  sectorName: string
  onClose: () => void
}

const avatarFor = (name: string, avatar?: string) =>
  avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(name || "Advisor")}`

/**
 * Founder-side chat modal. Mounted only while a mentor is selected, so every
 * conversation starts from fresh state.
 */
export function MentorChatDialog({
  mentor,
  initialMessage,
  viewerName,
  sectorName,
  onClose,
}: MentorChatDialogProps) {
  return (
    <Dialog open={mentor !== null} onOpenChange={(open) => !open && onClose()}>
      {mentor && (
        <ChatBody
          key={mentor.id}
          mentor={mentor}
          initialMessage={initialMessage}
          viewerName={viewerName}
          sectorName={sectorName}
          onClose={onClose}
        />
      )}
    </Dialog>
  )
}

function ChatBody({
  mentor,
  initialMessage,
  viewerName,
  sectorName,
  onClose,
}: Omit<MentorChatDialogProps, "mentor"> & { mentor: ChatMentor }) {
  const [threadId, setThreadId] = useState<number | null>(null)
  const [live, setLive] = useState<ThreadMentor | null>(null)
  const [messages, setMessages] = useState<DirectMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)

  const lastIdRef = useRef(0)
  const loadedRef = useRef(false)
  const endRef = useRef<HTMLDivElement>(null)

  const announceChange = () => window.dispatchEvent(new CustomEvent(MESSAGES_CHANGED_EVENT))

  const markRead = useCallback((id: number) => {
    messagingApi
      .markRead(id)
      .then(() => window.dispatchEvent(new CustomEvent(MESSAGES_CHANGED_EVENT)))
      .catch(() => {})
  }, [])

  const append = useCallback((fresh: DirectMessage[]) => {
    const unseen = fresh.filter((m) => m.id > lastIdRef.current)
    if (unseen.length === 0) return false
    lastIdRef.current = unseen[unseen.length - 1].id
    setMessages((prev) => [...prev, ...unseen])
    return true
  }, [])

  // Open (or reuse) the conversation, load history, send the opening message.
  useEffect(() => {
    let cancelled = false
    messagingApi
      .startThread(mentor.id)
      .then(async (thread) => {
        const history = await messagingApi.getMessages(thread.id)
        if (cancelled) return
        setThreadId(thread.id)
        setLive(thread.mentor)
        setMessages(history.messages)
        lastIdRef.current = history.messages.length
          ? history.messages[history.messages.length - 1].id
          : 0
        loadedRef.current = true
        setLoading(false)
        markRead(thread.id)

        const opening = initialMessage?.trim()
        if (opening) {
          const sent = await messagingApi.sendMessage(thread.id, opening)
          if (!cancelled) append([sent])
          window.dispatchEvent(new CustomEvent(MESSAGES_CHANGED_EVENT))
        }
      })
      .catch((error) => {
        if (cancelled) return
        toast.error(apiErrorMessage(error, `Could not open your chat with ${mentor.name}.`))
        onClose()
      })
    return () => {
      cancelled = true
    }
    // The dialog is keyed by mentor, so this runs once per conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Poll for the mentor's replies while the dialog is open.
  useEffect(() => {
    if (threadId === null) return
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible" || !loadedRef.current) return
      try {
        const res = await messagingApi.getMessages(threadId, lastIdRef.current || undefined)
        if (append(res.messages) && res.messages.some((m) => !m.mine)) markRead(threadId)
      } catch {
        // Retry on the next tick.
      }
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [threadId, append, markRead])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" })
  }, [messages.length, loading])

  const send = async (text?: string) => {
    const content = (text ?? input).trim()
    if (!content || threadId === null || sending) return
    setSending(true)
    try {
      const sent = await messagingApi.sendMessage(threadId, content)
      append([sent])
      setInput("")
      announceChange()
    } catch (error) {
      toast.error(apiErrorMessage(error, "Could not send your message."))
    } finally {
      setSending(false)
    }
  }

  const availability = live?.availability ?? "offline"
  const availabilityLabel =
    availability === "available" ? "Available" : availability === "busy" ? "Busy · replies within 24h" : "Away"
  const availabilityColor =
    availability === "available" ? "text-emerald-500" : availability === "busy" ? "text-amber-500" : "text-slate-400"

  return (
    <DialogContent className="max-w-3xl h-[85vh] flex flex-col p-0 gap-0 rounded-[32px] overflow-hidden sm:max-w-3xl">
      {/* Header */}
      <div className="p-5 border-b border-border/60 bg-card flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl overflow-hidden border-2 border-primary/20 shrink-0 bg-slate-100 dark:bg-slate-800">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={avatarFor(mentor.name, live?.avatar || mentor.avatar)}
              alt={mentor.name}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <DialogTitle className="font-bold text-lg font-heading truncate">{mentor.name}</DialogTitle>
              <Badge className="bg-primary/10 text-primary border border-primary/20 rounded-full text-[10px] font-bold">
                Verified Advisor
              </Badge>
            </div>
            <DialogDescription className="text-xs text-muted-foreground truncate">
              {mentor.title}
              {mentor.company ? ` • ${mentor.company}` : ""}
            </DialogDescription>
          </div>
        </div>
        <div className={`hidden sm:flex items-center gap-1.5 text-xs font-bold shrink-0 ${availabilityColor}`}>
          <span className="w-2 h-2 rounded-full bg-current" />
          {availabilityLabel}
        </div>
      </div>

      {/* Context banner */}
      <div className="px-5 py-2.5 bg-primary/5 border-b border-primary/10 flex items-center justify-between text-xs text-muted-foreground shrink-0">
        <div className="flex items-center gap-2 truncate">
          <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>
            Chatting as <strong className="text-foreground">{viewerName}</strong> ({sectorName} sector)
          </span>
        </div>
        <span className="text-[11px] opacity-70 hidden md:inline">
          Your email and phone are never shared with mentors
        </span>
      </div>

      {/* Messages */}
      <div
        className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/50 dark:bg-slate-900/30"
        role="log"
        aria-label="Message history"
      >
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="text-xs text-muted-foreground">Opening your conversation...</p>
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <MessageCircle className="w-7 h-7" />
            </div>
            <div className="space-y-1 max-w-md">
              <h4 className="font-bold text-base font-heading">Start your conversation with {mentor.name}</h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Ask for specific feedback on your startup idea, pricing model, customer discovery, or
                fundraising strategy.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row flex-wrap gap-2 pt-2 justify-center max-w-lg">
              {SUGGESTIONS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => send(prompt)}
                  disabled={sending}
                  className="text-xs p-2.5 rounded-2xl bg-card border border-border/70 hover:border-primary/50 text-muted-foreground hover:text-foreground text-left transition-all disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={`flex flex-col ${msg.mine ? "items-end" : "items-start"}`}>
              <div className="flex items-end gap-2 max-w-[82%] sm:max-w-[70%]">
                {!msg.mine && (
                  <div className="w-7 h-7 rounded-xl overflow-hidden border shrink-0 bg-slate-200 dark:bg-slate-800 mb-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={avatarFor(mentor.name, live?.avatar || mentor.avatar)}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div
                  className={`p-4 rounded-3xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    msg.mine
                      ? "bg-primary text-primary-foreground rounded-br-md shadow-sm"
                      : "bg-card border border-border/70 text-foreground rounded-bl-md shadow-sm"
                  }`}
                >
                  {msg.content}
                </div>
              </div>
              <span className="text-[10px] text-muted-foreground mt-1 px-2">
                {new Date(msg.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <div className="p-4 bg-card border-t border-border/60 shrink-0 space-y-2">
        <div className="flex items-center gap-2">
          <Input
            placeholder={`Ask ${mentor.name} a question...`}
            value={input}
            maxLength={MAX_MESSAGE_LENGTH}
            disabled={loading}
            aria-label="Message"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            className="rounded-full px-5 py-6 bg-background text-sm"
          />
          <Button
            type="button"
            aria-label="Send message"
            onClick={() => send()}
            disabled={sending || loading || !input.trim()}
            className="rounded-full h-12 w-12 shrink-0 p-0 shadow-md"
          >
            {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground text-center">
          Press Enter to send • {mentor.name} is alerted by email and in-app notification.
        </p>
      </div>
    </DialogContent>
  )
}
