"""
Business logic for founder <-> mentor messaging.

Services:
    mentors_visible_to   - Mentors a founder is allowed to contact.
    get_or_create_thread - Open (or reuse) a founder's thread with a mentor.
    threads_for          - All threads the user participates in.
    get_thread_for       - One thread, only if the user participates.
    viewer_role          - "founder" or "mentor" for a user within a thread.
    send_message         - Persist a message and update unread counters.
    mark_read            - Clear the viewer's unread counter.
    list_messages        - Messages after a cursor, for polling.
    unread_total         - Total unread across the user's threads.
"""
import logging

from django.db import transaction
from django.db.models import F, Q, Sum
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from apps.admin_panel.models import Mentor

from .models import DirectMessage, MentorThread
from .notifications import notify_new_message

logger = logging.getLogger(__name__)

MAX_MESSAGE_LENGTH = 4000
DEFAULT_PAGE_SIZE = 100
MAX_PAGE_SIZE = 200


def _is_staff(user) -> bool:
    return bool(
        getattr(user, "is_staff", False)
        or getattr(user, "is_superuser", False)
        or getattr(user, "role", "") in ("admin", "super_admin")
    )


def _sector_aliases(user) -> list[str]:
    """Sector ids a founder maps to (mirrors PublicMentorsView scoping)."""
    sector = None
    profile = getattr(user, "startup_profile", None)
    if profile and profile.sector:
        sector = str(profile.sector).strip().lower()
    if not sector:
        sector = "technology"
    if sector in ("health", "healthcare"):
        return ["health", "healthcare"]
    return [sector]


def mentors_visible_to(user):
    """Active mentors this user may start a conversation with."""
    queryset = Mentor.objects.filter(is_active=True)
    if _is_staff(user):
        return queryset
    return queryset.filter(Q(sector__in=_sector_aliases(user)) | Q(sector="all"))


def viewer_role(thread: MentorThread, user) -> str | None:
    """Return 'founder' / 'mentor' if ``user`` is a participant, else None."""
    if thread.founder_id == user.id:
        return "founder"
    mentor_user_id = thread.mentor.user_id
    if mentor_user_id and mentor_user_id == user.id:
        return "mentor"
    return None


def threads_for(user):
    """Queryset of threads the user participates in, newest activity first."""
    base = MentorThread.objects.select_related("founder", "mentor", "mentor__user")
    if getattr(user, "role", "") == "mentor":
        return base.filter(mentor__user=user)
    return base.filter(founder=user)


def get_thread_for(user, thread_id: int) -> MentorThread:
    """Return the thread or raise 404 (never reveal other people's threads)."""
    try:
        thread = threads_for(user).get(pk=thread_id)
    except MentorThread.DoesNotExist:
        raise NotFound("Conversation not found.")
    return thread


@transaction.atomic
def get_or_create_thread(founder, mentor_id) -> tuple[MentorThread, bool]:
    """Open the founder's conversation with a mentor, creating it if needed."""
    if getattr(founder, "role", "") == "mentor":
        raise PermissionDenied("Mentors cannot start conversations with other mentors.")

    try:
        mentor = mentors_visible_to(founder).select_related("user").get(pk=int(mentor_id))
    except (Mentor.DoesNotExist, TypeError, ValueError):
        raise NotFound("Mentor not found or not available to you.")

    if mentor.user_id is None or not mentor.user.is_active:
        raise ValidationError(
            {"detail": "This mentor has not enabled in-app messaging yet."}
        )

    thread, created = MentorThread.objects.get_or_create(founder=founder, mentor=mentor)
    return thread, created


@transaction.atomic
def send_message(thread: MentorThread, sender, content: str) -> DirectMessage:
    """Persist a message from ``sender`` and bump the recipient's unread count."""
    role = viewer_role(thread, sender)
    if role is None:
        raise NotFound("Conversation not found.")

    content = (content or "").strip()
    if not content:
        raise ValidationError({"detail": "Message cannot be empty."})
    if len(content) > MAX_MESSAGE_LENGTH:
        raise ValidationError(
            {"detail": f"Message is too long (max {MAX_MESSAGE_LENGTH} characters)."}
        )

    if not thread.mentor.is_active:
        raise PermissionDenied("This mentor is no longer active.")
    if role == "founder" and not thread.mentor.user_id:
        raise PermissionDenied("This mentor has not enabled in-app messaging.")

    message = DirectMessage.objects.create(thread=thread, sender=sender, content=content)

    unread_field = "mentor_unread" if role == "founder" else "founder_unread"
    first_unread = getattr(thread, unread_field) == 0
    MentorThread.objects.filter(pk=thread.pk).update(
        **{unread_field: F(unread_field) + 1},
        last_message_at=message.created_at,
        updated_at=timezone.now(),
    )
    thread.refresh_from_db()
    notify_new_message(thread, role, message, email_first_unread=first_unread)
    return message


def mark_read(thread: MentorThread, user) -> None:
    """Reset the viewer's unread counter for this thread."""
    role = viewer_role(thread, user)
    if role is None:
        raise NotFound("Conversation not found.")
    field = "founder_unread" if role == "founder" else "mentor_unread"
    MentorThread.objects.filter(pk=thread.pk).update(**{field: 0})


def list_messages(thread: MentorThread, after_id: int | None, limit: int) -> list[DirectMessage]:
    """
    Return messages oldest-first.

    With ``after_id`` only newer messages are returned (polling). Without it,
    the most recent ``limit`` messages are returned.
    """
    limit = max(1, min(limit, MAX_PAGE_SIZE))
    queryset = thread.messages.select_related("sender")
    if after_id:
        return list(queryset.filter(id__gt=after_id).order_by("id")[:limit])
    latest = list(queryset.order_by("-id")[:limit])
    latest.reverse()
    return latest


def unread_total(user) -> int:
    """Total unread messages across all of the user's threads."""
    field = "mentor_unread" if getattr(user, "role", "") == "mentor" else "founder_unread"
    total = threads_for(user).aggregate(total=Sum(field))["total"]
    return int(total or 0)
