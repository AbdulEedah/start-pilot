"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { Loader2, MessageSquare } from "lucide-react"
import { ChatPanel } from "@/components/messaging/chat-panel"
import { FounderContextPanel } from "@/components/messaging/founder-context"

function syncThreadParam(threadId: number | null) {
  const url = new URL(window.location.href)
  if (threadId === null) url.searchParams.delete("thread")
  else url.searchParams.set("thread", String(threadId))
  window.history.replaceState(null, "", url.toString())
}

function MentorMessages() {
  const searchParams = useSearchParams()
  const raw = Number(searchParams.get("thread"))
  const initialThreadId = Number.isInteger(raw) && raw > 0 ? raw : null

  return (
    <ChatPanel
      viewerRole="mentor"
      initialThreadId={initialThreadId}
      onThreadChange={syncThreadParam}
      renderContext={(thread) =>
        thread.founder_profile ? <FounderContextPanel founder={thread.founder_profile} /> : null
      }
      emptyState={
        <div className="text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/10 flex items-center justify-center">
            <MessageSquare className="w-6 h-6 text-primary" />
          </div>
          <p className="font-semibold">No founders have written yet</p>
          <p className="text-sm text-muted-foreground">
            When a founder in your sector messages you, the conversation shows up here. Keep your
            availability up to date so they know when to expect a reply.
          </p>
        </div>
      }
    />
  )
}

export default function MentorMessagesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      }
    >
      <MentorMessages />
    </Suspense>
  )
}
