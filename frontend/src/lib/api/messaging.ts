/**
 * Messaging API Service
 *
 * Founder <-> mentor direct messaging and the mentor portal.
 * The same thread endpoints serve both sides of a conversation; the
 * `viewer_role` on each thread says which side the caller is on.
 */
import { apiClient, ApiError } from "@/lib/api-client";

export type ThreadRole = "founder" | "mentor";

export interface ThreadMentor {
  id: number;
  name: string;
  title: string;
  company: string;
  avatar: string;
  sector: string;
  availability: "available" | "busy" | "offline";
  expertise: string[];
  is_active: boolean;
}

export interface ThreadCounterpart {
  name: string;
  subtitle: string;
  avatar: string;
}

export interface ThreadLastMessage {
  id: number;
  content: string;
  sender_role: ThreadRole;
  created_at: string;
}

export interface FounderContext {
  id: number;
  name: string;
  joined: string | null;
  sector: string;
  startup_name: string;
  elevator_pitch: string;
  problem: string;
  solution: string;
  target_audience: string;
  stage: string;
  country: string;
  state: string;
  city: string;
  team_status: string;
  time_commitment: string;
  key_skills: string[];
  validation_score: number | null;
  onboarding_completed: boolean;
}

export interface MentorThread {
  id: number;
  viewer_role: ThreadRole;
  counterpart: ThreadCounterpart;
  mentor: ThreadMentor;
  unread: number;
  last_message_at: string | null;
  last_message: ThreadLastMessage | null;
  created_at: string;
  /** Only present on thread detail, and only for the mentor side. */
  founder_profile?: FounderContext;
}

export interface DirectMessage {
  id: number;
  thread: number;
  sender_id: number;
  sender_role: ThreadRole;
  sender_name: string;
  content: string;
  created_at: string;
  mine: boolean;
}

export const MAX_MESSAGE_LENGTH = 4000;

export const messagingApi = {
  /** GET /api/v1/messaging/threads/ */
  getThreads: () =>
    apiClient.get<{ threads: MentorThread[] }>("/api/v1/messaging/threads/"),

  /** POST /api/v1/messaging/threads/ - founders only; reuses an existing thread. */
  startThread: (mentorId: number) =>
    apiClient.post<MentorThread>("/api/v1/messaging/threads/", {
      mentor_id: mentorId,
    }),

  /** GET /api/v1/messaging/threads/<id>/ */
  getThread: (threadId: number) =>
    apiClient.get<MentorThread>(`/api/v1/messaging/threads/${threadId}/`),

  /** GET /api/v1/messaging/threads/<id>/messages/?after=<id> */
  getMessages: (threadId: number, afterId?: number) =>
    apiClient.get<{ messages: DirectMessage[] }>(
      `/api/v1/messaging/threads/${threadId}/messages/`,
      afterId ? { after: String(afterId) } : undefined,
    ),

  /** POST /api/v1/messaging/threads/<id>/messages/ */
  sendMessage: (threadId: number, content: string) =>
    apiClient.post<DirectMessage>(
      `/api/v1/messaging/threads/${threadId}/messages/`,
      { content },
    ),

  /** POST /api/v1/messaging/threads/<id>/read/ */
  markRead: (threadId: number) =>
    apiClient.post<{ unread: number }>(
      `/api/v1/messaging/threads/${threadId}/read/`,
    ),

  /** GET /api/v1/messaging/unread/ */
  getUnreadCount: () =>
    apiClient.get<{ unread: number }>("/api/v1/messaging/unread/"),
};

// ──────────────────────────────────────────────
// Mentor portal
// ──────────────────────────────────────────────

export interface MentorProfile {
  id: number;
  name: string;
  title: string;
  company: string;
  avatar: string;
  sector: string;
  bio: string;
  background_story: string;
  expertise: string[];
  experience_years: string;
  rating: number;
  availability: "available" | "busy" | "offline";
  contact_email: string;
  linkedin_url: string;
  calendly_url: string;
  phone: string;
  is_active: boolean;
}

export interface MentorOverview {
  mentor: MentorProfile;
  stats: {
    mentees: number;
    unread_messages: number;
    active_this_week: number;
    messages_received: number;
  };
  recent_threads: MentorThread[];
}

export type MentorProfileUpdate = Partial<
  Pick<
    MentorProfile,
    | "title"
    | "company"
    | "avatar"
    | "bio"
    | "background_story"
    | "experience_years"
    | "availability"
    | "linkedin_url"
    | "calendly_url"
    | "phone"
  >
> & { expertise?: string[] | string };

export const mentorPortalApi = {
  /** GET /api/v1/mentor/overview/ */
  getOverview: () => apiClient.get<MentorOverview>("/api/v1/mentor/overview/"),

  /** GET /api/v1/mentor/profile/ */
  getProfile: () => apiClient.get<MentorProfile>("/api/v1/mentor/profile/"),

  /** PATCH /api/v1/mentor/profile/ */
  updateProfile: (data: MentorProfileUpdate) =>
    apiClient.patch<MentorProfile>("/api/v1/mentor/profile/", data),
};

/**
 * Human-readable message for an API failure.
 *
 * The backend wraps validation problems as `{ detail: "Bad request.",
 * field_errors: { field: [msg] } }`, so a generic `detail` is replaced by the
 * first field error when there is one.
 */
export function apiErrorMessage(error: unknown, fallback = "Something went wrong."): string {
  if (error instanceof ApiError) {
    const fieldErrors = error.data?.field_errors as Record<string, unknown> | undefined;
    if (fieldErrors) {
      const first = Object.values(fieldErrors)[0];
      const text = Array.isArray(first) ? first[0] : first;
      if (typeof text === "string" && text) return text;
    }
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
