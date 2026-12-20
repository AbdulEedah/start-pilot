"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Activity, ArrowRight, Inbox, Loader2, MessageSquare, Users } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  apiErrorMessage,
  mentorPortalApi,
  type MentorOverview,
  type MentorProfile,
} from "@/lib/api/messaging"

const AVAILABILITY: { value: MentorProfile["availability"]; label: string; hint: string }[] = [
  { value: "available", label: "Available", hint: "Founders see you as ready to chat" },
  { value: "busy", label: "Busy", hint: "Founders expect a reply within 24h" },
  { value: "offline", label: "Offline", hint: "Founders see you are away" },
]

function timeAgo(iso: string | null): string {
  if (!iso) return ""
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

export default function MentorOverviewPage() {
  const [data, setData] = useState<MentorOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [savingAvailability, setSavingAvailability] = useState(false)

  const load = useCallback(
    () =>
      mentorPortalApi
        .getOverview()
        .then((overview) => {
          setData(overview)
          setError(null)
        })
        .catch((e) => setError(apiErrorMessage(e, "Could not load your dashboard."))),
    [],
  )

  useEffect(() => {
    load()
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [load])

  const setAvailability = async (value: MentorProfile["availability"]) => {
    if (!data || data.mentor.availability === value) return
    setSavingAvailability(true)
    try {
      const updated = await mentorPortalApi.updateProfile({ availability: value })
      setData({ ...data, mentor: updated })
      toast.success(`You are now shown as ${value}.`)
    } catch (e) {
      toast.error(apiErrorMessage(e, "Could not update availability."))
    } finally {
      setSavingAvailability(false)
    }
  }

  if (error && !data) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-muted-foreground">{error}</p>
        <Button variant="outline" onClick={load}>
          Try again
        </Button>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    )
  }

  const { mentor, stats, recent_threads } = data
  const cards = [
    { label: "Founders", value: stats.mentees, icon: Users, hint: "have started a conversation" },
    { label: "Unread", value: stats.unread_messages, icon: Inbox, hint: "waiting for your reply" },
    { label: "Active this week", value: stats.active_this_week, icon: Activity, hint: "conversations with new activity" },
    { label: "Messages received", value: stats.messages_received, icon: MessageSquare, hint: "all time" },
  ]

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto p-4 md:p-8 space-y-8">
        <div>
          <h1 className="font-heading text-2xl md:text-3xl font-bold">Welcome back, {mentor.name.split(" ")[0]}</h1>
          <p className="text-muted-foreground mt-1">
            {mentor.title}
            {mentor.company ? ` · ${mentor.company}` : ""}
          </p>
        </div>

        <section aria-label="Statistics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {cards.map((card) => (
            <div key={card.label} className="rounded-2xl border bg-card p-5">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-bold uppercase tracking-wider">{card.label}</span>
                <card.icon className="w-4 h-4" />
              </div>
              <p className="text-3xl font-heading font-bold mt-3 tabular-nums">{card.value}</p>
              <p className="text-xs text-muted-foreground mt-1">{card.hint}</p>
            </div>
          ))}
        </section>

        <section className="rounded-2xl border bg-card p-5 md:p-6" aria-labelledby="availability-heading">
          <h2 id="availability-heading" className="font-semibold">
            Your availability
          </h2>
          <p className="text-sm text-muted-foreground">Shown to founders on your profile and in every chat.</p>
          <div className="grid sm:grid-cols-3 gap-3 mt-4" role="radiogroup" aria-label="Availability">
            {AVAILABILITY.map((option) => {
              const selected = mentor.availability === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={savingAvailability}
                  onClick={() => setAvailability(option.value)}
                  className={`text-left rounded-xl border p-4 transition-colors disabled:opacity-60 ${
                    selected ? "border-primary bg-primary/10" : "hover:bg-accent"
                  }`}
                >
                  <span className="font-semibold text-sm">{option.label}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5">{option.hint}</span>
                </button>
              )
            })}
          </div>
        </section>

        <section aria-labelledby="recent-heading">
          <div className="flex items-center justify-between mb-3">
            <h2 id="recent-heading" className="font-semibold">
              Recent conversations
            </h2>
            <Button asChild variant="ghost" size="sm" className="gap-1.5">
              <Link href="/mentor/messages">
                Open inbox <ArrowRight className="w-4 h-4" />
              </Link>
            </Button>
          </div>

          {recent_threads.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              No conversations yet. Founders in your sector can message you from their Mentors page.
            </div>
          ) : (
            <ul className="rounded-2xl border bg-card divide-y overflow-hidden">
              {recent_threads.map((thread) => (
                <li key={thread.id}>
                  <Link
                    href={`/mentor/messages?thread=${thread.id}`}
                    className="flex items-center gap-4 px-5 py-4 hover:bg-accent transition-colors"
                  >
                    <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                      {thread.counterpart.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold text-sm truncate">{thread.counterpart.name}</span>
                        <span className="text-[11px] text-muted-foreground shrink-0">
                          {timeAgo(thread.last_message_at)}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{thread.counterpart.subtitle}</p>
                      <p className={`text-sm truncate mt-0.5 ${thread.unread ? "font-medium" : "text-muted-foreground"}`}>
                        {thread.last_message?.content ?? "No messages yet"}
                      </p>
                    </div>
                    {thread.unread > 0 && (
                      <span className="min-w-5 h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold flex items-center justify-center">
                        {thread.unread}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
