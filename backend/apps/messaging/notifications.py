"""
Alerts for new direct messages: an in-app notification every time, and an
email only for the first unread message so a busy thread doesn't flood an inbox.
Notification problems must never stop a message from being delivered.
"""
import logging

from django.conf import settings

from apps.notifications.services import NotificationService, send_email

logger = logging.getLogger(__name__)


def _frontend_url() -> str:
    return getattr(settings, "FRONTEND_URL", "http://localhost:3000").rstrip("/")


def notify_new_message(thread, sender_role: str, message, email_first_unread: bool) -> None:
    try:
        base = _frontend_url()
        founder, mentor = thread.founder, thread.mentor
        preview = message.content[:200]

        if sender_role == "founder":
            recipient = mentor.user
            if recipient is None:
                return
            subject = f"New message from {founder.full_name}"
            link = f"{base}/mentor/messages?thread={thread.id}"
            template = "mentorship_new_message.txt"
            context = {"mentor_name": mentor.name, "founder_name": founder.full_name}
            profile = getattr(founder, "startup_profile", None)
            context["startup_name"] = getattr(profile, "startup_name", "") or ""
            context["sector"] = getattr(profile, "sector", "") or mentor.sector
            email_subject = f"New mentorship message from {founder.full_name} on StartPilot"
        else:
            recipient = founder
            subject = f"New reply from {mentor.name}"
            link = f"{base}/dashboard/messages?thread={thread.id}"
            template = "mentorship_reply.txt"
            context = {
                "founder_name": founder.full_name,
                "mentor_name": mentor.name,
                "mentor_title": mentor.title,
            }
            email_subject = f"{mentor.name} replied to your message on StartPilot"

        NotificationService.create_in_app(
            user=recipient, category="mentorship_message", subject=subject, message=preview
        )

        if email_first_unread and recipient.email:
            context.update(
                message_content=message.content,
                mentorship_url=link,
                frontend_url=base,
            )
            send_email(
                to_email=recipient.email,
                subject=email_subject,
                template_name=template,
                context=context,
            )
    except Exception:  # noqa: BLE001 - alerts are best-effort
        logger.exception("Failed to send message notification for thread %s", thread.id)
