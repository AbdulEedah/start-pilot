"use client";

import { useCallback, useEffect, useState } from "react";
import { messagingApi } from "@/lib/api/messaging";

const POLL_MS = 20_000;

/** Fired by the chat UI after it marks a thread read, so badges update at once. */
export const MESSAGES_CHANGED_EVENT = "startpilot_messages_changed";

/**
 * Total unread direct messages for the signed-in user, polled while the
 * tab is visible. Used for the sidebar badge.
 */
export function useUnreadMessages(enabled: boolean): number {
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(
    () =>
      messagingApi
        .getUnreadCount()
        .then((res) => setUnread(res.unread))
        .catch(() => {
          // Badge is best-effort; never surface polling errors.
        }),
    [],
  );

  useEffect(() => {
    if (!enabled) return;
    refresh();

    const tick = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(tick, POLL_MS);
    window.addEventListener(MESSAGES_CHANGED_EVENT, refresh);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, refresh);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [enabled, refresh]);

  return enabled ? unread : 0;
}
