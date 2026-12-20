"use client"

import { Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Loader2, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ChatPanel } from "@/components/messaging/chat-panel"

function syncThreadParam(threadId: number | null) {
  const url = new URL(window.location.href)
  if (threadId === null) url.searchParams.delete("thread")
  else url.searchParams.set("thread", String(threadId))
  window.history.replaceState(null, "", url.toString())
}

function FounderMessages() {
  const searchParams = useSearchParams()
  const raw = Number(searchParams.get("thread"))
  const initialThreadId = Number.isInteger(raw) && raw > 0 ? raw : null

  return (
    <ChatPanel
      viewerRole="founder"
      initialThreadId={initialThreadId}
      onThreadChange={syncThreadParam}
      emptyState={
        <div className="text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/10 flex items-center justify-center">
            <Users className="w-6 h-6 text-primary" />
          </div>
          <p className="font-semibold">No conversations yet</p>
          <p className="text-sm text-muted-foreground">
            Pick a mentor from your sector and send your first message.
          </p>
          <Button asChild className="rounded-full">
            <Link href="/dashboard/mentors">Browse mentors</Link>
          </Button>
        </div>
      }
    />
  )
}

export default function FounderMessagesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      }
    >
      <FounderMessages />
    </Suspense>
  )
}
