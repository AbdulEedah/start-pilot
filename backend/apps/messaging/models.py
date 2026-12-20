"""
Models for founder <-> mentor direct messaging.

Models:
    MentorThread  - One conversation per (founder, mentor) pair.
    DirectMessage - A single message inside a thread.
"""
from django.conf import settings
from django.db import models

from apps.core.models import BaseModel


class MentorThread(BaseModel):
    """
    A private conversation between one founder and one mentor.

    Unread counters are stored per side so listing inboxes and showing
    badges never needs to scan the message table.
    """

    founder = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="mentor_threads",
    )
    mentor = models.ForeignKey(
        "admin_panel.Mentor",
        on_delete=models.CASCADE,
        related_name="threads",
    )
    founder_unread = models.PositiveIntegerField(default=0)
    mentor_unread = models.PositiveIntegerField(default=0)
    last_message_at = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        db_table = "mentor_threads"
        ordering = ["-last_message_at", "-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["founder", "mentor"], name="unique_founder_mentor_thread"
            )
        ]

    def __str__(self) -> str:
        return f"Thread #{self.pk}: founder {self.founder_id} <-> mentor {self.mentor_id}"


class DirectMessage(BaseModel):
    """A message sent by either participant of a MentorThread."""

    thread = models.ForeignKey(
        MentorThread,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="direct_messages",
    )
    content = models.TextField()

    class Meta:
        db_table = "mentor_direct_messages"
        ordering = ["id"]
        indexes = [models.Index(fields=["thread", "id"], name="dm_thread_id_idx")]

    def __str__(self) -> str:
        return f"Message #{self.pk} in thread {self.thread_id}"
